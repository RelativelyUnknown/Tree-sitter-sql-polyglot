---
title: Wasm dialects
---

# Wasm dialects

The packages on PyPI, npm and crates.io contain only the ANSI base. Every dialect is one
platform-independent WebAssembly file, `<dialect>.wasm` (`base.wasm` for the ANSI base), attached to
each [GitHub release](https://github.com/RelativelyUnknown/Tree-sitter-sql-polyglot/releases) with a
`SHA256SUMS` file covering all of them.

## Loading

Each binding's loader takes one `target`. It is a **path** when it contains a path separator or ends
in `.wasm`, and it is loaded as given, with no lookup and no download. Anything else is a **dialect
name** and is resolved in this order, first existing file wins:

1. `$TSSQL_WASM_DIR/<dialect>.wasm`, if the variable is set.
2. The cache, `<user cache dir>/tree-sitter-sql-polyglot/<package version>/<dialect>.wasm`.
   (`$TSSQL_CACHE_DIR` replaces the user cache directory.)
3. A download of `<dialect>.wasm` from the release that matches the package version
   (`$TSSQL_RELEASE_URL` replaces the release download directory, for mirrors). It is checked against
   that release's `SHA256SUMS` and then written to the cache. `TSSQL_OFFLINE=1` skips this step.

Rules:

- The cache path contains the package version, so a file built for one release is never loaded by another.
- Downloads are always verified, and a mismatch is an error that is not cached. Paths and
  `$TSSQL_WASM_DIR` files are not verified, because you supplied them. `SHA256SUMS` comes from the same
  place as the files, so it catches corruption, not a compromised release.
- A file the runtime rejects (for example an unsupported ABI version) fails with an error that names
  the file.
- A name that is not found fails with an error that lists every location tried, in order, and how to
  fix it: set `TSSQL_WASM_DIR`, pass a path, or allow the download.

To test a grammar change, build it and pass the path; nothing needs publishing:

```bash
tree-sitter build --wasm -o /tmp/oracle.wasm oracle
```

## Per binding

| Binding | Entry point | Runtime |
|---|---|---|
| Node | `loadWasm(target)` (from the package, or `bindings/node/wasm.js`) | `web-tree-sitter`, an optional peer dependency |
| Rust | planned | the `tree-sitter` crate's `wasm` feature |
| Python | planned | needs a wasm-capable binding; py-tree-sitter 0.27 has none |

The Node result is a `web-tree-sitter` `Language`. It works only with `web-tree-sitter`'s `Parser`,
not with the native `tree-sitter` parser the rest of the package uses.

```js
import { Parser } from "web-tree-sitter";
import { loadWasm } from "@relativelyunknown/tree-sitter-sql-polyglot";

await Parser.init();
const parser = new Parser();
parser.setLanguage(await loadWasm("postgres"));
const tree = parser.parse("VACUUM t;");
```

`test/wasm-conformance.json` lists the cases every loader must pass; each binding's tests read it.
