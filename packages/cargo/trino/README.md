# tree-sitter-sql-polyglot-trino

The trino_sql dialect of [tree-sitter-sql-polyglot](https://github.com/relativelyunknown/tree-sitter-sql-polyglot),
as its own crate. Most people enable it through the base crate:

```toml
tree-sitter-sql-polyglot = { version = "0.2.0", features = ["trino"] }
```

```rust
use tree_sitter_sql_polyglot::LANGUAGE_TRINO;
```

Or depend on this crate directly and use `tree_sitter_sql_polyglot_trino::LANGUAGE`. It is
self-contained and does not need the base crate.
