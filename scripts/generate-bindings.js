#!/usr/bin/env node
/**
 * Regenerates the Rust/Node/Python native binding source files so that they
 * expose the base grammar plus every dialect extension as a named export,
 * following the same "one compiled unit, multiple named languages" pattern
 * tree-sitter-typescript uses for {typescript, tsx}.
 *
 * Run after scripts/generate-all.js (each dialect's own src/parser.c must
 * already exist) and whenever a dialect is added or removed.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';

import { GYP_CFLAGS_CONDITIONS, LANGUAGE_TYPE_TAG_DECL } from './stage-packages.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

const GO_MODULE = readFileSync(`${ROOT}/go.mod`, 'utf8').match(/^module\s+(\S+)/m)[1];

// CMakeLists.txt is itself one of this script's outputs (see the C/CMake
// section below), so its version/URL are read from package.json - the same
// manifest bump-version.sh updates first - rather than from the file this
// script is about to overwrite.
const PKG = JSON.parse(readFileSync(`${ROOT}/package.json`, 'utf8'));
const CMAKE_VERSION = PKG.version;
const CMAKE_HOMEPAGE_URL = PKG.repository.url;

const DIALECT_DIRS = [
  'spark', 'postgres', 'mysql', 'databricks', 'snowflake', 'bigquery',
  'mariadb', 'sqlite', 'hive', 'oracle', 'db2', 'tsql', 'duckdb', 'trino',
  'athena', 'redshift', 'clickhouse', 'flink', 'cockroachdb', 'spanner',
  'teradata', 'hana',
];

const DIALECTS = DIALECT_DIRS.map((dir) => {
  const grammarSrc = readFileSync(`${ROOT}/${dir}/grammar.js`, 'utf8');
  const grammarName = grammarSrc.match(/name:\s*'([^']+)'/)[1];
  return {
    dir,
    grammarName,
    // e.g. "databricks_sql" -> "tree_sitter_databricks_sql"
    cSymbol: `tree_sitter_${grammarName}`,
    // Rust/JS/Python identifier suffix, e.g. "databricks"
    ident: dir,
    upper: dir.toUpperCase(),
    // PascalCase for Swift target/product names, e.g. "cockroachdb" -> "Cockroachdb"
    pascal: dir[0].toUpperCase() + dir.slice(1),
  };
});

// ── Rust ────────────────────────────────────────────────────────────────────
// The root crate compiles the ANSI base. Each dialect is its own crate under packages/cargo/<dialect>
// (generated here, committed: Cargo needs every optional path dependency to exist when it resolves
// the lockfile), and a Cargo feature of the same name turns on that optional dependency and
// re-exports its LANGUAGE_*/NODE_TYPES_*/HIGHLIGHTS_QUERY_* constants. The dialect crates carry only
// manifests and glue; scripts/stage-packages.js copies in the blobs and scanner at package time.

// The build script's inflate() and compile() are identical in the root crate and in every dialect crate.
const RUST_BUILD_FNS = `fn out_dir() -> PathBuf {
    PathBuf::from(env::var("OUT_DIR").unwrap())
}

/// Decompresses the committed \`.br\` blob into OUT_DIR (\`cargo publish\`
/// forbids build scripts from writing back into the source tree).
fn inflate(src_dir: &Path, ident: &str, file: &str) -> PathBuf {
    let blob_path = src_dir.join(format!("{file}.br"));
    println!("cargo:rerun-if-changed={}", blob_path.display());

    let compressed = fs::read(&blob_path).unwrap_or_else(|e| {
        panic!("missing {}: {e} (run \`node scripts/stage-packages.js cargo\`)", blob_path.display())
    });

    let mut out = Vec::new();
    brotli::BrotliDecompress(&mut compressed.as_slice(), &mut out)
        .unwrap_or_else(|e| panic!("failed to inflate {}: {e}", blob_path.display()));

    let out_path = out_dir().join(format!("{ident}_{file}"));
    fs::write(&out_path, out).unwrap_or_else(|e| panic!("failed to write {}: {e}", out_path.display()));
    out_path
}

fn compile(name: &str, ident: &str, src_dir: &Path) {
    let mut c_config = cc::Build::new();
    c_config.std("c11").include(src_dir);

    #[cfg(target_env = "msvc")]
    c_config.flag("-utf-8");

    if std::env::var("TARGET").unwrap() == "wasm32-unknown-unknown" {
        let Ok(wasm_headers) = std::env::var("DEP_TREE_SITTER_LANGUAGE_WASM_HEADERS") else {
            panic!("Environment variable DEP_TREE_SITTER_LANGUAGE_WASM_HEADERS must be set by the language crate");
        };
        let Ok(wasm_src) =
            std::env::var("DEP_TREE_SITTER_LANGUAGE_WASM_SRC").map(std::path::PathBuf::from)
        else {
            panic!("Environment variable DEP_TREE_SITTER_LANGUAGE_WASM_SRC must be set by the language crate");
        };

        c_config.include(&wasm_headers);
        c_config.files([
            wasm_src.join("stdio.c"),
            wasm_src.join("stdlib.c"),
            wasm_src.join("string.c"),
        ]);
    }

    let parser_path = inflate(src_dir, ident, "parser.c");
    c_config.file(&parser_path);

    inflate(src_dir, ident, "node-types.json");

    let scanner_path = src_dir.join("scanner.c");
    if scanner_path.exists() {
        c_config.file(&scanner_path);
        println!("cargo:rerun-if-changed={}", scanner_path.to_str().unwrap());
    }

    c_config.compile(name);
}`;

