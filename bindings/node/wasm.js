// Loads a dialect from its WebAssembly file. The contract is docs/wasm.md; test/wasm-conformance.json
// holds the cases every binding's loader must pass.
//
// The returned Language belongs to web-tree-sitter and works only with web-tree-sitter's Parser, not
// with the native `tree-sitter` Parser that the rest of this package uses.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPOSITORY = "RelativelyUnknown/Tree-sitter-sql-polyglot";
const { version: VERSION } = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../package.json", import.meta.url)), "utf8"),
);

/** `target` is a path when it has a separator or ends in `.wasm`; otherwise it is a dialect name. */
export function isPath(target) {
  return /[\\/]/.test(target) || target.endsWith(".wasm");
}

/** `$TSSQL_CACHE_DIR`, else the platform's user cache directory, plus the package name and version. */
export function cacheDir(env = process.env, platform = process.platform) {
  let base = env.TSSQL_CACHE_DIR;
  if (!base) {
    if (platform === "win32") base = env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local");
    else if (platform === "darwin") base = join(homedir(), "Library", "Caches");
    else base = env.XDG_CACHE_HOME ?? join(homedir(), ".cache");
  }
  return join(base, "tree-sitter-sql-polyglot", VERSION);
}

// `$TSSQL_RELEASE_URL` replaces the release download directory (a mirror, or a test server).
function releaseUrl(file, env) {
  const base = env.TSSQL_RELEASE_URL ?? `https://github.com/${REPOSITORY}/releases/download/v${VERSION}`;
  return `${base}/${file}`;
}

async function download(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

/**
 * Finds `<name>.wasm`: `$TSSQL_WASM_DIR`, then the cache, then (unless `TSSQL_OFFLINE=1`) the release
 * asset of this package's version, verified against its SHA256SUMS and cached. Returns the file path.
 */
export async function resolveDialect(name, env = process.env) {
  if (!/^[a-z0-9_]+$/.test(name)) {
    throw new Error(`"${name}" is not a dialect name or a path to a .wasm file`);
  }
  const file = `${name}.wasm`;
  const tried = [];

  if (env.TSSQL_WASM_DIR) {
    const candidate = join(env.TSSQL_WASM_DIR, file);
    tried.push(`$TSSQL_WASM_DIR: ${candidate}`);
    if (existsSync(candidate)) return candidate;
  }

  const cached = join(cacheDir(env), file);
  tried.push(`cache: ${cached}`);
  if (existsSync(cached)) return cached;

  if (env.TSSQL_OFFLINE === "1") {
    tried.push("download: skipped (TSSQL_OFFLINE=1)");
  } else {
    const url = releaseUrl(file, env);
    tried.push(`download: ${url}`);
    try {
      const [wasm, sums] = await Promise.all([download(url), download(releaseUrl("SHA256SUMS", env))]);
      const expected = sums.toString("utf8").split("\n")
        .map((line) => line.trim().split(/\s+/))
        .find(([, path]) => path && basename(path.replace(/^\*/, "")) === file)?.[0];
      if (!expected) throw new Error(`${file} is not listed in SHA256SUMS`);
      const actual = createHash("sha256").update(wasm).digest("hex");
      if (actual !== expected) {
        throw new Error(`checksum mismatch for ${url}: expected ${expected}, got ${actual}`);
      }
      mkdirSync(dirname(cached), { recursive: true });
      const partial = `${cached}.${process.pid}.tmp`;
      writeFileSync(partial, wasm);
      renameSync(partial, cached);
      return cached;
    } catch (cause) {
      // A checksum mismatch must not read as "not found"; everything else falls through to the list.
      if (String(cause.message).startsWith("checksum mismatch")) throw cause;
      tried[tried.length - 1] += ` (${cause.message})`;
    }
  }

  throw new Error(
    `no ${file} found. Looked in, in order:\n  ${tried.join("\n  ")}\n` +
    "Fix it by setting TSSQL_WASM_DIR to a directory with the file, passing a path to a .wasm file, " +
    "or allowing the download (unset TSSQL_OFFLINE).",
  );
}

let initialised;

/** Loads a dialect (`"postgres"`) or a `.wasm` file path as a web-tree-sitter Language. */
export async function load(target, env = process.env) {
  let WebTreeSitter;
  try {
    WebTreeSitter = await import("web-tree-sitter");
  } catch (cause) {
    throw new Error("loading wasm dialects needs web-tree-sitter; install it with: npm install web-tree-sitter", { cause });
  }
  const file = isPath(target) ? target : await resolveDialect(target, env);
  if (!existsSync(file)) throw new Error(`no such file: ${file}`);
  initialised ??= WebTreeSitter.Parser.init();
  await initialised;
  try {
    return await WebTreeSitter.Language.load(file);
  } catch (cause) {
    throw new Error(`${file} could not be loaded as a tree-sitter language: ${cause.message}`, { cause });
  }
}
