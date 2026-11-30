# tree-sitter-sql-polyglot-snowflake

The snowflake_sql dialect of [tree-sitter-sql-polyglot](https://github.com/relativelyunknown/tree-sitter-sql-polyglot),
as its own crate. Most people enable it through the base crate:

```toml
tree-sitter-sql-polyglot = { version = "0.2.0", features = ["snowflake"] }
```

```rust
use tree_sitter_sql_polyglot::LANGUAGE_SNOWFLAKE;
```

Or depend on this crate directly and use `tree_sitter_sql_polyglot_snowflake::LANGUAGE`. It is
self-contained and does not need the base crate.
