import assert from "node:assert";
import { test } from "node:test";
import { postgres, tsql } from "./index.js";

// The test environment has no dialect installed except postgres (see binding_postgres_test.js);
// tsql must fail with the command that installs it, not with a bare module error.
test("a dialect that is not installed names the package to install", () => {
  assert.throws(
    () => tsql.language,
    /the tsql dialect is not installed; install it with: npm install @relativelyunknown\/tree-sitter-sql-polyglot-tsql/,
  );
});

test("importing a dialect export does not load the dialect", () => {
  assert.strictEqual(typeof postgres, "object");
  assert.strictEqual(postgres.name, "postgres_sql");
});
