import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { transaction } from "./database.js";
import { invariant } from "./errors.js";
import { regularFileExists, syncDirectory } from "./filesystem.js";

interface ExecutionDatabase {
  file: string;
  schema: string;
  name: string;
  initName?: string;
  foreignKeys?: boolean;
}

function definitions(db: DatabaseSync): string {
  return JSON.stringify(db.prepare("SELECT type,name,sql FROM sqlite_master WHERE name NOT GLOB 'sqlite_*' ORDER BY name").all());
}
function version(db: DatabaseSync) { return db.prepare("PRAGMA user_version").get()?.user_version; }
function empty(db: DatabaseSync) { return db.prepare("SELECT count(*) AS n FROM sqlite_master").get()?.n === 0; }

/** Only a completely empty, unversioned execution database may be initialized. */
export function openExecutionDatabase(directory: string, spec: ExecutionDatabase): DatabaseSync {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, spec.file), expected = new DatabaseSync(":memory:");
  let schema: string;
  try { expected.exec(spec.schema); schema = definitions(expected); }
  finally { expected.close(); }

  function validate(db: DatabaseSync) {
    invariant(version(db) === 1 && definitions(db) === schema, "LOCAL_BACKUP_SCHEMA_UNSUPPORTED", `Unsupported ${spec.name}; existing data remains unchanged`);
  }
  if (regularFileExists(path)) {
    const candidate = new DatabaseSync(path, { readOnly: true });
    try {
      candidate.exec("PRAGMA trusted_schema=OFF");
      if (version(candidate) !== 0 || !empty(candidate)) validate(candidate);
    } finally { candidate.close(); }
  }

  const db = new DatabaseSync(path);
  try {
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=5000");
    if (spec.foreignKeys) db.exec("PRAGMA foreign_keys=ON");
    if (version(db) === 0) {
      invariant(empty(db), "LOCAL_BACKUP_SCHEMA_UNSUPPORTED", `Cannot initialize a nonempty ${spec.initName ?? spec.name}`);
      transaction(db, () => db.exec(spec.schema));
    }
    validate(db);
    db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL");
    syncDirectory(directory);
    return db;
  } catch (error) { db.close(); throw error; }
}
