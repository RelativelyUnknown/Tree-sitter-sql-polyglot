# tree-sitter-sql-polyglot-db2

The db2_sql dialect of [tree-sitter-sql-polyglot](https://github.com/relativelyunknown/tree-sitter-sql-polyglot),
as its own crate. Most people enable it through the base crate:

```toml
tree-sitter-sql-polyglot = { version = "0.2.0", features = ["db2"] }
```

```rust
use tree_sitter_sql_polyglot::LANGUAGE_DB2;
```

Or depend on this crate directly and use `tree_sitter_sql_polyglot_db2::LANGUAGE`. It is
self-contained and does not need the base crate.
