import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { parseCsv } from "../src/csv";
import { buildDatabase, lookup, openDatabase, readMeta, search } from "../src/db";
import { UsageError } from "../src/errors";
import { FIXTURE_CSV, HEADER } from "./fixture";

const dir = mkdtempSync(join(tmpdir(), "binlist-db-"));
const dbPath = join(dir, "nested", "bins.db");
let db: ReturnType<typeof openDatabase>;

beforeAll(() => {
  const stats = buildDatabase(dbPath, parseCsv(FIXTURE_CSV), { etag: "\"abc\"" });
  expect(stats).toEqual({ rows: 6, skipped: 0, duplicates: 0 });
  db = openDatabase(dbPath);
});

afterAll(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("lookup", () => {
  test("prefers the longest matching prefix", () => {
    expect(lookup(db, "4571730000000000")?.bin).toBe("457173");
    expect(lookup(db, "457173")?.issuer).toBe("JYSKE BANK");
  });

  test("falls back to a shorter prefix", () => {
    expect(lookup(db, "457179")?.bin).toBe("45717");
  });

  test("does not match a longer BIN from a shorter input", () => {
    expect(lookup(db, "45717")?.bin).toBe("45717");
    expect(lookup(db, "51051")).toBeUndefined();
  });

  test("leading zeros are significant", () => {
    expect(lookup(db, "002102")?.issuer).toBe("CHINA MERCHANTS BANK");
    expect(lookup(db, "210200")).toBeUndefined();
  });

  test("returns undefined for an unknown BIN and null for blank columns", () => {
    expect(lookup(db, "999999")).toBeUndefined();
    expect(lookup(db, "45717")?.issuer).toBeNull();
  });
});

describe("search", () => {
  test("matches issuer text that contains a comma", () => {
    expect(search(db, { issuer: "unibank, inc" }).map((r) => r.bin)).toEqual(["011300"]);
  });

  test("treats % and _ in the issuer filter as literal text", () => {
    expect(search(db, { issuer: "100%" }).map((r) => r.bin)).toEqual(["510510"]);
    expect(search(db, { issuer: "BANK_" }).map((r) => r.bin)).toEqual(["510510"]);
  });

  test("combines filters and accepts alpha-2, alpha-3 and country name", () => {
    expect(search(db, { brand: "mastercard", country: "us" })).toHaveLength(2);
    expect(search(db, { country: "DNK" }).map((r) => r.bin)).toEqual(["457173"]);
    expect(search(db, { country: "china", type: "credit" }).map((r) => r.bin)).toEqual(["002102"]);
    expect(search(db, { brand: "VISA", country: "US" })).toEqual([]);
  });

  test("applies the limit", () => {
    expect(search(db, { country: "US", limit: 1 })).toHaveLength(1);
  });

  test("rejects an empty filter set and a bad limit", () => {
    expect(() => search(db, {})).toThrow(UsageError);
    expect(() => search(db, { brand: "VISA", limit: 0 })).toThrow(UsageError);
  });
});

describe("buildDatabase", () => {
  test("records metadata", () => {
    const meta = readMeta(db);
    expect(meta.rows).toBe("6");
    expect(meta.bin_lengths).toBe("6,5");
    expect(meta.etag).toBe("\"abc\"");
  });

  test("counts malformed and duplicate rows", () => {
    const path = join(dir, "dirty.db");
    const csv =
      `${HEADER}\n457173,VISA,,,,,,,,,s,d\n457173,MASTERCARD,,,,,,,,,s,d\nabc123,VISA,,,,,,,,,s,d\n457174,VISA\n`;
    expect(buildDatabase(path, parseCsv(csv))).toEqual({ rows: 1, skipped: 2, duplicates: 1 });
  });

  test("a wrong header fails and leaves the existing database intact", () => {
    expect(() => buildDatabase(dbPath, parseCsv("bin,scheme\n457173,VISA\n"))).toThrow(/header/);
    expect(existsSync(dbPath)).toBe(true);
    expect(readdirSync(join(dir, "nested"))).toEqual(["bins.db"]);
    expect(lookup(db, "457173")?.brand).toBe("VISA");
  });
});
