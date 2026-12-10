import { existsSync } from "node:fs";
import { parseCsv } from "./csv";
import { buildDatabase, type BuildStats, openDatabase, readMeta } from "./db";

export const DATA_URL =
  "https://raw.githubusercontent.com/Techbuddie-Solutions/binlist-data/main/bins.csv";

export interface UpdateOptions {
  dbPath: string;
  url?: string;
  force?: boolean;
  fetchFn?: typeof fetch;
}

export type UpdateResult = { status: "current" } | ({ status: "updated" } & BuildStats);

function storedEtag(dbPath: string, url: string): string | undefined {
  if (!existsSync(dbPath)) return undefined;
  const db = openDatabase(dbPath);
  try {
    const meta = readMeta(db);
    return meta.source_url === url ? meta.etag : undefined;
  } finally {
    db.close();
  }
}

export async function update(options: UpdateOptions): Promise<UpdateResult> {
  const { dbPath, url = DATA_URL, force = false, fetchFn = fetch } = options;
  const headers: Record<string, string> = {};
  const etag = force ? undefined : storedEtag(dbPath, url);
  if (etag) headers["if-none-match"] = etag;
  const response = await fetchFn(url, { headers });
  if (response.status === 304) return { status: "current" };
  if (!response.ok) throw new Error(`Download failed: HTTP ${response.status} from ${url}`);
  const text = await response.text();
  const meta: Record<string, string> = { source_url: url };
  const newEtag = response.headers.get("etag");
  if (newEtag) meta.etag = newEtag;
  const stats = buildDatabase(dbPath, parseCsv(text), meta);
  return { status: "updated", ...stats };
}
