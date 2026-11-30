---
title: Usage
---

# Usage

The package on each registry is the **ANSI base only**. The 22 dialects are not published as
packages: each is a native shared library per platform (`postgres-linux-x64.so`,
`postgres-macos-arm64.dylib`, `postgres-windows-x64.dll`, ...) attached to every
[GitHub release](https://github.com/RelativelyUnknown/Tree-sitter-sql-polyglot/releases) together
with a `SHA256SUMS` file. A loader in the Python, Node and Rust bindings finds the file for your
platform, downloads and caches it on first use, and returns the ordinary language object, so a
dialect works with the same `Parser` as the base. See [Dialect libraries](/dialects).

Upgrading from 0.1.x: a plain install used to include every dialect as a native parser. It no longer
does. Native `language_postgres()`, `{ postgres }` and `LANGUAGE_POSTGRES` are gone; use
`load_dialect("postgres")` (Python), `loadDialect("postgres")` (Node) or `load_dialect("postgres", None)`
(Rust, feature `load`) instead. Go, Swift and C/CMake still build dialects from this repository.

## Python

```bash
pip install tree-sitter-sql-polyglot
```

```python
from tree_sitter import Language, Parser
import tree_sitter_sql

parser = Parser(Language(tree_sitter_sql.language()))                         # ANSI base
parser = Parser(Language(tree_sitter_sql.load_dialect("postgres")))           # a dialect: downloaded once, then cached

tree = parser.parse(b"SELECT * FROM users WHERE id = 1")
```

## Node.js

```bash
npm install @relativelyunknown/tree-sitter-sql-polyglot
```

```js
import Parser from "tree-sitter";
import SQL from "@relativelyunknown/tree-sitter-sql-polyglot";

import { loadDialect } from "@relativelyunknown/tree-sitter-sql-polyglot";

const parser = new Parser();
parser.setLanguage(SQL);                               // ANSI base
parser.setLanguage(await loadDialect("postgres"));     // a dialect: downloaded once, then cached

const tree = parser.parse("SELECT * FROM users WHERE id = 1");
```

## Rust

The crate compiles the ANSI base only. The optional `load` feature adds `load_dialect`.

```toml
[dependencies]
tree-sitter-sql-polyglot = { version = "0.2" }
tree-sitter = "0.25"
```

```rust
use tree_sitter_sql_polyglot::LANGUAGE;

let mut parser = tree_sitter::Parser::new();
parser.set_language(&LANGUAGE.into())?;            // ANSI base
// a dialect, with the `load` feature: downloaded once, then cached
let postgres = tree_sitter_sql_polyglot::load_dialect("postgres", None)?;
parser.set_language(&postgres.into())?;

let tree = parser.parse("SELECT * FROM users WHERE id = 1", None).unwrap();
```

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
