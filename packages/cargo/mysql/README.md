# tree-sitter-sql-polyglot-mysql

The mysql_sql dialect of [tree-sitter-sql-polyglot](https://github.com/relativelyunknown/tree-sitter-sql-polyglot),
as its own crate. Most people enable it through the base crate:

```toml
tree-sitter-sql-polyglot = { version = "0.2.0", features = ["mysql"] }
```

```rust
use tree_sitter_sql_polyglot::LANGUAGE_MYSQL;
```

Or depend on this crate directly and use `tree_sitter_sql_polyglot_mysql::LANGUAGE`. It is
self-contained and does not need the base crate.
