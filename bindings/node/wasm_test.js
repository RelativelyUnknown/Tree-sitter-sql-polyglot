import assert from "node:assert";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { cacheDir, isPath, load } from "./wasm.js";

// The cases are test/wasm-conformance.json, shared by every binding's loader. The loading cases need a
// built dialect wasm in TSSQL_TEST_WASM (CI builds one in tag.yml); without it they are skipped.
const fixture = JSON.parse(readFileSync(fileURLToPath(new URL("../../test/wasm-conformance.json", import.meta.url)), "utf8"));
const WASM = process.env.TSSQL_TEST_WASM;

async function parses(language) {
  const { Parser } = await import("web-tree-sitter");
  const parser = new Parser();
  parser.setLanguage(language);
  const tree = parser.parse("SELECT 1;");
  assert.ok(tree.rootNode.childCount > 0);
}

// A scratch directory and an environment that sees no real cache or wasm directory.
function scratch() {
  const tmp = mkdtempSync(join(tmpdir(), "tssql-wasm-"));
  const env = { ...process.env, TSSQL_CACHE_DIR: join(tmp, "cache") };
  delete env.TSSQL_WASM_DIR;
  delete env.TSSQL_OFFLINE;
  delete env.TSSQL_RELEASE_URL;
  return { tmp, env };
}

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

const cases = {
  "path-with-separator": async () => {
    const { env } = scratch();
    await parses(await load(WASM, env));
  },
  "path-by-extension": async () => {
    const { tmp, env } = scratch();
    const cwd = process.cwd();
    process.chdir(tmp);
    try {
      copyFileSync(WASM, "relative.wasm");
      assert.ok(isPath("relative.wasm"));
      await parses(await load("relative.wasm", env));
    } finally {
      process.chdir(cwd);
    }
  },
  "path-missing": async () => {
    const { tmp, env } = scratch();
    await assert.rejects(load(join(tmp, "missing.wasm"), env), /missing\.wasm/);
  },
  "name-from-wasm-dir": async () => {
    const { tmp, env } = scratch();
    copyFileSync(WASM, join(tmp, "sample.wasm"));
    await parses(await load("sample", { ...env, TSSQL_WASM_DIR: tmp }));
  },
  "name-from-cache": async () => {
    const { env } = scratch();
    mkdirSync(cacheDir(env), { recursive: true });
    copyFileSync(WASM, join(cacheDir(env), "sample.wasm"));
    await parses(await load("sample", { ...env, TSSQL_OFFLINE: "1" }));
  },
  "wasm-dir-wins-over-cache": async () => {
    const { tmp, env } = scratch();
    mkdirSync(cacheDir(env), { recursive: true });
    writeFileSync(join(cacheDir(env), "sample.wasm"), "not wasm");
    copyFileSync(WASM, join(tmp, "sample.wasm"));
    await parses(await load("sample", { ...env, TSSQL_WASM_DIR: tmp, TSSQL_OFFLINE: "1" }));
  },
  "offline-not-found": async () => {
    const { env } = scratch();
    await assert.rejects(
      load("sample", { ...env, TSSQL_OFFLINE: "1" }),
      (e) => ["sample.wasm", "TSSQL_WASM_DIR", "cache", "TSSQL_OFFLINE"].every((part) => e.message.includes(part)),
    );
  },
  "not-found-lists-locations-in-order": async () => {
    const { tmp, env } = scratch();
    await assert.rejects(load("sample", { ...env, TSSQL_WASM_DIR: tmp, TSSQL_OFFLINE: "1" }), (e) => {
      const at = ["TSSQL_WASM_DIR", "cache", "download"].map((part) => e.message.indexOf(part));
      return at.every((i) => i >= 0) && at[0] < at[1] && at[1] < at[2];
    });
  },
  "invalid-name": async () => {
    const { env } = scratch();
    // Contains a separator, so it is a path and must fail as a missing file, never as a lookup.
    await assert.rejects(load("../escape", env), /escape/);
    await assert.rejects(load("Bad Name", env), /not a dialect name/);
  },
  "not-a-language": async () => {
    const { tmp, env } = scratch();
    const file = join(tmp, "garbage.wasm");
    writeFileSync(file, "not wasm");
    await assert.rejects(load(file, env), /garbage\.wasm/);
  },
  "download-verifies-checksum": async () => {
    const { env } = scratch();
    const wasm = readFileSync(WASM);
    const { server, url } = await serve({ "sample.wasm": wasm, SHA256SUMS: `${sha(wasm)}  sample.wasm\n` });
    try {
      await parses(await load("sample", { ...env, TSSQL_RELEASE_URL: url }));
      assert.ok(existsSync(join(cacheDir(env), "sample.wasm")), "the verified download is cached");
    } finally {
      server.close();
    }
  },
  "download-checksum-mismatch": async () => {
    const { env } = scratch();
    const wasm = readFileSync(WASM);
    const { server, url } = await serve({ "sample.wasm": wasm, SHA256SUMS: `${"0".repeat(64)}  sample.wasm\n` });
    try {
      await assert.rejects(load("sample", { ...env, TSSQL_RELEASE_URL: url }), /checksum mismatch/);
      assert.ok(!existsSync(join(cacheDir(env), "sample.wasm")), "a mismatching download is not cached");
    } finally {
      server.close();
    }
  },
  "local-files-are-not-checksummed": async () => {
    const { tmp, env } = scratch();
    copyFileSync(WASM, join(tmp, "sample.wasm"));
    // No SHA256SUMS anywhere: a local file loads without one.
    await parses(await load("sample", { ...env, TSSQL_WASM_DIR: tmp, TSSQL_OFFLINE: "1" }));
  },
};

test("every fixture case has a test, and the reverse", () => {
  assert.deepStrictEqual(Object.keys(cases).sort(), fixture.cases.map((c) => c.id).sort());
});

for (const c of fixture.cases) {
  test(c.id, { skip: c.needs_wasm && !WASM && "TSSQL_TEST_WASM is not set" }, cases[c.id]);
}