// ── Rust: root crate, bindings/rust/lib.rs ──
{
  const reexports = DIALECTS.map((d) => `
#[cfg(feature = "${d.dir}")]
pub use tree_sitter_sql_polyglot_${d.ident}::{
    HIGHLIGHTS_QUERY as HIGHLIGHTS_QUERY_${d.upper}, LANGUAGE as LANGUAGE_${d.upper},
    NODE_TYPES as NODE_TYPES_${d.upper},
};`).join('\n');

  const tests = DIALECTS.map((d) => `
    #[cfg(feature = "${d.dir}")]
    #[test]
    fn test_can_load_${d.ident}_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE_${d.upper}.into())
            .expect("Error loading ${d.grammarName} parser");
    }

    #[cfg(feature = "${d.dir}")]
    #[test]
    fn test_${d.ident}_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE_${d.upper}.into(), super::HIGHLIGHTS_QUERY_${d.upper})
            .expect("${d.grammarName} highlights query does not compile");
    }`).join('\n');

  const content = `//! This crate provides the ANSI SQL language support for the [tree-sitter][] parsing library.
//!
//! Each dialect is its own crate, \`tree-sitter-sql-polyglot-<dialect>\`, and a Cargo feature of the
//! same name turns it on and re-exports its \`LANGUAGE_*\`, \`NODE_TYPES_*\` and \`HIGHLIGHTS_QUERY_*\`
//! constants from here (\`features = ["postgres"]\`, or \`full\` for every dialect).
//!
//! Typically, you will use the [LANGUAGE][] constant to add this language to a
//! tree-sitter [Parser][], and then use the parser to parse some code:
//!
//! \`\`\`
//! let code = r#"
//! "#;
//! let mut parser = tree_sitter::Parser::new();
//! let language = tree_sitter_sql_polyglot::LANGUAGE;
//! parser
//!     .set_language(&language.into())
//!     .expect("Error loading Sql parser");
//! let tree = parser.parse(code, None).unwrap();
//! assert!(!tree.root_node().has_error());
//! \`\`\`
//!
//! [Parser]: https://docs.rs/tree-sitter/*/tree_sitter/struct.Parser.html
//! [tree-sitter]: https://tree-sitter.github.io/

use tree_sitter_language::LanguageFn;

extern "C" {
    fn tree_sitter_sql() -> *const ();
}

/// The tree-sitter [\`LanguageFn\`][LanguageFn] for this grammar.
///
/// [LanguageFn]: https://docs.rs/tree-sitter-language/*/tree_sitter_language/struct.LanguageFn.html
pub const LANGUAGE: LanguageFn = unsafe { LanguageFn::from_raw(tree_sitter_sql) };

/// The content of the [\`node-types.json\`][] file for this grammar.
///
/// [\`node-types.json\`]: https://tree-sitter.github.io/tree-sitter/using-parsers#static-node-types
pub const NODE_TYPES: &str = include_str!(concat!(env!("OUT_DIR"), "/base_node-types.json"));

pub const HIGHLIGHTS_QUERY: &str = include_str!("../../queries/highlights.scm");
${reexports}

#[cfg(test)]
mod tests {
    #[test]
    fn test_can_load_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE.into())
            .expect("Error loading Sql parser");
    }

    #[test]
    fn test_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE.into(), super::HIGHLIGHTS_QUERY)
            .expect("Sql highlights query does not compile");
    }
${tests}
}
`;
  writeFileSync(`${ROOT}/bindings/rust/lib.rs`, content);
}

// ── Rust: root crate, bindings/rust/build.rs ──
{
  const content = `use std::env;
use std::fs;
use std::path::{Path, PathBuf};

${RUST_BUILD_FNS}

fn main() {
    compile("tree-sitter-sql", "base", "src".as_ref());

    println!("cargo:rustc-check-cfg=cfg(with_highlights_query)");
    if !"queries/highlights.scm".is_empty() && std::path::Path::new("queries/highlights.scm").exists() {
        println!("cargo:rustc-cfg=with_highlights_query");
    }
    println!("cargo:rustc-check-cfg=cfg(with_injections_query)");
    if !"queries/injections.scm".is_empty() && std::path::Path::new("queries/injections.scm").exists() {
        println!("cargo:rustc-cfg=with_injections_query");
    }
    println!("cargo:rustc-check-cfg=cfg(with_locals_query)");
    if !"queries/locals.scm".is_empty() && std::path::Path::new("queries/locals.scm").exists() {
        println!("cargo:rustc-cfg=with_locals_query");
    }
    println!("cargo:rustc-check-cfg=cfg(with_tags_query)");
    if !"queries/tags.scm".is_empty() && std::path::Path::new("queries/tags.scm").exists() {
        println!("cargo:rustc-cfg=with_tags_query");
    }
}
`;
  writeFileSync(`${ROOT}/bindings/rust/build.rs`, content);
}

// ── Rust: root Cargo.toml dialect features and optional dependencies ──
// Only the regions between the markers are generated; the rest of the manifest is hand-written.
{
  const replaceRegion = (text, name, body) => {
    const begin = `# BEGIN generated: ${name} (scripts/generate-bindings.js)`;
    const end = `# END generated: ${name}`;
    const from = text.indexOf(begin);
    const to = text.indexOf(end);
    if (from < 0 || to < 0) throw new Error(`Cargo.toml: missing markers for ${name}`);
    return `${text.slice(0, from)}${begin}\n${body}\n${text.slice(to)}`;
  };

  const features = [
    `full = [\n${DIALECTS.map((d) => `    "${d.dir}",`).join('\n')}\n]`,
    ...DIALECTS.map((d) => `${d.dir} = ["dep:tree-sitter-sql-polyglot-${d.ident}"]`),
  ].join('\n');
  const deps = DIALECTS.map((d) =>
    `tree-sitter-sql-polyglot-${d.ident} = { version = "=${CMAKE_VERSION}", path = "packages/cargo/${d.ident}", optional = true }`).join('\n');

  let cargo = readFileSync(`${ROOT}/Cargo.toml`, 'utf8');
  cargo = replaceRegion(cargo, 'dialect features', features);
  cargo = replaceRegion(cargo, 'dialect dependencies', deps);
  writeFileSync(`${ROOT}/Cargo.toml`, cargo);
}

