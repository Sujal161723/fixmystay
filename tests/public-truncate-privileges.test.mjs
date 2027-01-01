import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  new URL("../supabase/migrations/20270101111011_revoke_public_truncate_and_default_privileges.sql", import.meta.url),
  "utf8",
);

test("revokes TRUNCATE from API roles on all current public tables", () => {
  assert.match(migration, /REVOKE\s+TRUNCATE\s+ON\s+ALL\s+TABLES\s+IN\s+SCHEMA\s+public\s+FROM\s+PUBLIC\s*,\s*anon\s*,\s*authenticated/i);
});

test("prevents postgres-owned future public tables from granting TRUNCATE to API roles", () => {
  assert.match(migration, /ALTER\s+DEFAULT\s+PRIVILEGES\s+FOR\s+ROLE\s+postgres\s+IN\s+SCHEMA\s+public\s+REVOKE\s+TRUNCATE\s+ON\s+TABLES\s+FROM\s+PUBLIC\s*,\s*anon\s*,\s*authenticated/is);
});
