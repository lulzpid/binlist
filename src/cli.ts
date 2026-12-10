import { existsSync } from "node:fs";
import { parseArgs, styleText } from "node:util";
import pkg from "../package.json" with { type: "json" };
import { type BinRecord, lookup, openDatabase, readMeta, search } from "./db";
import { UsageError } from "./errors";
import { luhn, normalizeDigits } from "./pan";
import { defaultDbPath } from "./paths";
import { update } from "./update";

export interface Io {
  out: (line: string) => void;
  err: (line: string) => void;
  env: NodeJS.ProcessEnv;
  color: boolean;
  fetchFn?: typeof fetch;
}

export interface LookupResult {
  query: string;
  luhn: boolean | null;
  match: BinRecord | null;
}

const HELP = `binlist ${pkg.version} - BIN lookup from a local SQLite copy of binlist-data

Usage:
  binlist <bin-or-card-number>...   Look up one or more BINs
  binlist search [filters]          List BINs that match the filters
  binlist update [--force]          Download the dataset and build the database
  binlist info                      Show the database path and metadata

Options:
  --json             Print JSON
  --db <path>        Database file (default: $BINLIST_DB or the XDG data directory)
  --issuer <text>    search: issuer name contains text
  --brand <name>     search: card scheme, for example VISA
  --type <name>      search: CREDIT, DEBIT or "CHARGE CARD"
  --country <code>   search: ISO alpha-2, alpha-3 or country name
  --limit <n>        search: maximum rows (default 20)
  -h, --help         Show this help
  -v, --version      Show the version

Exit codes: 0 found, 1 no match, 2 usage error, 3 failure`;

const LABELS: [keyof BinRecord, string][] = [
  ["brand", "Brand"],
  ["type", "Type"],
  ["category", "Category"],
  ["issuer", "Issuer"],
  ["issuer_phone", "Phone"],
  ["issuer_url", "URL"],
  ["country", "Country"],
  ["source", "Source"],
  ["seen", "Seen"],
];

function paint(io: Io, format: Parameters<typeof styleText>[0], text: string): string {
  return io.color ? styleText(format, text, { validateStream: false }) : text;
}

function formatRecord(io: Io, record: BinRecord): string[] {
  const lines: string[] = [];
  for (const [key, label] of LABELS) {
    let value = record[key];
    if (!value) continue;
    if (key === "country" && record.alpha_2) value = `${value} (${record.alpha_2})`;
    lines.push(`  ${paint(io, "dim", label.padEnd(9))} ${value}`);
  }
  return lines;
}

async function ensureDatabase(io: Io, dbPath: string): Promise<void> {
  if (existsSync(dbPath)) return;
  io.err(`No database at ${dbPath}. Downloading the dataset...`);
  const options = io.fetchFn ? { dbPath, fetchFn: io.fetchFn } : { dbPath };
  const result = await update(options);
  if (result.status === "updated") io.err(`Stored ${result.rows} BINs.`);
}

async function runLookup(io: Io, dbPath: string, inputs: string[], json: boolean): Promise<number> {
  const queries = inputs.map(normalizeDigits);
  await ensureDatabase(io, dbPath);
  const db = openDatabase(dbPath);
  try {
    const results: LookupResult[] = queries.map((digits) => ({
      query: digits.slice(0, 8),
      luhn: digits.length >= 12 ? luhn(digits) : null,
      match: lookup(db, digits) ?? null,
    }));
    if (json) {
      io.out(JSON.stringify(results, null, 2));
    } else {
      results.forEach((result, index) => {
        if (index > 0) io.out("");
        if (!result.match) {
          io.out(`${paint(io, "bold", result.query)}  ${paint(io, "red", "no match")}`);
        } else {
          io.out(paint(io, "bold", result.match.bin));
          for (const line of formatRecord(io, result.match)) io.out(line);
        }
        if (result.luhn !== null) {
          const text = result.luhn ? "valid" : paint(io, "red", "invalid");
          io.out(`  ${paint(io, "dim", "Luhn".padEnd(9))} ${text}`);
        }
      });
    }
    return results.every((result) => result.match) ? 0 : 1;
  } finally {
    db.close();
  }
}

export async function main(argv: string[], io: Io): Promise<number> {
  try {
    let parsed;
    try {
      parsed = parseArgs({
        args: argv,
        allowPositionals: true,
        options: {
          json: { type: "boolean", default: false },
          db: { type: "string" },
          force: { type: "boolean", default: false },
          issuer: { type: "string" },
          brand: { type: "string" },
          type: { type: "string" },
          country: { type: "string" },
          limit: { type: "string" },
          help: { type: "boolean", short: "h", default: false },
          version: { type: "boolean", short: "v", default: false },
        },
      });
    } catch (error) {
      throw new UsageError((error as Error).message);
    }
    const { values, positionals } = parsed;
    if (values.version) {
      io.out(pkg.version);
      return 0;
    }
    if (values.help) {
      io.out(HELP);
      return 0;
    }
    const dbPath = values.db ?? defaultDbPath(io.env);
    const [command, ...rest] = positionals;

    if (command === undefined) throw new UsageError("No BIN given. Try: binlist --help");

    if (command === "update") {
      const base = { dbPath, force: values.force };
      const result = await update(io.fetchFn ? { ...base, fetchFn: io.fetchFn } : base);
      if (values.json) io.out(JSON.stringify({ path: dbPath, ...result }, null, 2));
      else if (result.status === "current") io.out(`Database is current: ${dbPath}`);
      else {
        io.out(`Stored ${result.rows} BINs in ${dbPath}`);
        if (result.skipped) io.out(`Skipped ${result.skipped} malformed rows`);
        if (result.duplicates) io.out(`Ignored ${result.duplicates} duplicate BINs`);
      }
      return 0;
    }

    if (command === "info") {
      if (!existsSync(dbPath)) {
        io.err(`No database at ${dbPath}. Run: binlist update`);
        return 1;
      }
      const db = openDatabase(dbPath);
      try {
        const info = { path: dbPath, ...readMeta(db) };
        if (values.json) io.out(JSON.stringify(info, null, 2));
        else for (const [key, value] of Object.entries(info)) io.out(`${key.padEnd(12)} ${value}`);
      } finally {
        db.close();
      }
      return 0;
    }

    if (command === "search") {
      if (rest.length > 0) throw new UsageError(`Unexpected argument: ${rest[0]}`);
      const limit = values.limit === undefined ? undefined : Number(values.limit);
      await ensureDatabase(io, dbPath);
      const db = openDatabase(dbPath);
      try {
        const rows = search(db, {
          issuer: values.issuer,
          brand: values.brand,
          type: values.type,
          country: values.country,
          limit,
        });
        if (values.json) io.out(JSON.stringify(rows, null, 2));
        else {
          for (const row of rows) {
            const parts = [row.brand, row.type, row.category, row.issuer, row.alpha_2];
            io.out(`${paint(io, "bold", row.bin.padEnd(8))} ${parts.filter(Boolean).join(" | ")}`);
          }
        }
        return rows.length > 0 ? 0 : 1;
      } finally {
        db.close();
      }
    }

    const inputs = command === "lookup" ? rest : positionals;
    if (inputs.length === 0) throw new UsageError("No BIN given. Try: binlist --help");
    return await runLookup(io, dbPath, inputs, values.json);
  } catch (error) {
    if (error instanceof UsageError) {
      io.err(`binlist: ${error.message}`);
      return 2;
    }
    io.err(`binlist: ${error instanceof Error ? error.message : String(error)}`);
    return 3;
  }
}