// ── Rust: one crate per dialect, packages/cargo/<dialect>/{Cargo.toml,build.rs,README.md,src/lib.rs} ──
for (const d of DIALECTS) {
  const dir = `${ROOT}/packages/cargo/${d.ident}`;
  mkdirSync(`${dir}/src`, { recursive: true });

  writeFileSync(`${dir}/Cargo.toml`, `[package]
name = "tree-sitter-sql-polyglot-${d.ident}"
description = "The ${d.grammarName} dialect of tree-sitter-sql-polyglot"
version = "${CMAKE_VERSION}"
authors = ["relativelyunknown"]
license = "MIT"
readme = "README.md"
keywords = ["incremental", "parsing", "tree-sitter", "sql", "${d.ident}"]
categories = ["parsing", "text-editors"]
repository = "https://github.com/relativelyunknown/tree-sitter-sql-polyglot.git"
edition = "2021"
autoexamples = false

build = "build.rs"
# Only the Brotli-compressed blobs ship: build.rs inflates them into OUT_DIR before compiling.
# scripts/stage-packages.js copies them, the scanner and the headers in; they are gitignored.
include = [
    "/LICENSE", "/README.md", "build.rs", "src/lib.rs",
    "src/*.br", "src/scanner.c", "src/base_scanner.c", "src/tree_sitter/*",
    "queries/highlights.bundled.scm",
]

[lib]
path = "src/lib.rs"

[dependencies]
tree-sitter-language = "0.1"

[build-dependencies]
cc = "~1.2.1"
brotli = "7"

[dev-dependencies]
tree-sitter = "~0.25.0"
`);

  writeFileSync(`${dir}/build.rs`, `use std::env;
use std::fs;
use std::path::{Path, PathBuf};

${RUST_BUILD_FNS}

fn main() {
    compile("tree-sitter-sql-${d.ident}", "${d.ident}", "src".as_ref());
}
`);

  writeFileSync(`${dir}/src/lib.rs`, `//! The ${d.grammarName} dialect of [tree-sitter-sql-polyglot][], as its own crate.
//!
//! Most people enable it through the \`${d.dir}\` feature of the \`tree-sitter-sql-polyglot\` crate,
//! which re-exports these constants as \`LANGUAGE_${d.upper}\` and so on. This crate is
//! self-contained and does not need the base crate.
//!
//! [tree-sitter-sql-polyglot]: https://crates.io/crates/tree-sitter-sql-polyglot

use tree_sitter_language::LanguageFn;

extern "C" {
    fn ${d.cSymbol}() -> *const ();
}

/// The tree-sitter [\`LanguageFn\`][LanguageFn] for the ${d.grammarName} dialect.
///
/// [LanguageFn]: https://docs.rs/tree-sitter-language/*/tree_sitter_language/struct.LanguageFn.html
pub const LANGUAGE: LanguageFn = unsafe { LanguageFn::from_raw(${d.cSymbol}) };

/// The content of the [\`node-types.json\`][] file for the ${d.grammarName} dialect.
///
/// [\`node-types.json\`]: https://tree-sitter.github.io/tree-sitter/using-parsers#static-node-types
pub const NODE_TYPES: &str = include_str!(concat!(env!("OUT_DIR"), "/${d.ident}_node-types.json"));

/// The syntax highlighting query for the ${d.grammarName} dialect: the base
/// highlights plus the dialect's own, minus any pattern this dialect's grammar
/// can't compile. The base crate's \`HIGHLIGHTS_QUERY\` does not compile against a dialect.
pub const HIGHLIGHTS_QUERY: &str = include_str!("../queries/highlights.bundled.scm");

#[cfg(test)]
mod tests {
    #[test]
    fn test_can_load_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE.into())
            .expect("Error loading ${d.grammarName} parser");
    }

    #[test]
    fn test_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE.into(), super::HIGHLIGHTS_QUERY)
            .expect("${d.grammarName} highlights query does not compile");
    }
}
`);

  writeFileSync(`${dir}/README.md`, `# tree-sitter-sql-polyglot-${d.ident}

The ${d.grammarName} dialect of [tree-sitter-sql-polyglot](https://github.com/relativelyunknown/tree-sitter-sql-polyglot),
as its own crate. Most people enable it through the base crate:

\`\`\`toml
tree-sitter-sql-polyglot = { version = "${CMAKE_VERSION}", features = ["${d.dir}"] }
\`\`\`

\`\`\`rust
use tree_sitter_sql_polyglot::LANGUAGE_${d.upper};
\`\`\`

Or depend on this crate directly and use \`tree_sitter_sql_polyglot_${d.ident}::LANGUAGE\`. It is
self-contained and does not need the base crate.
`);
}

// ── Node: bindings/node/binding.cc ──────────────────────────────────────────
// Base only. Each dialect is its own package with its own native addon
// (scripts/stage-packages.js generates its binding.cc and binding.gyp).
{
  const content = `#include <napi.h>

typedef struct TSLanguage TSLanguage;

extern "C" TSLanguage *tree_sitter_sql();

${LANGUAGE_TYPE_TAG_DECL}

Napi::Object Init(Napi::Env env, Napi::Object exports) {
    exports["name"] = Napi::String::New(env, "sql");
    auto language = Napi::External<TSLanguage>::New(env, tree_sitter_sql());
    language.TypeTag(&LANGUAGE_TYPE_TAG);
    exports["language"] = language;
    return exports;
}

NODE_API_MODULE(tree_sitter_sql_binding, Init)
`;
  writeFileSync(`${ROOT}/bindings/node/binding.cc`, content);
}

