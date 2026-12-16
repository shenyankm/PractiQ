import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it } from "vitest";
import { openExecutionDatabase } from "./execution-database.js";

const spec = { file: "test.sqlite", name: "test database", schema: "CREATE TABLE items(value TEXT); PRAGMA user_version=1", foreignKeys: true };
let directory: string;
beforeEach(() => { directory = mkdtempSync(join(tmpdir(), "practiq-execution-")); });
afterEach(() => rmSync(directory, { recursive: true, force: true }));

it("initializes an empty file, reapplies connection settings and preserves rows on reopen", () => {
  new DatabaseSync(join(directory, spec.file)).close();
  const db = openExecutionDatabase(directory, spec);
  try { db.exec("INSERT INTO items VALUES('retained')"); } finally { db.close(); }
  const reopened = openExecutionDatabase(directory, spec);
  try {
    expect(reopened.prepare("SELECT value FROM items").get()).toEqual({ value: "retained" });
    for (const [key, value] of Object.entries({ user_version: 1, trusted_schema: 0, foreign_keys: 1, synchronous: 2, journal_mode: "wal", busy_timeout: 5000 })) {
      expect(Object.values(reopened.prepare(`PRAGMA ${key}`).get()!)).toEqual([value]);
    }
  } finally { reopened.close(); }
});

it.each([
  "CREATE TABLE items(value TEXT)",
  "CREATE TABLE items(value BLOB); PRAGMA user_version=1",
  spec.schema + "; CREATE VIEW extra AS SELECT * FROM items",
  spec.schema + "; PRAGMA user_version=2",
])("rejects an unsupported database without changing its bytes or adding WAL files: %s", sql => {
  const path = join(directory, spec.file), db = new DatabaseSync(path);
  try { db.exec(sql); } finally { db.close(); }
  const bytes = readFileSync(path);
  expect(() => openExecutionDatabase(directory, spec)).toThrow(expect.objectContaining({ code: "LOCAL_BACKUP_SCHEMA_UNSUPPORTED" }));
  expect(readFileSync(path)).toEqual(bytes);
  expect(readdirSync(directory)).toEqual([spec.file]);
});
