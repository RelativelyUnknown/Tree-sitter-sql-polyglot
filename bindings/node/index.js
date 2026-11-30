import { existsSync, readFileSync } from "node:fs";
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
    join(root, "build", "Release", `${targetName}.node`),
    join(root, "build", "Debug", `${targetName}.node`),
    join(root, "prebuilds", `${process.platform}-${process.arch}`, `${targetName}.node`),
  ];
  for (const file of candidates) {
    if (existsSync(file)) return require(file);
  }
  throw new Error(`No native build found for "${targetName}". Looked in:\n  ${candidates.join("\n  ")}`);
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

const binding = isBun
  // Support `bun build --compile` by being statically analyzable enough to find the .node file at build-time
  ? await import(`${root}/prebuilds/${process.platform}-${process.arch}/tree_sitter_sql_binding.node`)
  : loadTarget("tree_sitter_sql_binding");

try {
  const nodeTypes = await import(`${root}/src/node-types.json`, { with: { type: "json" } });
  binding.nodeTypeInfo = nodeTypes.default;
} catch { }

const queries = [
  ["HIGHLIGHTS_QUERY", `${root}/queries/highlights.scm`],
  ["INJECTIONS_QUERY", `${root}/queries/injections.scm`],
  ["LOCALS_QUERY", `${root}/queries/locals.scm`],
  ["TAGS_QUERY", `${root}/queries/tags.scm`],
];

for (const [prop, path] of queries) {
  lazyQuery(binding, prop, path);
}

// Dialects are native shared libraries (docs/dialects.md); this opens one with the base addon.
import { load } from "./dialects.js";

export const loadDialect = (target, symbol) => load(binding, target, symbol);

export default binding;