// ── Node: binding.gyp ────────────────────────────────────────────────────────
// Base target only; a dialect's own package carries its own binding.gyp.
{
  const cflagsConditions = GYP_CFLAGS_CONDITIONS;

  const baseTarget = `        {
            "target_name": "tree_sitter_sql_binding",
            "dependencies": [
                "<!(node -p \\"require('node-addon-api').targets\\"):node_addon_api_except",
            ],
            "include_dirs": ["src"],
            "sources": [
                "bindings/node/binding.cc",
                "src/parser.c",
                "src/scanner.c",
            ],
${cflagsConditions}
        }`;

  const content = `{
    "targets": [
${baseTarget}
    ]
}
`;
  writeFileSync(`${ROOT}/binding.gyp`, content);
}

// ── Node: bindings/node/index.js ────────────────────────────────────────────
// The base grammar is bundled. Each dialect is its own package
// (@relativelyunknown/tree-sitter-sql-polyglot-<dialect>, see scripts/stage-packages.js), required
// lazily on first access, so importing a dialect export is free and a missing package is reported
// with the command that installs it.
{
  const dialectExports = DIALECTS.map((d) =>
    `export const ${d.ident} = lazyDialect("${d.grammarName}", "${d.ident}");`).join('\n');

  const content = `import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const isBun = typeof process.versions.bun === "string";
const require = createRequire(import.meta.url);

// node-gyp-build always resolves to the alphabetically first .node file;
// mirror its search order for one exact name.
function loadTarget(targetName) {
  const candidates = [
    join(root, "build", "Release", \`\${targetName}.node\`),
    join(root, "build", "Debug", \`\${targetName}.node\`),
    join(root, "prebuilds", \`\${process.platform}-\${process.arch}\`, \`\${targetName}.node\`),
  ];
  for (const file of candidates) {
    if (existsSync(file)) return require(file);
  }
  throw new Error(\`No native build found for "\${targetName}". Looked in:\\n  \${candidates.join("\\n  ")}\`);
}

// Reads a query file on first access and caches it; undefined if it's absent.
function lazyQuery(object, prop, path) {
  Object.defineProperty(object, prop, {
    configurable: true,
    enumerable: true,
    get() {
      delete object[prop];
      try {
        object[prop] = readFileSync(path, "utf8");
      } catch { }
      return object[prop];
    }
  });
}

// A dialect lives in its own package, tree-sitter-sql-polyglot-<dialect>.
function requireDialect(dialect) {
  const pkg = \`@relativelyunknown/tree-sitter-sql-polyglot-\${dialect}\`;
  try {
    return require(pkg);
  } catch (e) {
    if (e?.code === "MODULE_NOT_FOUND" && String(e.message).includes(pkg)) {
      throw new Error(\`the \${dialect} dialect is not installed; install it with: npm install \${pkg}\`, { cause: e });
    }
    throw e;
  }
}

// Pass the dialect object itself to parser.setLanguage(), like the default
// export: node-tree-sitter caches per-language node classes on that object
// (built from nodeTypeInfo), which it can't do on the bare \`language\` value.
function lazyDialect(grammarName, dialect) {
  const object = { name: grammarName };
  for (const prop of ["language", "nodeTypeInfo", "HIGHLIGHTS_QUERY"]) {
    Object.defineProperty(object, prop, {
      configurable: true,
      enumerable: true,
      get() {
        const value = requireDialect(dialect)[prop];
        Object.defineProperty(object, prop, { value, enumerable: true, configurable: true });
        return value;
      }
    });
  }
  return object;
}

const binding = isBun
  // Support \`bun build --compile\` by being statically analyzable enough to find the .node file at build-time
  ? await import(\`\${root}/prebuilds/\${process.platform}-\${process.arch}/tree_sitter_sql_binding.node\`)
  : loadTarget("tree_sitter_sql_binding");

try {
  const nodeTypes = await import(\`\${root}/src/node-types.json\`, { with: { type: "json" } });
  binding.nodeTypeInfo = nodeTypes.default;
} catch { }

const queries = [
  ["HIGHLIGHTS_QUERY", \`\${root}/queries/highlights.scm\`],
  ["INJECTIONS_QUERY", \`\${root}/queries/injections.scm\`],
  ["LOCALS_QUERY", \`\${root}/queries/locals.scm\`],
  ["TAGS_QUERY", \`\${root}/queries/tags.scm\`],
];

for (const [prop, path] of queries) {
  lazyQuery(binding, prop, path);
}

${dialectExports}

export default binding;
`;
  writeFileSync(`${ROOT}/bindings/node/index.js`, content);
}

// ── Node: bindings/node/index.d.ts ──────────────────────────────────────────
{
  const dialectDecls = DIALECTS.map((d) => `
/** The tree-sitter language object for the ${d.grammarName} dialect. */
export declare const ${d.ident}: Dialect;`).join('\n');

  const content = `type BaseNode = {
  type: string;
  named: boolean;
};

type ChildNode = {
  multiple: boolean;
  required: boolean;
  types: BaseNode[];
};

type NodeInfo =
  | (BaseNode & {
      subtypes: BaseNode[];
    })
  | (BaseNode & {
      fields: { [name: string]: ChildNode };
      children: ChildNode[];
    });

/**
 * The tree-sitter language object for this grammar.
 *
 * @see {@linkcode https://tree-sitter.github.io/node-tree-sitter/interfaces/Parser.Language.html Parser.Language}
 *
 * @example
 * import Parser from "tree-sitter";
 * import SQL from "tree-sitter-sql";
 *
 * const parser = new Parser();
 * parser.setLanguage(SQL);
 */
declare const binding: {
  /**
   * The inner language object.
   * @private
   */
  language: unknown;

  /**
   * The content of the \`node-types.json\` file for this grammar.
   *
   * @see {@linkplain https://tree-sitter.github.io/tree-sitter/using-parsers/6-static-node-types Static Node Types}
   */
  nodeTypeInfo: NodeInfo[];

  /** The syntax highlighting query for this grammar. */
  HIGHLIGHTS_QUERY?: string;

  /** The language injection query for this grammar. */
  INJECTIONS_QUERY?: string;

  /** The local variable query for this grammar. */
  LOCALS_QUERY?: string;

  /** The symbol tagging query for this grammar. */
  TAGS_QUERY?: string;
};

export default binding;

/**
 * A dialect grammar, loaded lazily on first access to \`language\`. Pass the
 * object itself to \`parser.setLanguage(postgres)\`, like the default export.
 */
type Dialect = {
  /** The grammar name, e.g. \`"postgres_sql"\`. */
  name: string;

  /**
   * The inner language object.
   * @private
   */
  language: unknown;

  /** The content of this dialect's \`node-types.json\` file. */
  nodeTypeInfo: NodeInfo[];

  /**
   * The syntax highlighting query for this dialect: the base highlights plus
   * the dialect's own, minus any pattern this dialect's grammar can't compile.
   * The base \`HIGHLIGHTS_QUERY\` does not compile against a dialect.
   */
  HIGHLIGHTS_QUERY?: string;
};
${dialectDecls}
`;
  writeFileSync(`${ROOT}/bindings/node/index.d.ts`, content);
}

