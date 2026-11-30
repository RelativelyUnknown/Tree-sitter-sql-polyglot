import assert from "node:assert";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import Parser from "tree-sitter";
import { loadDialect } from "./index.js";
import { cacheDir, isPath, libraryName, load } from "./dialects.js";
import native from "./index.js";

// The cases are test/dialect-loader-conformance.json, shared by every binding's loader. Cases that load
// need a built sqlite dialect library in TSSQL_TEST_LIB (tag.yml builds them); without it they are skipped.
const fixture = JSON.parse(readFileSync(fileURLToPath(new URL("../../test/dialect-loader-conformance.json", import.meta.url)), "utf8"));
const LIB = process.env.TSSQL_TEST_LIB;
const NAME = libraryName("sqlite");

function parses(dialect) {
  const parser = new Parser();
  parser.setLanguage(dialect);
  const tree = parser.parse("PRAGMA foreign_keys = ON;");
  assert.ok(!tree.rootNode.hasError);
}

// A scratch directory and an environment that sees no real cache, library directory or network setting.
function scratch() {
  const tmp = mkdtempSync(join(tmpdir(), "tssql-dialect-"));
  const env = { ...process.env, TSSQL_CACHE_DIR: join(tmp, "cache") };
  for (const name of ["TSSQL_LIB_DIR", "TSSQL_OFFLINE", "TSSQL_RELEASE_URL"]) delete env[name];
  return { tmp, env };
}

const open = (target, env, symbol) => load(native, target, symbol, env);

function serve(files) {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const body = files[req.url.slice(1)];
      res.statusCode = body ? 200 : 404;
      res.end(body);
    });
    server.listen(0, "127.0.0.1", () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
  });
}

const sha = (buffer) => createHash("sha256").update(buffer).digest("hex");
const mentions = (...parts) => (e) => parts.every((part) => e.message.includes(part));

const cases = {
  "path-with-separator": async () => {
    const { tmp, env } = scratch();
    copyFileSync(LIB, join(tmp, NAME));
    parses(await open(join(tmp, NAME), env));
  },
  "path-by-extension": async () => {
    const { tmp, env } = scratch();
    copyFileSync(LIB, join(tmp, NAME));
    const cwd = process.cwd();
    process.chdir(tmp);
    try {
      assert.ok(isPath(NAME));
      parses(await open(NAME, env));
    } finally {
      process.chdir(cwd);
    }
  },
  "path-with-explicit-symbol": async () => {
    const { tmp, env } = scratch();
    copyFileSync(LIB, join(tmp, "unrelated.so"));
    parses(await open(join(tmp, "unrelated.so"), env, "tree_sitter_sqlite_sql"));
  },
  "path-unknown-symbol": async () => {
    const { tmp, env } = scratch();
    copyFileSync(LIB, join(tmp, NAME));
    await assert.rejects(open(join(tmp, NAME), env, "tree_sitter_nope"), mentions(NAME, "tree_sitter_nope"));
  },
  "path-no-symbol-for-unrelated-name": async () => {
    const { tmp, env } = scratch();
    copyFileSync(LIB, join(tmp, "unrelated.so"));
    await assert.rejects(open(join(tmp, "unrelated.so"), env), /pass a symbol/);
  },
  "path-missing": async () => {
    const { tmp, env } = scratch();
    await assert.rejects(open(join(tmp, "missing.so"), env), /missing\.so/);
  },
  "name-from-lib-dir": async () => {
    const { tmp, env } = scratch();
    copyFileSync(LIB, join(tmp, NAME));
    parses(await open("sqlite", { ...env, TSSQL_LIB_DIR: tmp, TSSQL_OFFLINE: "1" }));
  },
  "name-from-cache": async () => {
    const { env } = scratch();
    mkdirSync(cacheDir(env), { recursive: true });
    copyFileSync(LIB, join(cacheDir(env), NAME));
    parses(await open("sqlite", { ...env, TSSQL_OFFLINE: "1" }));
  },
  "lib-dir-wins-over-cache": async () => {
    const { tmp, env } = scratch();
    mkdirSync(cacheDir(env), { recursive: true });
    writeFileSync(join(cacheDir(env), NAME), "not a library");
    copyFileSync(LIB, join(tmp, NAME));
    parses(await open("sqlite", { ...env, TSSQL_LIB_DIR: tmp, TSSQL_OFFLINE: "1" }));
  },
  "offline-not-found": async () => {
    const { env } = scratch();
    await assert.rejects(open("sqlite", { ...env, TSSQL_OFFLINE: "1" }), mentions(NAME, "TSSQL_LIB_DIR", "cache", "TSSQL_OFFLINE"));
  },
  "not-found-lists-locations-in-order": async () => {
    const { tmp, env } = scratch();
    await assert.rejects(open("sqlite", { ...env, TSSQL_LIB_DIR: tmp, TSSQL_OFFLINE: "1" }), (e) => {
      const at = ["TSSQL_LIB_DIR", "cache:", "download"].map((part) => e.message.indexOf(part));
      return at.every((i) => i >= 0) && at[0] < at[1] && at[1] < at[2];
    });
  },
  "unknown-dialect": async () => {
    const { env } = scratch();
    await assert.rejects(open("nosuchdialect", env), /unknown dialect.*postgres/);
  },
  "unsupported-platform": async () => {
    assert.throws(() => libraryName("sqlite", "freebsd", "riscv64"), /freebsd\/riscv64.*supported/);
  },
  "not-a-library": async () => {
    const { tmp, env } = scratch();
    const file = join(tmp, "sqlite-garbage.so");
    writeFileSync(file, "not a library");
    await assert.rejects(open(file, env), /sqlite-garbage\.so/);
  },
  "download-verifies-checksum": async () => {
    const { env } = scratch();
    const data = readFileSync(LIB);
    const { server, url } = await serve({ [NAME]: data, SHA256SUMS: `${sha(data)}  ${NAME}\n` });
    try {
      parses(await open("sqlite", { ...env, TSSQL_RELEASE_URL: url }));
      assert.ok(existsSync(join(cacheDir(env), NAME)), "the verified download is cached");
    } finally {
      server.close();
    }
  },
  "download-checksum-mismatch": async () => {
    const { env } = scratch();
    const { server, url } = await serve({ [NAME]: readFileSync(LIB), SHA256SUMS: `${"0".repeat(64)}  ${NAME}\n` });
    try {
      await assert.rejects(open("sqlite", { ...env, TSSQL_RELEASE_URL: url }), /checksum mismatch/);
      assert.ok(!existsSync(join(cacheDir(env), NAME)), "a mismatching download is not cached");
    } finally {
      server.close();
    }
  },
  "local-files-are-not-checksummed": async () => {
    const { tmp, env } = scratch();
    copyFileSync(LIB, join(tmp, NAME));
    // No SHA256SUMS anywhere: a local file loads without one.
    parses(await open("sqlite", { ...env, TSSQL_LIB_DIR: tmp, TSSQL_OFFLINE: "1" }));
  },
};

test("every fixture case has a test, and the reverse", () => {
  assert.deepStrictEqual(Object.keys(cases).sort(), fixture.cases.map((c) => c.id).sort());
});

test("loadDialect is exported from the package", () => {
  assert.strictEqual(typeof loadDialect, "function");
});

for (const c of fixture.cases) {
  test(c.id, { skip: c.needs_lib && !LIB && "TSSQL_TEST_LIB is not set" }, cases[c.id]);
}
