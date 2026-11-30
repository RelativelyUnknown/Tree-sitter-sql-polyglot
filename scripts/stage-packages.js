#!/usr/bin/env node
/**
 * Builds one self-contained package directory per dialect under packages/<ecosystem>/<dialect>/.
 * The root package is ANSI only; each dialect is its own registry package (see docs/packaging.md).
 *
 *   node scripts/stage-packages.js [python|npm|cargo] [dialect...]
 *
 * The dialect list comes from the root tree-sitter.json (every grammar whose path is not "."), so
 * there is no extra list to keep in sync. Staged files are build outputs and gitignored. A staged
 * dialect package needs nothing from the rest of the repository:
 *   - its parser blobs and the dialect's bundled highlights query (run `node scripts/inflate-parsers.js`
 *     first; it also builds the bundled queries),
 *   - a copy of the base scanner (every dialect's own scanner.c is a shim that #includes it),
 *   - the tree-sitter ABI headers.
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const registered = JSON.parse(readFileSync(join(ROOT, 'tree-sitter.json'), 'utf8'));
const VERSION = registered.metadata.version;

export const DIALECTS = registered.grammars
  .filter((g) => g.path !== '.')
  .map((g) => ({
    dir: g.path,
    ident: g.path,
    grammarName: g.name,
    cSymbol: `tree_sitter_${g.name}`,
  }));

const SCANNER_INCLUDE = '#include "../../src/scanner.c"';

// Shared with scripts/generate-bindings.js, which writes the base package's copies.
export const LANGUAGE_TYPE_TAG_DECL = `// "tree-sitter", "language" hashed with BLAKE2
const napi_type_tag LANGUAGE_TYPE_TAG = {
    0x8AF2E5212AD58ABF, 0xD5006CAD83ABBA16
};`;

export const GYP_CFLAGS_CONDITIONS = `            "conditions": [
                ["OS!='win'", {
                    "cflags_c": [
                        "-std=c11",
                    ],
                }, {  # OS == "win"
                    "cflags_c": [
                      "/std:c11",
                      "/utf-8",
                    ],
                }],
            ],`;

function put(file, content) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function copy(from, to) {
  if (!existsSync(from)) {
    throw new Error(`missing ${from} (run \`node scripts/inflate-parsers.js\` first)`);
  }
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
}

/** Files every staged package carries, whatever the ecosystem. */
function copySources(d, out) {
  for (const f of ['parser.c.br', 'node-types.json.br']) {
    copy(join(ROOT, d.dir, 'src', f), join(out, 'src', f));
  }
  copy(join(ROOT, 'src', 'scanner.c'), join(out, 'src', 'base_scanner.c'));
  const shim = readFileSync(join(ROOT, d.dir, 'src', 'scanner.c'), 'utf8');
  if (!shim.includes(SCANNER_INCLUDE)) {
    throw new Error(`${d.dir}/src/scanner.c no longer includes the base scanner as expected`);
  }
  put(join(out, 'src', 'scanner.c'), shim.replace(SCANNER_INCLUDE, '#include "base_scanner.c"'));
  for (const h of readdirSync(join(ROOT, 'src', 'tree_sitter'))) {
    copy(join(ROOT, 'src', 'tree_sitter', h), join(out, 'src', 'tree_sitter', h));
  }
}

// ── Python ──────────────────────────────────────────────────────────────────