// ── Python: binding.c ───────────────────────────────────────────────────────
// Base only. Each dialect's own extension module is generated into its own package by
// scripts/stage-packages.js.
{
  const content = `#include <Python.h>

typedef struct TSLanguage TSLanguage;

TSLanguage *tree_sitter_sql(void);

static PyObject* _binding_language(PyObject *Py_UNUSED(self), PyObject *Py_UNUSED(args)) {
    return PyCapsule_New(tree_sitter_sql(), "tree_sitter.Language", NULL);
}

static struct PyModuleDef_Slot slots[] = {
#ifdef Py_GIL_DISABLED
    {Py_mod_gil, Py_MOD_GIL_NOT_USED},
#endif
    {0, NULL}
};

static PyMethodDef methods[] = {
    {"language", _binding_language, METH_NOARGS,
     "Get the tree-sitter language for this grammar."},
    {NULL, NULL, 0, NULL}
};

static struct PyModuleDef module = {
    .m_base = PyModuleDef_HEAD_INIT,
    .m_name = "_binding",
    .m_doc = NULL,
    .m_size = 0,
    .m_methods = methods,
    .m_slots = slots,
};

PyMODINIT_FUNC PyInit__binding(void) {
    return PyModuleDef_Init(&module);
}
`;
  writeFileSync(`${ROOT}/bindings/python/tree_sitter_sql/binding.c`, content);
}

// ── Python: bindings/python/tree_sitter_sql/__init__.py ─────────────────────
// PEP 562 module-level __getattr__ imports each dialect's own package
// (tree_sitter_sql_<dialect>, see scripts/stage-packages.js) only on first access. A dialect that
// is not installed raises an ImportError naming the extra that provides it.
{
  const reexports = DIALECTS.map((d) => `"language_${d.ident}": "${d.ident}",`).join('\n    ');
  const allNames = DIALECTS.map((d) => `"language_${d.ident}"`).join(',\n    ');
  const queryNames = DIALECTS.map((d) => `"HIGHLIGHTS_QUERY_${d.upper}"`).join(',\n    ');

  const content = `"""Tree-sitter Grammar for SQL (ANSI base; dialects are optional extras)"""

import importlib
from importlib.resources import files as _files

from ._binding import language

# name -> dialect, for the lazy __getattr__ below. Each dialect lives in its own distribution,
# tree-sitter-sql-polyglot-<dialect>, importable as tree_sitter_sql_<dialect>.
_DIALECTS = {
    ${reexports}
}


def _dialect_module(dialect):
    module = f"tree_sitter_sql_{dialect}"
    try:
        return importlib.import_module(module)
    except ModuleNotFoundError as e:
        if e.name != module:
            raise
        raise ImportError(
            f"the {dialect} dialect is not installed; "
            f'install it with: pip install "tree-sitter-sql-polyglot[{dialect}]"'
        ) from e


def __getattr__(name):
    if name in _DIALECTS:
        fn = _dialect_module(_DIALECTS[name]).language
        globals()[name] = fn
        return fn

    if name == "HIGHLIGHTS_QUERY":
        globals()[name] = (_files(f"{__package__}.queries") / "highlights.scm").read_text()
        return globals()[name]
    # A dialect's standalone highlights (see scripts/bundle-highlights.js);
    # the base HIGHLIGHTS_QUERY does not compile against a dialect.
    if name.startswith("HIGHLIGHTS_QUERY_"):
        dialect = name[len("HIGHLIGHTS_QUERY_"):].lower()
        if f"language_{dialect}" in _DIALECTS:
            globals()[name] = _dialect_module(dialect).HIGHLIGHTS_QUERY
            return globals()[name]

    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")


__all__ = [
    "language",
    ${allNames},
    "HIGHLIGHTS_QUERY",
    ${queryNames},
]


def __dir__():
    return sorted(__all__ + [
        "__all__", "__builtins__", "__cached__", "__doc__", "__file__",
        "__loader__", "__name__", "__package__", "__path__", "__spec__",
    ])
`;
  writeFileSync(`${ROOT}/bindings/python/tree_sitter_sql/__init__.py`, content);
}

