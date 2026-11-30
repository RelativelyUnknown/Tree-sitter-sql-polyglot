//! The cockroachdb_sql dialect of [tree-sitter-sql-polyglot][], as its own crate.
//!
//! Most people enable it through the `cockroachdb` feature of the `tree-sitter-sql-polyglot` crate,
//! which re-exports these constants as `LANGUAGE_COCKROACHDB` and so on. This crate is
//! self-contained and does not need the base crate.
//!
//! [tree-sitter-sql-polyglot]: https://crates.io/crates/tree-sitter-sql-polyglot

use tree_sitter_language::LanguageFn;

extern "C" {
    fn tree_sitter_cockroachdb_sql() -> *const ();
}

/// The tree-sitter [`LanguageFn`][LanguageFn] for the cockroachdb_sql dialect.
///
/// [LanguageFn]: https://docs.rs/tree-sitter-language/*/tree_sitter_language/struct.LanguageFn.html
pub const LANGUAGE: LanguageFn = unsafe { LanguageFn::from_raw(tree_sitter_cockroachdb_sql) };

/// The content of the [`node-types.json`][] file for the cockroachdb_sql dialect.
///
/// [`node-types.json`]: https://tree-sitter.github.io/tree-sitter/using-parsers#static-node-types
pub const NODE_TYPES: &str = include_str!(concat!(env!("OUT_DIR"), "/cockroachdb_node-types.json"));

/// The syntax highlighting query for the cockroachdb_sql dialect: the base
/// highlights plus the dialect's own, minus any pattern this dialect's grammar
/// can't compile. The base crate's `HIGHLIGHTS_QUERY` does not compile against a dialect.
pub const HIGHLIGHTS_QUERY: &str = include_str!("../queries/highlights.bundled.scm");

#[cfg(test)]
mod tests {
    #[test]
    fn test_can_load_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE.into())
            .expect("Error loading cockroachdb_sql parser");
    }

    #[test]
    fn test_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE.into(), super::HIGHLIGHTS_QUERY)
            .expect("cockroachdb_sql highlights query does not compile");
    }
}
