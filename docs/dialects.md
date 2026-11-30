---
title: Dialect libraries
---

# Dialect libraries

The packages on PyPI, npm and crates.io contain only the ANSI base. Each dialect is a native shared
library, one file per platform, attached to every
[GitHub release](https://github.com/RelativelyUnknown/Tree-sitter-sql-polyglot/releases) together
with a `SHA256SUMS` file covering all of them. A loader in each binding finds the file (downloading
and caching it if needed), opens it with the operating system's dynamic loader and gives you the
ordinary language object, so a dialect works with the same `Parser` as the base.

## Files

`<dialect>-<os>-<arch>.<ext>`, for example `postgres-linux-x64.so` or `oracle-windows-arm64.dll`.

| os | arch | extension |
|---|---|---|
| `linux` (glibc 2.17+) | `x64`, `arm64` | `so` |
| `macos` | `x64`, `arm64` | `dylib` |
| `windows` | `x64`, `arm64` | `dll` |

`<dialect>` is one of the 22 dialect names (`base` is not needed: the package has it). Each library
exports one function, `tree_sitter_<grammar>`; the loader knows the name for each dialect.

## Loading

Each loader takes `target` and, for paths, an optional `symbol`. `target` is a **path** when it
contains a path separator or ends in `.so`, `.dylib` or `.dll`, and it is opened as given, with no
lookup and no download. The symbol is inferred from a file name that starts with a dialect name;
otherwise pass it. Anything else is a **dialect name**, resolved in this order, first existing file wins:

1. `$TSSQL_LIB_DIR/<dialect>-<os>-<arch>.<ext>`, if the variable is set.
2. The cache, `<user cache dir>/tree-sitter-sql-polyglot/<package version>/`. (`$TSSQL_CACHE_DIR`
   replaces the user cache directory.)
3. A download from the release that matches the package version (`$TSSQL_RELEASE_URL` replaces the
   release download directory, for mirrors). The file is checked against that release's `SHA256SUMS`
   and then written to the cache. `TSSQL_OFFLINE=1` skips this step.

Rules:

- The cache path contains the package version, so a library built for one release is never loaded by another.
- Downloads are always verified, and a mismatch is an error that is not cached. Paths and
  `$TSSQL_LIB_DIR` files are not verified, because you supplied them. `SHA256SUMS` comes from the
  same place as the files, so it catches corruption, not a compromised release.
- Opening a native library runs its code. Only load files you trust; the download path exists so that
  you do not have to take files from anywhere else.
- A name that is not found fails with an error that lists every location tried, in order, and how to
  fix it: set `TSSQL_LIB_DIR`, pass a path, or allow the download.
- An unsupported platform, an unknown dialect name, a file the operating system rejects, and a missing
  symbol each fail with an error that names the file or the name.

To test a grammar change, build the library from the parser source and pass the path; nothing needs
publishing (`cc -shared -fPIC -std=c11 -I src -o oracle.so src/parser.c src/scanner.c`, run in the
dialect directory after `node scripts/inflate-parsers.js`).

## Per binding

| Binding | Entry point | Returns |
|---|---|---|
| Python | `tree_sitter_sql.load_dialect(target, symbol=None)` | a capsule: `Language(load_dialect("postgres"))` |
| Node | `loadDialect(target, symbol)` | an object for `parser.setLanguage(...)` |
| Rust | `tree_sitter_sql_polyglot::load_dialect(target, symbol)` (feature `load`) | a `LanguageFn` |

`test/dialect-loader-conformance.json` lists the cases every loader must pass; each binding's tests read it.