// ── Python: bindings/python/tree_sitter_sql/__init__.pyi ────────────────────
{
  const fnDecls = DIALECTS.map((d) => `
def language_${d.ident}() -> CapsuleType:
    """The tree-sitter language function for the ${d.grammarName} dialect."""`).join('\n');
  const queryDecls = DIALECTS.map((d) => `
HIGHLIGHTS_QUERY_${d.upper}: Final[str]
"""The syntax highlighting query for the ${d.grammarName} dialect."""`).join('\n');

  const content = `from typing import Final
from typing_extensions import CapsuleType

HIGHLIGHTS_QUERY: Final[str] | None
"""The syntax highlighting query for this grammar."""

INJECTIONS_QUERY: Final[str] | None
"""The language injection query for this grammar."""

LOCALS_QUERY: Final[str] | None
"""The local variable query for this grammar."""

TAGS_QUERY: Final[str] | None
"""The symbol tagging query for this grammar."""
${queryDecls}

def language() -> CapsuleType:
    """The tree-sitter language function for this grammar."""
${fnDecls}
`;
  writeFileSync(`${ROOT}/bindings/python/tree_sitter_sql/__init__.pyi`, content);
}

// ── Go: bindings/go/<dialect>/binding.go + binding_test.go ──────────────────
// bindings/go/binding.go (base) is hand-maintained, not generated here. Each
// dialect is its own subpackage; cgo only compiles what's actually imported.
for (const d of DIALECTS) {
  const dir = `${ROOT}/bindings/go/${d.ident}`;
  mkdirSync(dir, { recursive: true });

  const binding = `package ${d.ident}

// #cgo CFLAGS: -std=c11 -fPIC
// #include "../../../${d.dir}/src/parser.c"
// #include "../../../${d.dir}/src/scanner.c"
import "C"

import "unsafe"

// Language returns the tree-sitter Language for the ${d.grammarName} dialect.
func Language() unsafe.Pointer {
	return unsafe.Pointer(C.${d.cSymbol}())
}
`;
  writeFileSync(`${dir}/binding.go`, binding);

  const test = `package ${d.ident}_test

import (
	"testing"

	${d.ident} "${GO_MODULE}/bindings/go/${d.ident}"
	tree_sitter "github.com/tree-sitter/go-tree-sitter"
)

func TestCanLoadGrammar(t *testing.T) {
	language := tree_sitter.NewLanguage(${d.ident}.Language())
	if language == nil {
		t.Errorf("Error loading ${d.grammarName} grammar")
	}
}
`;
  writeFileSync(`${dir}/binding_test.go`, test);
}

// ── Swift: Package.swift + bindings/swift/TreeSitterSql<Dialect>/*.h ───────
// One SPM target + library product per dialect, alongside base.
{
  const headerGuard = (d) => `TREE_SITTER_${d.upper}_SQL_H_`;

  for (const d of DIALECTS) {
    const headerDir = `${ROOT}/bindings/swift/TreeSitterSql${d.pascal}`;
    mkdirSync(headerDir, { recursive: true });
    writeFileSync(`${headerDir}/${d.ident}.h`, `#ifndef ${headerGuard(d)}
#define ${headerGuard(d)}

typedef struct TSLanguage TSLanguage;

#ifdef __cplusplus
extern "C" {
#endif

const TSLanguage *${d.cSymbol}(void);

#ifdef __cplusplus
}
#endif

#endif // ${headerGuard(d)}
`);

    const testDir = `${ROOT}/bindings/swift/TreeSitterSql${d.pascal}Tests`;
    mkdirSync(testDir, { recursive: true });
    writeFileSync(`${testDir}/TreeSitterSql${d.pascal}Tests.swift`, `import XCTest
import SwiftTreeSitter
import TreeSitterSql${d.pascal}

final class TreeSitterSql${d.pascal}Tests: XCTestCase {
    func testCanLoadGrammar() throws {
        let parser = Parser()
        let language = Language(language: ${d.cSymbol}())
        XCTAssertNoThrow(try parser.setLanguage(language),
                         "Error loading ${d.grammarName} grammar")
    }
}
`);
  }

  const dialectProducts = DIALECTS.map((d) => `        .library(name: "TreeSitterSql${d.pascal}", targets: ["TreeSitterSql${d.pascal}"]),`).join('\n');

  const dialectTargets = DIALECTS.map((d) => `        .target(
            name: "TreeSitterSql${d.pascal}",
            dependencies: [],
            path: ".",
            sources: [
                "${d.dir}/src/parser.c",
                "${d.dir}/src/scanner.c"
            ],
            resources: [
                .copy("${d.dir}/queries")
            ],
            publicHeadersPath: "bindings/swift/TreeSitterSql${d.pascal}",
            cSettings: [.headerSearchPath("${d.dir}/src")]
        ),`).join('\n');

  const dialectTestTargets = DIALECTS.map((d) => `        .testTarget(
            name: "TreeSitterSql${d.pascal}Tests",
            dependencies: [
                "SwiftTreeSitter",
                "TreeSitterSql${d.pascal}",
            ],
            path: "bindings/swift/TreeSitterSql${d.pascal}Tests"
        ),`).join('\n');

  const content = `// swift-tools-version:5.3
import PackageDescription

let package = Package(
    name: "TreeSitterSql",
    products: [
        .library(name: "TreeSitterSql", targets: ["TreeSitterSql"]),
${dialectProducts}
    ],
    dependencies: [
        .package(name: "SwiftTreeSitter", url: "https://github.com/tree-sitter/swift-tree-sitter", from: "0.8.0"),
    ],
    targets: [
        .target(
            name: "TreeSitterSql",
            dependencies: [],
            path: ".",
            sources: [
                "src/parser.c",
                "src/scanner.c"
            ],
            resources: [
                .copy("queries")
            ],
            publicHeadersPath: "bindings/swift/TreeSitterSql",
            cSettings: [.headerSearchPath("src")]
        ),
${dialectTargets}
        .testTarget(
            name: "TreeSitterSqlTests",
            dependencies: [
                "SwiftTreeSitter",
                "TreeSitterSql",
            ],
            path: "bindings/swift/TreeSitterSqlTests"
        ),
${dialectTestTargets}
    ],
    cLanguageStandard: .c11
)
`;
  writeFileSync(`${ROOT}/Package.swift`, content);
}

