import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { type Io, type LookupResult, main } from "../src/cli";
import { FIXTURE_CSV } from "./fixture";

const dir = mkdtempSync(join(tmpdir(), "binlist-cli-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

type Handler = (url: string, init?: RequestInit) => Response;

function harness(handler: Handler) {
  const out: string[] = [];
  const err: string[] = [];
  const requests: { url: string; headers: Record<string, string> }[] = [];
  const io: Io = {
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    env: {},
    color: false,
    fetchFn: (async (url: string, init?: RequestInit) => {
      requests.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
      return handler(url, init);
    }) as typeof fetch,
  };
  return { io, out, err, requests };
}

const ok: Handler = () => new Response(FIXTURE_CSV, { status: 200, headers: { etag: "\"v1\"" } });
const noFetch: Handler = () => {
  throw new Error("unexpected fetch");
};

describe("update", () => {
  const db = join(dir, "update.db");

  test("downloads, then sends the stored ETag and accepts 304", async () => {
    const first = harness(ok);
    expect(await main(["update", "--db", db], first.io)).toBe(0);
    expect(first.out[0]).toBe(`Stored 6 BINs in ${db}`);
    expect(first.requests[0]?.headers).toEqual({});

    const second = harness(() => new Response(null, { status: 304 }));
    expect(await main(["update", "--db", db], second.io)).toBe(0);
    expect(second.requests[0]?.headers).toEqual({ "if-none-match": "\"v1\"" });
    expect(second.out[0]).toMatch(/current/);
  });

  test("--force sends no ETag", async () => {
    const forced = harness(ok);
    expect(await main(["update", "--force", "--db", db], forced.io)).toBe(0);
    expect(forced.requests[0]?.headers).toEqual({});
  });

  test("an HTTP error exits 3 and keeps the old database", async () => {
    const failed = harness(() => new Response("nope", { status: 500 }));
    expect(await main(["update", "--force", "--db", db], failed.io)).toBe(3);
    expect(failed.err[0]).toMatch(/HTTP 500/);
    const after = harness(noFetch);
    expect(await main(["457173", "--db", db], after.io)).toBe(0);
  });

  test("an HTTP error on first use creates no database", async () => {
    const fresh = join(dir, "fresh.db");
    const failed = harness(() => new Response("nope", { status: 404 }));
    expect(await main(["457173", "--db", fresh], failed.io)).toBe(3);
    expect(existsSync(fresh)).toBe(false);
  });
});

describe("lookup", () => {
  const db = join(dir, "lookup.db");

  test("builds the database on first use", async () => {
    const h = harness(ok);
    expect(await main(["457173", "--db", db], h.io)).toBe(0);
    expect(h.requests).toHaveLength(1);
    expect(h.out[0]).toBe("457173");
    expect(h.out).toContain("  Issuer    JYSKE BANK");
    expect(h.out).toContain("  Country   DENMARK (DK)");
    expect(h.out.join("\n")).not.toMatch(/Luhn/);
  });

  test("JSON output never contains the full card number", async () => {
    const h = harness(noFetch);
    expect(await main(["--json", "--db", db, "4571 7300 0000 0006", "999999"], h.io)).toBe(1);
    const results = JSON.parse(h.out.join("\n")) as LookupResult[];
    expect(results).toHaveLength(2);
    expect(results[0]?.query).toBe("45717300");
    expect(results[0]?.match?.bin).toBe("457173");
    expect(results[0]?.luhn).toBe(luhnOf("4571730000000006"));
    expect(results[1]).toEqual({ query: "999999", luhn: null, match: null });
    expect(h.out.join("\n")).not.toContain("4571730000000006");
  });

  test("reports an invalid Luhn check digit", async () => {
    const h = harness(noFetch);
    await main(["4242424242424241", "--db", db], h.io);
    expect(h.out.join("\n")).toMatch(/Luhn\s+invalid/);
  });

  test("usage errors exit 2 without a database read", async () => {
    for (const argv of [
      [],
      ["12ab56"],
      ["1234"],
      ["--nope"],
      ["search"],
      ["search", "--limit", "x", "--brand", "VISA"],
    ]) {
      const h = harness(noFetch);
      expect(await main([...argv, "--db", db], h.io), argv.join(" ")).toBe(2);
      expect(h.err[0]).toMatch(/^binlist: /);
    }
  });
});

describe("search and info", () => {
  const db = join(dir, "lookup.db");

  test("search prints one line per row and exits 1 on no rows", async () => {
    const h = harness(noFetch);
    expect(await main(["search", "--brand", "mastercard", "--db", db], h.io)).toBe(0);
    expect(h.out).toEqual([
      "510510   MASTERCARD | CREDIT | 100% BANK_X | US",
      "510511   MASTERCARD | CREDIT | 1000 BANKS | US",
    ]);
    const none = harness(noFetch);
    expect(await main(["search", "--brand", "JCB", "--db", db], none.io)).toBe(1);
  });

  test("info reports metadata and exits 1 without a database", async () => {
    const h = harness(noFetch);
    expect(await main(["info", "--json", "--db", db], h.io)).toBe(0);
    expect(JSON.parse(h.out.join("\n"))).toMatchObject({ path: db, rows: "6", etag: "\"v1\"" });
    const missing = harness(noFetch);
    expect(await main(["info", "--db", join(dir, "missing.db")], missing.io)).toBe(1);
  });
});

function luhnOf(digits: string): boolean {
  let sum = 0;
  [...digits].reverse().forEach((ch, i) => {
    let d = Number(ch);
    if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  });
  return sum % 10 === 0;
}
