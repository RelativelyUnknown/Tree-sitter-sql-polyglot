---
title: Usage
---

# Usage

The base package is **ANSI only**. Each of the 22 dialects is its own package, so you install and
compile only the ones you use. Each dialect package is self-contained: it does not need the base.

| | Base only | Base + some dialects | Everything |
|---|---|---|---|
| Python | `pip install tree-sitter-sql-polyglot` | `pip install "tree-sitter-sql-polyglot[postgres,teradata]"` | `pip install "tree-sitter-sql-polyglot[all]"` |
| Node | `npm i @relativelyunknown/tree-sitter-sql-polyglot` | `npm i @relativelyunknown/tree-sitter-sql-polyglot @relativelyunknown/tree-sitter-sql-polyglot-postgres` | one `npm i` per dialect |
| Rust | `tree-sitter-sql-polyglot = "0.2"` | `features = ["postgres", "teradata"]` | `features = ["full"]` |
| Go, Swift, C/CMake | unchanged, see below | | |

Upgrading from 0.1.x: a plain install used to include every dialect. It no longer does. Add `[all]`
(Python), the dialect packages (Node) or the `full` feature (Rust) to get the old behaviour; the
code that reads a dialect does not change. A dialect that is not installed fails with an error that
names the package to install.

A dialect has the same name everywhere: `postgres` is the Cargo feature, the npm export, the Python
`language_postgres()` suffix and the Go subpackage. Swift and CMake capitalize it
(`TreeSitterSqlPostgres`, `TREE_SITTER_SQL_POSTGRES`). The full list is
[at the bottom](#dialect-names).

## Python

```bash
pip install "tree-sitter-sql-polyglot[postgres]"
```

```python
from tree_sitter import Language, Parser
import tree_sitter_sql

parser = Parser(Language(tree_sitter_sql.language()))           # ANSI base
parser = Parser(Language(tree_sitter_sql.language_postgres()))  # a dialect

tree = parser.parse(b"SELECT * FROM users WHERE id = 1")
```

`import tree_sitter_sql` loads only the base grammar. A dialect's `language_*()` function imports its
own package (`tree_sitter_sql_postgres`) the first time you call it, and you can also use that
package directly: `tree_sitter_sql_postgres.language()`. Without the extra, the call raises an
`ImportError` that says `pip install "tree-sitter-sql-polyglot[postgres]"`.

## Node.js

```bash
npm install @relativelyunknown/tree-sitter-sql-polyglot @relativelyunknown/tree-sitter-sql-polyglot-postgres
```

```js
import Parser from "tree-sitter";
import SQL, { postgres } from "@relativelyunknown/tree-sitter-sql-polyglot";

const parser = new Parser();
parser.setLanguage(SQL);       // ANSI base
parser.setLanguage(postgres);  // a dialect

const tree = parser.parse("SELECT * FROM users WHERE id = 1");
```

Pass the dialect object itself to `setLanguage`, not `postgres.language`. node-tree-sitter keeps
per-language data on the object you give it, and the bare `language` value can't hold it, so
reading the tree crashes.

Each dialect is its own package with its own native addon, loaded the first time you read
`postgres.language`. Reading a dialect whose package is not installed throws an error that names the
`npm install` command. npm has no extras, so you install the dialect packages yourself.

## Rust

Base is always compiled. Each dialect is its own crate (`tree-sitter-sql-polyglot-postgres`) that
the feature of the same name pulls in; all are off by default and `full` turns on all 22.

```toml
[dependencies]
tree-sitter-sql-polyglot = { version = "0.2", features = ["postgres"] }
tree-sitter = "0.25"
```

```rust
use tree_sitter_sql_polyglot::{LANGUAGE, LANGUAGE_POSTGRES};

let mut parser = tree_sitter::Parser::new();
parser.set_language(&LANGUAGE.into())?;            // ANSI base
parser.set_language(&LANGUAGE_POSTGRES.into())?;   // needs the "postgres" feature

let tree = parser.parse("SELECT * FROM users WHERE id = 1", None).unwrap();
```

Each dialect also has `NODE_TYPES_<DIALECT>` and `HIGHLIGHTS_QUERY_<DIALECT>` behind the same
feature.

Building from a git checkout instead of crates.io needs Node: run `node scripts/inflate-parsers.js`
and `node scripts/stage-packages.js cargo` first, which write the dialect highlight queries and copy
each dialect crate's blobs into place.

## Go

Every dialect is its own subpackage, and only the ones you import get compiled.

```bash
go get github.com/relativelyunknown/tree-sitter-sql-polyglot/bindings/go/postgres
```

```go
import (
    tree_sitter "github.com/tree-sitter/go-tree-sitter"
    tree_sitter_sql "github.com/relativelyunknown/tree-sitter-sql-polyglot/bindings/go"
    postgres "github.com/relativelyunknown/tree-sitter-sql-polyglot/bindings/go/postgres"
)

base := tree_sitter.NewLanguage(tree_sitter_sql.Language())
pg := tree_sitter.NewLanguage(postgres.Language())
```

## Swift

Every dialect is its own SwiftPM product. Name only the ones you need.

```swift
// Package.swift
.package(url: "https://github.com/RelativelyUnknown/Tree-sitter-sql-polyglot", from: "0.1.0"),
// ...
.product(name: "TreeSitterSql", package: "tree-sitter-sql-polyglot"),
.product(name: "TreeSitterSqlPostgres", package: "tree-sitter-sql-polyglot"),
```

```swift
import SwiftTreeSitter
import TreeSitterSql
import TreeSitterSqlPostgres

let base = Language(language: tree_sitter_sql())
let postgres = Language(language: tree_sitter_postgres_sql())
```

## C / CMake

`cmake -B build` builds only the base. Turn dialects on with `-DTREE_SITTER_SQL_<DIALECT>=ON`, or
all of them with `-DTREE_SITTER_SQL_FULL=ON`. Each dialect becomes its own library. CMake builds
regenerate `parser.c` from the grammar, so the `tree-sitter` CLI has to be on your `PATH`.

```bash
cmake -B build -DTREE_SITTER_SQL_POSTGRES=ON && cmake --build build
```

```c
#include <tree_sitter/tree-sitter-sql.h>
#include <tree_sitter/tree-sitter-sql-postgres.h>

const TSLanguage *base = tree_sitter_sql();
const TSLanguage *postgres = tree_sitter_postgres_sql();
```

## Syntax highlighting

Use the highlights query that matches the grammar you parse with. The base query won't compile
against a dialect, because every dialect drops at least one ANSI keyword it refers to.

| | Base | Dialect |
|---|---|---|
| Python | `tree_sitter_sql.HIGHLIGHTS_QUERY` | `tree_sitter_sql.HIGHLIGHTS_QUERY_POSTGRES` |
| Node | `SQL.HIGHLIGHTS_QUERY` | `postgres.HIGHLIGHTS_QUERY` |
| Rust | `HIGHLIGHTS_QUERY` | `HIGHLIGHTS_QUERY_POSTGRES` |

```python
from tree_sitter import Language, Parser, Query, QueryCursor
import tree_sitter_sql

language = Language(tree_sitter_sql.language_postgres())
query = Query(language, tree_sitter_sql.HIGHLIGHTS_QUERY_POSTGRES)
tree = Parser(language).parse(b"VACUUM ANALYZE users")
captures = QueryCursor(query).captures(tree.root_node)  # {"keyword": [...], "type": [...]}
```

A dialect's query combines the base highlights, its parents' and its own. It's generated at build
time by `scripts/bundle-highlights.js`. In an editor that understands `; inherits:` (Neovim, Helix),
use the hand-written `<dialect>/queries/highlights.scm` files instead.

## Dialect names

`athena`, `bigquery`, `clickhouse`, `cockroachdb`, `databricks`, `db2`, `duckdb`, `flink`, `hana`,
`hive`, `mariadb`, `mysql`, `oracle`, `postgres`, `redshift`, `snowflake`, `spanner`, `spark`,
`sqlite`, `teradata`, `trino`, `tsql`.

For `cockroachdb` that means `features = ["cockroachdb"]`, `import { cockroachdb }`,
`language_cockroachdb()`, `bindings/go/cockroachdb`, `TreeSitterSqlCockroachdb` and
`TREE_SITTER_SQL_COCKROACHDB`.