// ── C/CMake: CMakeLists.txt + bindings/c/ ───────────────────────────────────
// One CMake project (not one per dialect), with a CMake option per dialect
// that's OFF by default - the same shape as Cargo.toml's [features]: a plain
// `cmake -B build` builds base only, `-DTREE_SITTER_SQL_POSTGRES=ON` adds
// postgres to that same configure/build, and `-DTREE_SITTER_SQL_FULL=ON`
// enables every dialect at once. Each enabled dialect still gets its own
// library target/artifact (`tree-sitter-sql-postgres`, ...), same as Cargo
// still produces one compiled object per feature under the hood - CMake has
// no equivalent of a single artifact exposing conditional symbols the way a
// Rust crate does with #[cfg(feature = ...)].
//
// Regenerates parser.c straight from each grammar.js via the tree-sitter
// CLI, same as before - it does not use the compressed .br blobs the other
// five bindings ship, since CMake consumers are expected to have the CLI.
{
  const headerGuard = (d) => `TREE_SITTER_SQL_${d.upper}_H_`;

  mkdirSync(`${ROOT}/bindings/c/tree_sitter`, { recursive: true });

  for (const d of DIALECTS) {
    writeFileSync(`${ROOT}/bindings/c/tree_sitter/tree-sitter-sql-${d.ident}.h`, `#ifndef ${headerGuard(d)}
#define ${headerGuard(d)}

typedef struct TSLanguage TSLanguage;

#ifdef __cplusplus
extern "C" {
#endif

const TSLanguage *${d.cSymbol}(void);

#ifdef __cplusplus
}
#endif

#endif // ${headerGuard(d)}
`);

    writeFileSync(`${ROOT}/bindings/c/tree-sitter-sql-${d.ident}.pc.in`, `prefix=@CMAKE_INSTALL_PREFIX@
libdir=\${prefix}/@CMAKE_INSTALL_LIBDIR@
includedir=\${prefix}/@CMAKE_INSTALL_INCLUDEDIR@

Name: tree-sitter-sql-${d.ident}
Description: Tree-sitter Grammar for SQL (${d.grammarName} dialect)
URL: @PROJECT_HOMEPAGE_URL@
Version: @PROJECT_VERSION@
Requires: @TS_REQUIRES@
Libs: -L\${libdir} -ltree-sitter-sql-${d.ident}
Cflags: -I\${includedir}
`);
  }

  const dialectBlocks = DIALECTS.map((d) => `
option(TREE_SITTER_SQL_${d.upper} "Enable the ${d.grammarName} dialect extension" OFF)
if(TREE_SITTER_SQL_${d.upper} OR TREE_SITTER_SQL_FULL)
  add_custom_command(OUTPUT "\${CMAKE_CURRENT_SOURCE_DIR}/${d.dir}/src/grammar.json"
                            "\${CMAKE_CURRENT_SOURCE_DIR}/${d.dir}/src/node-types.json"
                     DEPENDS "\${CMAKE_CURRENT_SOURCE_DIR}/${d.dir}/grammar.js"
                     COMMAND "\${TREE_SITTER_CLI}" generate grammar.js --no-parser
                     WORKING_DIRECTORY "\${CMAKE_CURRENT_SOURCE_DIR}/${d.dir}"
                     COMMENT "Generating ${d.dir}/grammar.json")
  add_custom_command(OUTPUT "\${CMAKE_CURRENT_SOURCE_DIR}/${d.dir}/src/parser.c"
                     BYPRODUCTS "\${CMAKE_CURRENT_SOURCE_DIR}/${d.dir}/src/tree_sitter/parser.h"
                                "\${CMAKE_CURRENT_SOURCE_DIR}/${d.dir}/src/tree_sitter/alloc.h"
                                "\${CMAKE_CURRENT_SOURCE_DIR}/${d.dir}/src/tree_sitter/array.h"
                     DEPENDS "\${CMAKE_CURRENT_SOURCE_DIR}/${d.dir}/src/grammar.json"
                     COMMAND "\${TREE_SITTER_CLI}" generate src/grammar.json
                              --abi=\${TREE_SITTER_ABI_VERSION}
                     WORKING_DIRECTORY "\${CMAKE_CURRENT_SOURCE_DIR}/${d.dir}"
                     COMMENT "Generating ${d.dir}/parser.c")

  add_library(tree-sitter-sql-${d.ident} ${d.dir}/src/parser.c)
  if(EXISTS ${d.dir}/src/scanner.c)
    target_sources(tree-sitter-sql-${d.ident} PRIVATE ${d.dir}/src/scanner.c)
  endif()
  target_include_directories(tree-sitter-sql-${d.ident}
                             PRIVATE ${d.dir}/src
                             INTERFACE $<BUILD_INTERFACE:\${CMAKE_CURRENT_SOURCE_DIR}/bindings/c>
                                       $<INSTALL_INTERFACE:\${CMAKE_INSTALL_INCLUDEDIR}>)
  target_compile_definitions(tree-sitter-sql-${d.ident} PRIVATE
                             $<$<BOOL:\${TREE_SITTER_REUSE_ALLOCATOR}>:TREE_SITTER_REUSE_ALLOCATOR>
                             $<$<CONFIG:Debug>:TREE_SITTER_DEBUG>)
  set_target_properties(tree-sitter-sql-${d.ident}
                        PROPERTIES
                        C_STANDARD 11
                        POSITION_INDEPENDENT_CODE ON
                        SOVERSION "\${TREE_SITTER_ABI_VERSION}.\${PROJECT_VERSION_MAJOR}"
                        DEFINE_SYMBOL "")
  configure_file(bindings/c/tree-sitter-sql-${d.ident}.pc.in
                 "\${CMAKE_CURRENT_BINARY_DIR}/tree-sitter-sql-${d.ident}.pc" @ONLY)
  install(FILES "\${CMAKE_CURRENT_BINARY_DIR}/tree-sitter-sql-${d.ident}.pc"
          DESTINATION "\${CMAKE_INSTALL_DATAROOTDIR}/pkgconfig")
  install(TARGETS tree-sitter-sql-${d.ident}
          LIBRARY DESTINATION "\${CMAKE_INSTALL_LIBDIR}")
endif()
`).join('');

  const cmakeContent = `cmake_minimum_required(VERSION 3.13)

project(tree-sitter-sql
        VERSION "${CMAKE_VERSION}"
        DESCRIPTION "Tree-sitter Grammar for SQL"
        HOMEPAGE_URL "${CMAKE_HOMEPAGE_URL}"
        LANGUAGES C)

option(BUILD_SHARED_LIBS "Build using shared libraries" ON)
option(TREE_SITTER_REUSE_ALLOCATOR "Reuse the library allocator" OFF)
option(TREE_SITTER_SQL_FULL "Enable every dialect extension" OFF)

set(TREE_SITTER_ABI_VERSION 14 CACHE STRING "Tree-sitter ABI version")
if(NOT \${TREE_SITTER_ABI_VERSION} MATCHES "^[0-9]+$")
    unset(TREE_SITTER_ABI_VERSION CACHE)
    message(FATAL_ERROR "TREE_SITTER_ABI_VERSION must be an integer")
endif()

find_program(TREE_SITTER_CLI tree-sitter DOC "Tree-sitter CLI")
include(GNUInstallDirs)

# ── base grammar (always built) ─────────────────────────────────────────────
add_custom_command(OUTPUT "\${CMAKE_CURRENT_SOURCE_DIR}/src/grammar.json"
                          "\${CMAKE_CURRENT_SOURCE_DIR}/src/node-types.json"
                   DEPENDS "\${CMAKE_CURRENT_SOURCE_DIR}/grammar.js"
                   COMMAND "\${TREE_SITTER_CLI}" generate grammar.js --no-parser
                   WORKING_DIRECTORY "\${CMAKE_CURRENT_SOURCE_DIR}"
                   COMMENT "Generating grammar.json")

add_custom_command(OUTPUT "\${CMAKE_CURRENT_SOURCE_DIR}/src/parser.c"
                   BYPRODUCTS "\${CMAKE_CURRENT_SOURCE_DIR}/src/tree_sitter/parser.h"
                              "\${CMAKE_CURRENT_SOURCE_DIR}/src/tree_sitter/alloc.h"
                              "\${CMAKE_CURRENT_SOURCE_DIR}/src/tree_sitter/array.h"
                   DEPENDS "\${CMAKE_CURRENT_SOURCE_DIR}/src/grammar.json"
                   COMMAND "\${TREE_SITTER_CLI}" generate src/grammar.json
                            --abi=\${TREE_SITTER_ABI_VERSION}
                   WORKING_DIRECTORY "\${CMAKE_CURRENT_SOURCE_DIR}"
                   COMMENT "Generating parser.c")

add_library(tree-sitter-sql src/parser.c)
if(EXISTS src/scanner.c)
  target_sources(tree-sitter-sql PRIVATE src/scanner.c)
endif()
target_include_directories(tree-sitter-sql
                           PRIVATE src
                           INTERFACE $<BUILD_INTERFACE:\${CMAKE_CURRENT_SOURCE_DIR}/bindings/c>
                                     $<INSTALL_INTERFACE:\${CMAKE_INSTALL_INCLUDEDIR}>)

target_compile_definitions(tree-sitter-sql PRIVATE
                           $<$<BOOL:\${TREE_SITTER_REUSE_ALLOCATOR}>:TREE_SITTER_REUSE_ALLOCATOR>
                           $<$<CONFIG:Debug>:TREE_SITTER_DEBUG>)

set_target_properties(tree-sitter-sql
                      PROPERTIES
                      C_STANDARD 11
                      POSITION_INDEPENDENT_CODE ON
                      SOVERSION "\${TREE_SITTER_ABI_VERSION}.\${PROJECT_VERSION_MAJOR}"
                      DEFINE_SYMBOL "")

configure_file(bindings/c/tree-sitter-sql.pc.in
               "\${CMAKE_CURRENT_BINARY_DIR}/tree-sitter-sql.pc" @ONLY)

install(DIRECTORY "\${CMAKE_CURRENT_SOURCE_DIR}/bindings/c/tree_sitter"
        DESTINATION "\${CMAKE_INSTALL_INCLUDEDIR}"
        FILES_MATCHING PATTERN "*.h")
install(FILES "\${CMAKE_CURRENT_BINARY_DIR}/tree-sitter-sql.pc"
        DESTINATION "\${CMAKE_INSTALL_DATAROOTDIR}/pkgconfig")
install(TARGETS tree-sitter-sql
        LIBRARY DESTINATION "\${CMAKE_INSTALL_LIBDIR}")

# ── dialect extensions: one CMake option each, off by default ──────────────
# Mirrors Cargo.toml's [features]: no dialect is enabled by default (a plain
# \`cmake -B build\` builds base only); enable one or more with
# \`-DTREE_SITTER_SQL_<DIALECT>=ON\`, or every dialect at once with
# \`-DTREE_SITTER_SQL_FULL=ON\`. Generated by scripts/generate-bindings.js -
# do not hand-edit this section; it's rewritten whenever that script runs.
${dialectBlocks}
add_custom_target(ts-test "\${TREE_SITTER_CLI}" test
                  WORKING_DIRECTORY "\${CMAKE_CURRENT_SOURCE_DIR}"
                  COMMENT "tree-sitter test")

# vim:ft=cmake:
`;
  writeFileSync(`${ROOT}/CMakeLists.txt`, cmakeContent);
}

console.log(`generate-bindings: wrote Rust/Node/Python/Go/Swift/CMake bindings for base + ${DIALECTS.length} dialects.`);
