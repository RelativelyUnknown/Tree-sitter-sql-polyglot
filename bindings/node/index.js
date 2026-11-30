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

// A dialect lives in its own package, tree-sitter-sql-polyglot-<dialect>.
function requireDialect(dialect) {
  const pkg = `@relativelyunknown/tree-sitter-sql-polyglot-${dialect}`;
  try {
    return require(pkg);
  } catch (e) {
    if (e?.code === "MODULE_NOT_FOUND" && String(e.message).includes(pkg)) {
      throw new Error(`the ${dialect} dialect is not installed; install it with: npm install ${pkg}`, { cause: e });
    }
    throw e;
  }
}

// Pass the dialect object itself to parser.setLanguage(), like the default
// export: node-tree-sitter caches per-language node classes on that object
// (built from nodeTypeInfo), which it can't do on the bare `language` value.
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

export const spark = lazyDialect("spark_sql", "spark");
export const postgres = lazyDialect("postgres_sql", "postgres");
export const mysql = lazyDialect("mysql_sql", "mysql");
export const databricks = lazyDialect("databricks_sql", "databricks");
export const snowflake = lazyDialect("snowflake_sql", "snowflake");
export const bigquery = lazyDialect("bigquery_sql", "bigquery");
export const mariadb = lazyDialect("mariadb_sql", "mariadb");
export const sqlite = lazyDialect("sqlite_sql", "sqlite");
export const hive = lazyDialect("hive_sql", "hive");
export const oracle = lazyDialect("oracle_sql", "oracle");
export const db2 = lazyDialect("db2_sql", "db2");
export const tsql = lazyDialect("tsql", "tsql");
export const duckdb = lazyDialect("duckdb_sql", "duckdb");
export const trino = lazyDialect("trino_sql", "trino");
export const athena = lazyDialect("athena_sql", "athena");
export const redshift = lazyDialect("redshift_sql", "redshift");
export const clickhouse = lazyDialect("clickhouse_sql", "clickhouse");
export const flink = lazyDialect("flink_sql", "flink");
export const cockroachdb = lazyDialect("cockroachdb_sql", "cockroachdb");
export const spanner = lazyDialect("spanner_sql", "spanner");
export const teradata = lazyDialect("teradata_sql", "teradata");
export const hana = lazyDialect("hana_sql", "hana");

export default binding;
