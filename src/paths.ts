import { homedir } from "node:os";
import { join } from "node:path";

export function defaultDbPath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.BINLIST_DB) return env.BINLIST_DB;
  const base = env.XDG_DATA_HOME || join(homedir(), ".local", "share");
  return join(base, "binlist", "bins.db");
}
