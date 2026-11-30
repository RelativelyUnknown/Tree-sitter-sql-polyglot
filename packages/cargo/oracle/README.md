# tree-sitter-sql-polyglot-oracle

The oracle_sql dialect of [tree-sitter-sql-polyglot](https://github.com/relativelyunknown/tree-sitter-sql-polyglot),
as its own crate. Most people enable it through the base crate:

```toml
tree-sitter-sql-polyglot = { version = "0.2.0", features = ["oracle"] }
```

```rust
use tree_sitter_sql_polyglot::LANGUAGE_ORACLE;
```

Or depend on this crate directly and use `tree_sitter_sql_polyglot_oracle::LANGUAGE`. It is
self-contained and does not need the base crate.
