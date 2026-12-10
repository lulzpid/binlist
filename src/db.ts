import { mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { UsageError } from "./errors";

export const COLUMNS = [
  "bin",
  "brand",
  "type",
  "category",
  "issuer",
  "issuer_phone",
  "issuer_url",
  "alpha_2",
  "alpha_3",
  "country",
  "source",
  "seen",
] as const;

export type Column = (typeof COLUMNS)[number];
export type BinRecord = { bin: string } & Record<Exclude<Column, "bin">, string | null>;

export interface BuildStats {
  rows: number;
  skipped: number;
  duplicates: number;
}

export interface SearchFilters {
  issuer?: string | undefined;
  brand?: string | undefined;
  country?: string | undefined;
  type?: string | undefined;
  limit?: number | undefined;
}

const BIN_PATTERN = /^\d{5,8}$/;

const SCHEMA = `
  CREATE TABLE bins (
    bin TEXT PRIMARY KEY,
    brand TEXT,
    type TEXT,
    category TEXT,
    issuer TEXT,
    issuer_phone TEXT,
    issuer_url TEXT,
    alpha_2 TEXT,
    alpha_3 TEXT,
    country TEXT,
    source TEXT,
    seen TEXT
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX bins_alpha_2 ON bins (alpha_2);
  CREATE INDEX bins_brand ON bins (brand);
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT, WITHOUT ROWID;
`;

export function buildDatabase(
  path: string,
  rows: Iterable<string[]>,
  meta: Record<string, string> = {},
): BuildStats {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  rmSync(tmp, { force: true });
  const stats: BuildStats = { rows: 0, skipped: 0, duplicates: 0 };
  const db = new DatabaseSync(tmp);
  try {
    db.exec(SCHEMA);
    db.exec("BEGIN");
    const insert = db.prepare(
      `INSERT OR IGNORE INTO bins (${COLUMNS.join(", ")}) VALUES (${
        COLUMNS.map(() => "?").join(", ")
      })`,
    );
    let header = true;
    for (const row of rows) {
      if (header) {
        if (row.length !== COLUMNS.length || COLUMNS.some((name, i) => row[i] !== name)) {
          throw new Error(`Unexpected CSV header: ${row.join(",")}`);
        }
        header = false;
        continue;
      }
      if (row.length === 1 && row[0] === "") continue;
      const bin = row[0] ?? "";
      if (row.length !== COLUMNS.length || !BIN_PATTERN.test(bin)) {
        stats.skipped++;
        continue;
      }
      const result = insert.run(...row.map((value, i) => (i === 0 || value !== "" ? value : null)));
      if (result.changes === 0) stats.duplicates++;
      else stats.rows++;
    }
    if (header) throw new Error("CSV has no header row");
    const lengths = db.prepare("SELECT DISTINCT length(bin) AS n FROM bins ORDER BY n DESC").all();
    const setMeta = db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)");
    const all = {
      ...meta,
      rows: String(stats.rows),
      bin_lengths: lengths.map((r) => String(r.n)).join(","),
      built_at: new Date().toISOString(),
    };
    for (const [key, value] of Object.entries(all)) setMeta.run(key, value);
    db.exec("COMMIT");
    db.close();
  } catch (error) {
    db.close();
    rmSync(tmp, { force: true });
    throw error;
  }
  renameSync(tmp, path);
  return stats;
}

export function openDatabase(path: string): DatabaseSync {
  return new DatabaseSync(path, { readOnly: true });
}

export function readMeta(db: DatabaseSync): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of db.prepare("SELECT key, value FROM meta ORDER BY key").all()) {
    out[String(row.key)] = String(row.value);
  }
  return out;
}

export function lookup(db: DatabaseSync, digits: string): BinRecord | undefined {
  const lengths = (readMeta(db).bin_lengths ?? "").split(",").map(Number).filter(Boolean);
  const prefixes = lengths.filter((n) => n <= digits.length).map((n) => digits.slice(0, n));
  if (prefixes.length === 0) return undefined;
  const row = db
    .prepare(
      `SELECT * FROM bins WHERE bin IN (${
        prefixes.map(() => "?").join(", ")
      }) ORDER BY length(bin) DESC LIMIT 1`,
    )
    .get(...prefixes);
  return row as BinRecord | undefined;
}

export function search(db: DatabaseSync, filters: SearchFilters): BinRecord[] {
  const where: string[] = [];
  const params: string[] = [];
  if (filters.issuer) {
    where.push("issuer LIKE ? ESCAPE '\\'");
    params.push(`%${filters.issuer.replace(/[\\%_]/g, "\\$&")}%`);
  }
  if (filters.brand) {
    where.push("brand = ?");
    params.push(filters.brand.toUpperCase());
  }
  if (filters.type) {
    where.push("type = ?");
    params.push(filters.type.toUpperCase());
  }
  if (filters.country) {
    const country = filters.country.toUpperCase();
    where.push("(alpha_2 = ? OR alpha_3 = ? OR country = ?)");
    params.push(country, country, country);
  }
  if (where.length === 0) {
    throw new UsageError("search needs --issuer, --brand, --type or --country");
  }
  const limit = filters.limit ?? 20;
  if (!Number.isInteger(limit) || limit < 1) {
    throw new UsageError("--limit must be a positive integer");
  }
  const rows = db
    .prepare(`SELECT * FROM bins WHERE ${where.join(" AND ")} ORDER BY bin LIMIT ?`)
    .all(...params, limit);
  return rows as BinRecord[];
}
