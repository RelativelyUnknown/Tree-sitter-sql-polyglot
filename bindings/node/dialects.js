// Finds a dialect's shared library and opens it with the base addon's loadLibrary(). The contract is
// docs/dialects.md; test/dialect-loader-conformance.json holds the cases every binding must pass.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPOSITORY = "RelativelyUnknown/Tree-sitter-sql-polyglot";
const { version: VERSION } = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../package.json", import.meta.url)), "utf8"),
);
const SYMBOLS = JSON.parse(readFileSync(fileURLToPath(new URL("./dialect-symbols.json", import.meta.url)), "utf8"));

const OS = { linux: ["linux", "so"], darwin: ["macos", "dylib"], win32: ["windows", "dll"] };
const ARCH = { x64: "x64", arm64: "arm64" };

/** The release file name for a dialect on this platform, e.g. `postgres-linux-x64.so`. */
export function libraryName(dialect, platform = process.platform, arch = process.arch) {
  const os = OS[platform];
  if (!os || !ARCH[arch]) {
    throw new Error(`no dialect libraries for ${platform}/${arch}; supported: linux, macos and windows on x64 and arm64`);
  }
  return `${dialect}-${os[0]}-${ARCH[arch]}.${os[1]}`;
}

/** A path when it has a separator or ends in `.so`, `.dylib` or `.dll`; otherwise a dialect name. */
export function isPath(target) {
  return /[\\/]/.test(target) || /\.(so|dylib|dll)$/.test(target);
}

/** `$TSSQL_CACHE_DIR` or the user cache directory, plus the package name and version. */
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
 * Finds the library for a dialect: `$TSSQL_LIB_DIR`, then the cache, then (unless `TSSQL_OFFLINE=1`) the
 * release asset of this package's version, verified against its SHA256SUMS and cached.
 */
export async function resolveDialect(dialect, env = process.env) {
  if (!Object.hasOwn(SYMBOLS, dialect)) {
    throw new Error(`unknown dialect "${dialect}"; one of: ${Object.keys(SYMBOLS).sort().join(", ")}`);
  }
  const file = libraryName(dialect);
  const tried = [];

  if (env.TSSQL_LIB_DIR) {
    const candidate = join(env.TSSQL_LIB_DIR, file);
    tried.push(`$TSSQL_LIB_DIR: ${candidate}`);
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
    let library;
    let sums;
    try {
      [library, sums] = await Promise.all([download(url), download(releaseUrl("SHA256SUMS", env))]);
    } catch (cause) {
      tried[tried.length - 1] += ` (${cause.message})`;
    }
    if (library) {
      const expected = sums.toString("utf8").split("\n")
        .map((line) => line.trim().split(/\s+/))
        .find(([, path]) => path && basename(path.replace(/^\*/, "")) === file)?.[0];
      if (!expected) throw new Error(`${file} is not listed in SHA256SUMS`);
      const actual = createHash("sha256").update(library).digest("hex");
      if (actual !== expected) {
        throw new Error(`checksum mismatch for ${url}: expected ${expected}, got ${actual}`);
      }
      mkdirSync(dirname(cached), { recursive: true });
      const partial = `${cached}.${process.pid}.tmp`;
      writeFileSync(partial, library);
      renameSync(partial, cached);
      return cached;
    }
  }

  throw new Error(
    `no ${file} found. Looked in, in order:\n  ${tried.join("\n  ")}\n` +
    "Fix it by setting TSSQL_LIB_DIR to a directory with the file, passing a path to the library, " +
    "or allowing the download (unset TSSQL_OFFLINE).",
  );
}

function inferSymbol(path) {
  return SYMBOLS[basename(path).split("-")[0]];
}

/** Opens a dialect with the base addon (`native.loadLibrary`) and returns `{ name, language }`. */
export async function load(native, target, symbol, env = process.env) {
  let file;
  if (isPath(target)) {
    file = resolve(target);
    if (!existsSync(file)) throw new Error(`no such file: ${file}`);
    symbol ??= inferSymbol(file);
    if (!symbol) {
      throw new Error(`cannot tell which dialect ${basename(file)} is from its name; pass a symbol, e.g. "tree_sitter_postgres_sql"`);
    }
  } else {
    file = await resolveDialect(target, env);
    symbol ??= SYMBOLS[target];
  }
  // Pass the returned object itself to parser.setLanguage(), like the default export.
  return { name: symbol.replace(/^tree_sitter_/, ""), language: native.loadLibrary(file, symbol) };
}
