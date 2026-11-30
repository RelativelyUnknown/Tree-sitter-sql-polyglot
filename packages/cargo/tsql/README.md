# tree-sitter-sql-polyglot-tsql

The tsql dialect of [tree-sitter-sql-polyglot](https://github.com/relativelyunknown/tree-sitter-sql-polyglot),
as its own crate. Most people enable it through the base crate:

```toml
tree-sitter-sql-polyglot = { version = "0.2.0", features = ["tsql"] }
```

```rust
use tree_sitter_sql_polyglot::LANGUAGE_TSQL;
```

Or depend on this crate directly and use `tree_sitter_sql_polyglot_tsql::LANGUAGE`. It is
self-contained and does not need the base crate.