function pythonBindingC(d) {
  return `#include <Python.h>

typedef struct TSLanguage TSLanguage;

TSLanguage *${d.cSymbol}(void);

static PyObject* _binding_language(PyObject *Py_UNUSED(self), PyObject *Py_UNUSED(args)) {
    return PyCapsule_New(${d.cSymbol}(), "tree_sitter.Language", NULL);
}

static struct PyModuleDef_Slot slots[] = {
#ifdef Py_GIL_DISABLED
    {Py_mod_gil, Py_MOD_GIL_NOT_USED},
#endif
    {0, NULL}
};

static PyMethodDef methods[] = {
    {"language", _binding_language, METH_NOARGS,
     "Get the tree-sitter language for the ${d.grammarName} dialect."},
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
}

function pythonInit(d) {
  return `"""Tree-sitter grammar for the ${d.grammarName} dialect of SQL"""

from importlib.resources import files as _files

from ._binding import language

__all__ = ["language", "HIGHLIGHTS_QUERY"]


def __getattr__(name):
    if name == "HIGHLIGHTS_QUERY":
        globals()[name] = (_files(__package__) / "highlights.scm").read_text()
        return globals()[name]
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
`;
}

function pythonStub(d) {
  return `from typing import Final
from typing_extensions import CapsuleType

HIGHLIGHTS_QUERY: Final[str]
"""The syntax highlighting query for the ${d.grammarName} dialect."""

def language() -> CapsuleType:
    """The tree-sitter language function for the ${d.grammarName} dialect."""
`;
}

function pythonPyproject(d) {
  return `[build-system]
requires = ["setuptools>=42", "wheel", "brotli"]
build-backend = "setuptools.build_meta"

[project]
name = "tree-sitter-sql-polyglot-${d.ident}"
description = "The ${d.grammarName} dialect of tree-sitter-sql-polyglot"
version = "${VERSION}"
keywords = ["incremental", "parsing", "tree-sitter", "sql", "${d.ident}"]
classifiers = [
  "Intended Audience :: Developers",
  "License :: OSI Approved :: MIT License",
  "Topic :: Software Development :: Compilers",
  "Topic :: Text Processing :: Linguistic",
  "Typing :: Typed",
]
authors = [{ name = "relativelyunknown" }]
requires-python = ">=3.10"
license.text = "MIT"
readme = "README.md"

[project.urls]
Homepage = "https://github.com/relativelyunknown/tree-sitter-sql-polyglot"

[project.optional-dependencies]
core = ["tree-sitter~=0.25"]

[tool.cibuildwheel]
build = "cp310-*"
build-frontend = "build"
`;
}

function pythonReadme(d) {
  return `# tree-sitter-sql-polyglot-${d.ident}

The ${d.grammarName} dialect of [tree-sitter-sql-polyglot](https://github.com/relativelyunknown/tree-sitter-sql-polyglot),
as its own package. Most people install it through the base package's extra:

\`\`\`bash
pip install "tree-sitter-sql-polyglot[${d.ident}]"
\`\`\`

\`\`\`python
from tree_sitter import Language, Parser
import tree_sitter_sql_${d.ident}

parser = Parser(Language(tree_sitter_sql_${d.ident}.language()))
\`\`\`

This package is self-contained: it does not need the base package installed.
`;
}

function pythonSetup(d) {
  return `from os import makedirs, path, stat
from sysconfig import get_config_var

from setuptools import Extension, setup
from setuptools.command.build_ext import build_ext
from setuptools.command.egg_info import egg_info
from wheel.bdist_wheel import bdist_wheel

PACKAGE = "tree_sitter_sql_${d.ident}"


def _inflate(src_dir):
    """Decompresses src/parser.c.br into src/parser.c. An sdist ships the
    already-inflated parser.c and no blob, so there is nothing to do there."""
    plain_path = path.join(src_dir, "parser.c")
    blob_path = f"{plain_path}.br"
    if not path.exists(blob_path):
        if path.exists(plain_path):
            return
        raise FileNotFoundError(f"missing {blob_path}")
    if path.exists(plain_path) and stat(plain_path).st_mtime >= stat(blob_path).st_mtime:
        return
    import brotli

    makedirs(src_dir, exist_ok=True)
    with open(blob_path, "rb") as f:
        data = brotli.decompress(f.read())
    with open(plain_path, "wb") as f:
        f.write(data)


_inflate("src")


class BuildExt(build_ext):
    def build_extension(self, ext):
        if self.compiler.compiler_type != "msvc":
            ext.extra_compile_args = ["-std=c11", "-fvisibility=hidden"]
        else:
            ext.extra_compile_args = ["/std:c11", "/utf-8", "/GL-"]
            ext.extra_link_args = ["/LTCG:OFF"]
        ext.sources.append(path.join("src", "scanner.c"))
        if ext.py_limited_api:
            ext.define_macros.append(("Py_LIMITED_API", "0x030A0000"))
        super().build_extension(ext)


class BdistWheel(bdist_wheel):
    def get_tag(self):
        python, abi, platform = super().get_tag()
        if python.startswith("cp"):
            python, abi = "cp310", "abi3"
        return python, abi, platform


class EggInfo(egg_info):
    def find_sources(self):
        super().find_sources()
        self.filelist.include("src/tree_sitter/*.h")
        # scanner.c is appended to the extension by BuildExt, so the sdist
        # does not get it (or the base scanner it includes) from the sources.
        self.filelist.include("src/scanner.c")
        self.filelist.include("src/base_scanner.c")
        self.filelist.include(f"{PACKAGE}/highlights.scm")


setup(
    packages=[PACKAGE],
    package_data={PACKAGE: ["*.pyi", "py.typed", "highlights.scm"]},
    ext_package=PACKAGE,
    ext_modules=[
        Extension(
            name="_binding",
            sources=[f"{PACKAGE}/binding.c", "src/parser.c"],
            define_macros=[("PY_SSIZE_T_CLEAN", None), ("TREE_SITTER_HIDE_SYMBOLS", None)],
            include_dirs=["src"],
            py_limited_api=not get_config_var("Py_GIL_DISABLED"),
        )
    ],
    cmdclass={"build_ext": BuildExt, "bdist_wheel": BdistWheel, "egg_info": EggInfo},
    zip_safe=False,
)
`;
}

function stagePython(d) {
  const out = join(ROOT, 'packages', 'python', d.ident);
  rmSync(out, { recursive: true, force: true });
  const pkg = join(out, `tree_sitter_sql_${d.ident}`);
  copySources(d, out);
  put(join(out, 'pyproject.toml'), pythonPyproject(d));
  put(join(out, 'setup.py'), pythonSetup(d));
  put(join(out, 'README.md'), pythonReadme(d));
  copy(join(ROOT, 'LICENSE'), join(out, 'LICENSE'));
  put(join(pkg, 'binding.c'), pythonBindingC(d));
  put(join(pkg, '__init__.py'), pythonInit(d));
  put(join(pkg, '__init__.pyi'), pythonStub(d));
  put(join(pkg, 'py.typed'), '');
  copy(join(ROOT, d.dir, 'queries', 'highlights.bundled.scm'), join(pkg, 'highlights.scm'));
}

// ── npm ─────────────────────────────────────────────────────────────────────

const NPM_SCOPE = '@relativelyunknown';

function npmPackageJson(d) {
  const pkg = {
    name: `${NPM_SCOPE}/tree-sitter-sql-polyglot-${d.ident}`,
    version: VERSION,
    description: `The ${d.grammarName} dialect of tree-sitter-sql-polyglot`,
    main: 'index.js',
    types: 'index.d.ts',
    scripts: {
      install: 'node inflate.js && node-gyp-build',
      prebuildify: 'prebuildify --napi --strip',
    },
    author: 'relativelyunknown',
    license: 'MIT',
    dependencies: { 'node-addon-api': '^7.1.0', 'node-gyp-build': '^4.8.0' },
    devDependencies: { 'node-gyp': '^12.0.0', prebuildify: '^6.0.0' },
    peerDependencies: { 'tree-sitter': '^0.25.1' },
    peerDependenciesMeta: { 'tree-sitter': { optional: true } },
    gypfile: true,
    repository: {
      type: 'git',
      url: 'git+https://github.com/RelativelyUnknown/Tree-sitter-sql-polyglot.git',
    },
    keywords: ['parser', 'sql', 'tree-sitter', d.ident],
    // Only the compressed blobs ship; inflate.js writes parser.c and node-types.json on install.
    files: [
      'binding.cc', 'binding.gyp', 'index.js', 'index.d.ts', 'inflate.js', 'prebuilds/**',
      'queries/highlights.bundled.scm',
      'src/*.br', 'src/scanner.c', 'src/base_scanner.c', 'src/tree_sitter/*',
    ],
  };
  return `${JSON.stringify(pkg, null, 2)}\n`;
}

function npmBindingCc(d) {
  return `#include <napi.h>

typedef struct TSLanguage TSLanguage;

extern "C" TSLanguage *${d.cSymbol}();

${LANGUAGE_TYPE_TAG_DECL}

Napi::Object Init(Napi::Env env, Napi::Object exports) {
    exports["name"] = Napi::String::New(env, "${d.grammarName}");
    auto language = Napi::External<TSLanguage>::New(env, ${d.cSymbol}());
    language.TypeTag(&LANGUAGE_TYPE_TAG);
    exports["language"] = language;
    return exports;
}

NODE_API_MODULE(tree_sitter_sql_${d.ident}_binding, Init)
`;
}

function npmBindingGyp(d) {
  return `{
    "targets": [
        {
            "target_name": "tree_sitter_sql_${d.ident}_binding",
            "dependencies": [
                "<!(node -p \\"require('node-addon-api').targets\\"):node_addon_api_except",
            ],
            "include_dirs": ["src"],
            "sources": [
                "binding.cc",
                "src/parser.c",
                "src/scanner.c",
            ],
${GYP_CFLAGS_CONDITIONS}
        }
    ]
}
`;
}

function npmIndexJs(d) {
  return `// ${d.grammarName}: the ${d.ident} dialect of tree-sitter-sql-polyglot.
// Pass this object itself to parser.setLanguage(): node-tree-sitter caches per-language node
// classes on it (built from nodeTypeInfo), which it can't do on the bare \`language\` value.
const { existsSync, readFileSync } = require("node:fs");
const { join } = require("node:path");

const TARGET = "tree_sitter_sql_${d.ident}_binding";

// node-gyp-build's search order: a local build first, then a prebuild.
function loadTarget() {
  const candidates = [
    join(__dirname, "build", "Release", \`\${TARGET}.node\`),
    join(__dirname, "build", "Debug", \`\${TARGET}.node\`),
    join(__dirname, "prebuilds", \`\${process.platform}-\${process.arch}\`, \`\${TARGET}.node\`),
  ];
  for (const file of candidates) {
    if (existsSync(file)) return require(file);
  }
  throw new Error(\`No native build found for "\${TARGET}". Looked in:\\n  \${candidates.join("\\n  ")}\`);
}

function lazy(prop, read) {
  Object.defineProperty(dialect, prop, {
    configurable: true,
    enumerable: true,
    get() {
      let value;
      try {
        value = read();
      } catch (e) {
        if (prop === "language") throw e;
      }
      Object.defineProperty(dialect, prop, { value, enumerable: true, configurable: true });
      return value;
    },
  });
}

const dialect = { name: "${d.grammarName}" };
lazy("language", () => loadTarget().language);
lazy("nodeTypeInfo", () => JSON.parse(readFileSync(join(__dirname, "src", "node-types.json"), "utf8")));
lazy("HIGHLIGHTS_QUERY", () => readFileSync(join(__dirname, "queries", "highlights.bundled.scm"), "utf8"));

module.exports = dialect;
`;
}

function npmIndexDts(d) {
  return `type BaseNode = {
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
 * The ${d.grammarName} dialect, loaded lazily on first access to \`language\`.
 * Pass the object itself to \`parser.setLanguage(dialect)\`.
 */
declare const dialect: {
  /** The grammar name, \`"${d.grammarName}"\`. */
  name: string;

  /**
   * The inner language object.
   * @private
   */
  language: unknown;

  /** The content of this dialect's \`node-types.json\` file. */
  nodeTypeInfo: NodeInfo[];

  /** The syntax highlighting query for this dialect. */
  HIGHLIGHTS_QUERY?: string;
};

export = dialect;
`;
}

const NPM_INFLATE = `// Writes src/parser.c and src/node-types.json from the shipped Brotli blobs.
const { brotliDecompressSync } = require("node:zlib");
const { existsSync, readFileSync, statSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

for (const file of ["parser.c", "node-types.json"]) {
  const out = join(__dirname, "src", file);
  const blob = \`\${out}.br\`;
  if (!existsSync(blob)) {
    console.error(\`missing \${blob}\`);
    process.exit(1);
  }
  if (existsSync(out) && statSync(out).mtimeMs >= statSync(blob).mtimeMs) continue;
  writeFileSync(out, brotliDecompressSync(readFileSync(blob)));
}
`;

function npmReadme(d) {
  return `# ${NPM_SCOPE}/tree-sitter-sql-polyglot-${d.ident}

The ${d.grammarName} dialect of [tree-sitter-sql-polyglot](https://github.com/relativelyunknown/tree-sitter-sql-polyglot),
as its own package.

\`\`\`bash
npm install ${NPM_SCOPE}/tree-sitter-sql-polyglot-${d.ident} tree-sitter
\`\`\`

\`\`\`js
import Parser from "tree-sitter";
import ${d.ident} from "${NPM_SCOPE}/tree-sitter-sql-polyglot-${d.ident}";

const parser = new Parser();
parser.setLanguage(${d.ident});
\`\`\`

The base package re-exports it lazily (\`import { ${d.ident} } from "${NPM_SCOPE}/tree-sitter-sql-polyglot"\`)
once this package is installed. This package is self-contained: it does not need the base package.
`;
}

function stageNpm(d) {
  const out = join(ROOT, 'packages', 'npm', d.ident);
  rmSync(out, { recursive: true, force: true });
  copySources(d, out);
  put(join(out, 'package.json'), npmPackageJson(d));
  put(join(out, 'binding.cc'), npmBindingCc(d));
  put(join(out, 'binding.gyp'), npmBindingGyp(d));
  put(join(out, 'index.js'), npmIndexJs(d));
  put(join(out, 'index.d.ts'), npmIndexDts(d));
  put(join(out, 'inflate.js'), NPM_INFLATE);
  put(join(out, 'README.md'), npmReadme(d));
  copy(join(ROOT, 'LICENSE'), join(out, 'LICENSE'));
  copy(join(ROOT, d.dir, 'queries', 'highlights.bundled.scm'), join(out, 'queries', 'highlights.bundled.scm'));
}

// ── Cargo ───────────────────────────────────────────────────────────────────
// packages/cargo/<dialect>/{Cargo.toml,build.rs,README.md,src/lib.rs} are committed (written by
// scripts/generate-bindings.js, because Cargo needs every optional path dependency to exist when it
// resolves the lockfile). Staging only adds the copied, gitignored build inputs.

function stageCargo(d) {
  const out = join(ROOT, 'packages', 'cargo', d.ident);
  if (!existsSync(join(out, 'Cargo.toml'))) {
    throw new Error(`${out}/Cargo.toml is missing (run \`node scripts/generate-bindings.js\`)`);
  }
  copySources(d, out);
  copy(join(ROOT, 'LICENSE'), join(out, 'LICENSE'));
  copy(join(ROOT, d.dir, 'queries', 'highlights.bundled.scm'), join(out, 'queries', 'highlights.bundled.scm'));
}

// ── CLI ─────────────────────────────────────────────────────────────────────

const STAGERS = { python: stagePython, npm: stageNpm, cargo: stageCargo };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const ecosystems = args.filter((a) => a in STAGERS);
  const names = args.filter((a) => !(a in STAGERS));
  const unknown = names.filter((n) => !DIALECTS.some((d) => d.ident === n));
  if (unknown.length) {
    console.error(`unknown dialect(s): ${unknown.join(', ')}`);
    process.exit(2);
  }
  const chosen = names.length ? DIALECTS.filter((d) => names.includes(d.ident)) : DIALECTS;
  for (const eco of ecosystems.length ? ecosystems : Object.keys(STAGERS)) {
    for (const d of chosen) {
      STAGERS[eco](d);
    }
    console.log(`staged ${chosen.length} ${eco} package(s) under packages/${eco}/`);
  }
}
