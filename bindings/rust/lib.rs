//! This crate provides the ANSI SQL language support for the [tree-sitter][] parsing library.
//!
//! Each dialect is its own crate, `tree-sitter-sql-polyglot-<dialect>`, and a Cargo feature of the
//! same name turns it on and re-exports its `LANGUAGE_*`, `NODE_TYPES_*` and `HIGHLIGHTS_QUERY_*`
//! constants from here (`features = ["postgres"]`, or `full` for every dialect).
//!
//! Typically, you will use the [LANGUAGE][] constant to add this language to a
//! tree-sitter [Parser][], and then use the parser to parse some code:
//!
//! ```
//! let code = r#"
//! "#;
//! let mut parser = tree_sitter::Parser::new();
//! let language = tree_sitter_sql_polyglot::LANGUAGE;
//! parser
//!     .set_language(&language.into())
//!     .expect("Error loading Sql parser");
//! let tree = parser.parse(code, None).unwrap();
//! assert!(!tree.root_node().has_error());
//! ```
//!
//! [Parser]: https://docs.rs/tree-sitter/*/tree_sitter/struct.Parser.html
//! [tree-sitter]: https://tree-sitter.github.io/

use tree_sitter_language::LanguageFn;

extern "C" {
    fn tree_sitter_sql() -> *const ();
}

/// The tree-sitter [`LanguageFn`][LanguageFn] for this grammar.
///
/// [LanguageFn]: https://docs.rs/tree-sitter-language/*/tree_sitter_language/struct.LanguageFn.html
pub const LANGUAGE: LanguageFn = unsafe { LanguageFn::from_raw(tree_sitter_sql) };

/// The content of the [`node-types.json`][] file for this grammar.
///
/// [`node-types.json`]: https://tree-sitter.github.io/tree-sitter/using-parsers#static-node-types
pub const NODE_TYPES: &str = include_str!(concat!(env!("OUT_DIR"), "/base_node-types.json"));

pub const HIGHLIGHTS_QUERY: &str = include_str!("../../queries/highlights.scm");

#[cfg(feature = "spark")]
pub use tree_sitter_sql_polyglot_spark::{
    HIGHLIGHTS_QUERY as HIGHLIGHTS_QUERY_SPARK, LANGUAGE as LANGUAGE_SPARK,
    NODE_TYPES as NODE_TYPES_SPARK,
};

#[cfg(feature = "postgres")]
pub use tree_sitter_sql_polyglot_postgres::{
    HIGHLIGHTS_QUERY as HIGHLIGHTS_QUERY_POSTGRES, LANGUAGE as LANGUAGE_POSTGRES,
    NODE_TYPES as NODE_TYPES_POSTGRES,
};

#[cfg(feature = "mysql")]
pub use tree_sitter_sql_polyglot_mysql::{
    HIGHLIGHTS_QUERY as HIGHLIGHTS_QUERY_MYSQL, LANGUAGE as LANGUAGE_MYSQL,
    NODE_TYPES as NODE_TYPES_MYSQL,
};

#[cfg(feature = "databricks")]
pub use tree_sitter_sql_polyglot_databricks::{
    HIGHLIGHTS_QUERY as HIGHLIGHTS_QUERY_DATABRICKS, LANGUAGE as LANGUAGE_DATABRICKS,
    NODE_TYPES as NODE_TYPES_DATABRICKS,
};

#[cfg(feature = "snowflake")]
pub use tree_sitter_sql_polyglot_snowflake::{
    HIGHLIGHTS_QUERY as HIGHLIGHTS_QUERY_SNOWFLAKE, LANGUAGE as LANGUAGE_SNOWFLAKE,
    NODE_TYPES as NODE_TYPES_SNOWFLAKE,
};

#[cfg(feature = "bigquery")]
pub use tree_sitter_sql_polyglot_bigquery::{
    HIGHLIGHTS_QUERY as HIGHLIGHTS_QUERY_BIGQUERY, LANGUAGE as LANGUAGE_BIGQUERY,
    NODE_TYPES as NODE_TYPES_BIGQUERY,
};

#[cfg(feature = "mariadb")]
pub use tree_sitter_sql_polyglot_mariadb::{
    HIGHLIGHTS_QUERY as HIGHLIGHTS_QUERY_MARIADB, LANGUAGE as LANGUAGE_MARIADB,
    NODE_TYPES as NODE_TYPES_MARIADB,
};

#[cfg(feature = "sqlite")]
pub use tree_sitter_sql_polyglot_sqlite::{
    HIGHLIGHTS_QUERY as HIGHLIGHTS_QUERY_SQLITE, LANGUAGE as LANGUAGE_SQLITE,
    NODE_TYPES as NODE_TYPES_SQLITE,
};

#[cfg(feature = "hive")]
pub use tree_sitter_sql_polyglot_hive::{
    HIGHLIGHTS_QUERY as HIGHLIGHTS_QUERY_HIVE, LANGUAGE as LANGUAGE_HIVE,
    NODE_TYPES as NODE_TYPES_HIVE,
};

#[cfg(feature = "oracle")]
pub use tree_sitter_sql_polyglot_oracle::{
    HIGHLIGHTS_QUERY as HIGHLIGHTS_QUERY_ORACLE, LANGUAGE as LANGUAGE_ORACLE,
    NODE_TYPES as NODE_TYPES_ORACLE,
};

#[cfg(feature = "db2")]
pub use tree_sitter_sql_polyglot_db2::{
    HIGHLIGHTS_QUERY as HIGHLIGHTS_QUERY_DB2, LANGUAGE as LANGUAGE_DB2,
    NODE_TYPES as NODE_TYPES_DB2,
};

#[cfg(feature = "tsql")]
pub use tree_sitter_sql_polyglot_tsql::{
    HIGHLIGHTS_QUERY as HIGHLIGHTS_QUERY_TSQL, LANGUAGE as LANGUAGE_TSQL,
    NODE_TYPES as NODE_TYPES_TSQL,
};

#[cfg(feature = "duckdb")]
pub use tree_sitter_sql_polyglot_duckdb::{
    HIGHLIGHTS_QUERY as HIGHLIGHTS_QUERY_DUCKDB, LANGUAGE as LANGUAGE_DUCKDB,
    NODE_TYPES as NODE_TYPES_DUCKDB,
};

#[cfg(feature = "trino")]
pub use tree_sitter_sql_polyglot_trino::{
    HIGHLIGHTS_QUERY as HIGHLIGHTS_QUERY_TRINO, LANGUAGE as LANGUAGE_TRINO,
    NODE_TYPES as NODE_TYPES_TRINO,
};

#[cfg(feature = "athena")]
pub use tree_sitter_sql_polyglot_athena::{
    HIGHLIGHTS_QUERY as HIGHLIGHTS_QUERY_ATHENA, LANGUAGE as LANGUAGE_ATHENA,
    NODE_TYPES as NODE_TYPES_ATHENA,
};

#[cfg(feature = "redshift")]
pub use tree_sitter_sql_polyglot_redshift::{
    HIGHLIGHTS_QUERY as HIGHLIGHTS_QUERY_REDSHIFT, LANGUAGE as LANGUAGE_REDSHIFT,
    NODE_TYPES as NODE_TYPES_REDSHIFT,
};

#[cfg(feature = "clickhouse")]
pub use tree_sitter_sql_polyglot_clickhouse::{
    HIGHLIGHTS_QUERY as HIGHLIGHTS_QUERY_CLICKHOUSE, LANGUAGE as LANGUAGE_CLICKHOUSE,
    NODE_TYPES as NODE_TYPES_CLICKHOUSE,
};

#[cfg(feature = "flink")]
pub use tree_sitter_sql_polyglot_flink::{
    HIGHLIGHTS_QUERY as HIGHLIGHTS_QUERY_FLINK, LANGUAGE as LANGUAGE_FLINK,
    NODE_TYPES as NODE_TYPES_FLINK,
};

#[cfg(feature = "cockroachdb")]
pub use tree_sitter_sql_polyglot_cockroachdb::{
    HIGHLIGHTS_QUERY as HIGHLIGHTS_QUERY_COCKROACHDB, LANGUAGE as LANGUAGE_COCKROACHDB,
    NODE_TYPES as NODE_TYPES_COCKROACHDB,
};

#[cfg(feature = "spanner")]
pub use tree_sitter_sql_polyglot_spanner::{
    HIGHLIGHTS_QUERY as HIGHLIGHTS_QUERY_SPANNER, LANGUAGE as LANGUAGE_SPANNER,
    NODE_TYPES as NODE_TYPES_SPANNER,
};

#[cfg(feature = "teradata")]
pub use tree_sitter_sql_polyglot_teradata::{
    HIGHLIGHTS_QUERY as HIGHLIGHTS_QUERY_TERADATA, LANGUAGE as LANGUAGE_TERADATA,
    NODE_TYPES as NODE_TYPES_TERADATA,
};

#[cfg(feature = "hana")]
pub use tree_sitter_sql_polyglot_hana::{
    HIGHLIGHTS_QUERY as HIGHLIGHTS_QUERY_HANA, LANGUAGE as LANGUAGE_HANA,
    NODE_TYPES as NODE_TYPES_HANA,
};

#[cfg(test)]
mod tests {
    #[test]
    fn test_can_load_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE.into())
            .expect("Error loading Sql parser");
    }

    #[test]
    fn test_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE.into(), super::HIGHLIGHTS_QUERY)
            .expect("Sql highlights query does not compile");
    }

    #[cfg(feature = "spark")]
    #[test]
    fn test_can_load_spark_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE_SPARK.into())
            .expect("Error loading spark_sql parser");
    }

    #[cfg(feature = "spark")]
    #[test]
    fn test_spark_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE_SPARK.into(), super::HIGHLIGHTS_QUERY_SPARK)
            .expect("spark_sql highlights query does not compile");
    }

    #[cfg(feature = "postgres")]
    #[test]
    fn test_can_load_postgres_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE_POSTGRES.into())
            .expect("Error loading postgres_sql parser");
    }

    #[cfg(feature = "postgres")]
    #[test]
    fn test_postgres_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE_POSTGRES.into(), super::HIGHLIGHTS_QUERY_POSTGRES)
            .expect("postgres_sql highlights query does not compile");
    }

    #[cfg(feature = "mysql")]
    #[test]
    fn test_can_load_mysql_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE_MYSQL.into())
            .expect("Error loading mysql_sql parser");
    }

    #[cfg(feature = "mysql")]
    #[test]
    fn test_mysql_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE_MYSQL.into(), super::HIGHLIGHTS_QUERY_MYSQL)
            .expect("mysql_sql highlights query does not compile");
    }

    #[cfg(feature = "databricks")]
    #[test]
    fn test_can_load_databricks_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE_DATABRICKS.into())
            .expect("Error loading databricks_sql parser");
    }

    #[cfg(feature = "databricks")]
    #[test]
    fn test_databricks_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE_DATABRICKS.into(), super::HIGHLIGHTS_QUERY_DATABRICKS)
            .expect("databricks_sql highlights query does not compile");
    }

    #[cfg(feature = "snowflake")]
    #[test]
    fn test_can_load_snowflake_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE_SNOWFLAKE.into())
            .expect("Error loading snowflake_sql parser");
    }

    #[cfg(feature = "snowflake")]
    #[test]
    fn test_snowflake_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE_SNOWFLAKE.into(), super::HIGHLIGHTS_QUERY_SNOWFLAKE)
            .expect("snowflake_sql highlights query does not compile");
    }

    #[cfg(feature = "bigquery")]
    #[test]
    fn test_can_load_bigquery_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE_BIGQUERY.into())
            .expect("Error loading bigquery_sql parser");
    }

    #[cfg(feature = "bigquery")]
    #[test]
    fn test_bigquery_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE_BIGQUERY.into(), super::HIGHLIGHTS_QUERY_BIGQUERY)
            .expect("bigquery_sql highlights query does not compile");
    }

    #[cfg(feature = "mariadb")]
    #[test]
    fn test_can_load_mariadb_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE_MARIADB.into())
            .expect("Error loading mariadb_sql parser");
    }

    #[cfg(feature = "mariadb")]
    #[test]
    fn test_mariadb_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE_MARIADB.into(), super::HIGHLIGHTS_QUERY_MARIADB)
            .expect("mariadb_sql highlights query does not compile");
    }

    #[cfg(feature = "sqlite")]
    #[test]
    fn test_can_load_sqlite_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE_SQLITE.into())
            .expect("Error loading sqlite_sql parser");
    }

    #[cfg(feature = "sqlite")]
    #[test]
    fn test_sqlite_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE_SQLITE.into(), super::HIGHLIGHTS_QUERY_SQLITE)
            .expect("sqlite_sql highlights query does not compile");
    }

    #[cfg(feature = "hive")]
    #[test]
    fn test_can_load_hive_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE_HIVE.into())
            .expect("Error loading hive_sql parser");
    }

    #[cfg(feature = "hive")]
    #[test]
    fn test_hive_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE_HIVE.into(), super::HIGHLIGHTS_QUERY_HIVE)
            .expect("hive_sql highlights query does not compile");
    }

    #[cfg(feature = "oracle")]
    #[test]
    fn test_can_load_oracle_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE_ORACLE.into())
            .expect("Error loading oracle_sql parser");
    }

    #[cfg(feature = "oracle")]
    #[test]
    fn test_oracle_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE_ORACLE.into(), super::HIGHLIGHTS_QUERY_ORACLE)
            .expect("oracle_sql highlights query does not compile");
    }

    #[cfg(feature = "db2")]
    #[test]
    fn test_can_load_db2_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE_DB2.into())
            .expect("Error loading db2_sql parser");
    }

    #[cfg(feature = "db2")]
    #[test]
    fn test_db2_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE_DB2.into(), super::HIGHLIGHTS_QUERY_DB2)
            .expect("db2_sql highlights query does not compile");
    }

    #[cfg(feature = "tsql")]
    #[test]
    fn test_can_load_tsql_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE_TSQL.into())
            .expect("Error loading tsql parser");
    }

    #[cfg(feature = "tsql")]
    #[test]
    fn test_tsql_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE_TSQL.into(), super::HIGHLIGHTS_QUERY_TSQL)
            .expect("tsql highlights query does not compile");
    }

    #[cfg(feature = "duckdb")]
    #[test]
    fn test_can_load_duckdb_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE_DUCKDB.into())
            .expect("Error loading duckdb_sql parser");
    }

    #[cfg(feature = "duckdb")]
    #[test]
    fn test_duckdb_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE_DUCKDB.into(), super::HIGHLIGHTS_QUERY_DUCKDB)
            .expect("duckdb_sql highlights query does not compile");
    }

    #[cfg(feature = "trino")]
    #[test]
    fn test_can_load_trino_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE_TRINO.into())
            .expect("Error loading trino_sql parser");
    }

    #[cfg(feature = "trino")]
    #[test]
    fn test_trino_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE_TRINO.into(), super::HIGHLIGHTS_QUERY_TRINO)
            .expect("trino_sql highlights query does not compile");
    }

    #[cfg(feature = "athena")]
    #[test]
    fn test_can_load_athena_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE_ATHENA.into())
            .expect("Error loading athena_sql parser");
    }

    #[cfg(feature = "athena")]
    #[test]
    fn test_athena_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE_ATHENA.into(), super::HIGHLIGHTS_QUERY_ATHENA)
            .expect("athena_sql highlights query does not compile");
    }

    #[cfg(feature = "redshift")]
    #[test]
    fn test_can_load_redshift_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE_REDSHIFT.into())
            .expect("Error loading redshift_sql parser");
    }

    #[cfg(feature = "redshift")]
    #[test]
    fn test_redshift_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE_REDSHIFT.into(), super::HIGHLIGHTS_QUERY_REDSHIFT)
            .expect("redshift_sql highlights query does not compile");
    }

    #[cfg(feature = "clickhouse")]
    #[test]
    fn test_can_load_clickhouse_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE_CLICKHOUSE.into())
            .expect("Error loading clickhouse_sql parser");
    }

    #[cfg(feature = "clickhouse")]
    #[test]
    fn test_clickhouse_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE_CLICKHOUSE.into(), super::HIGHLIGHTS_QUERY_CLICKHOUSE)
            .expect("clickhouse_sql highlights query does not compile");
    }

    #[cfg(feature = "flink")]
    #[test]
    fn test_can_load_flink_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE_FLINK.into())
            .expect("Error loading flink_sql parser");
    }

    #[cfg(feature = "flink")]
    #[test]
    fn test_flink_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE_FLINK.into(), super::HIGHLIGHTS_QUERY_FLINK)
            .expect("flink_sql highlights query does not compile");
    }

    #[cfg(feature = "cockroachdb")]
    #[test]
    fn test_can_load_cockroachdb_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE_COCKROACHDB.into())
            .expect("Error loading cockroachdb_sql parser");
    }

    #[cfg(feature = "cockroachdb")]
    #[test]
    fn test_cockroachdb_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE_COCKROACHDB.into(), super::HIGHLIGHTS_QUERY_COCKROACHDB)
            .expect("cockroachdb_sql highlights query does not compile");
    }

    #[cfg(feature = "spanner")]
    #[test]
    fn test_can_load_spanner_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE_SPANNER.into())
            .expect("Error loading spanner_sql parser");
    }

    #[cfg(feature = "spanner")]
    #[test]
    fn test_spanner_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE_SPANNER.into(), super::HIGHLIGHTS_QUERY_SPANNER)
            .expect("spanner_sql highlights query does not compile");
    }

    #[cfg(feature = "teradata")]
    #[test]
    fn test_can_load_teradata_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE_TERADATA.into())
            .expect("Error loading teradata_sql parser");
    }

    #[cfg(feature = "teradata")]
    #[test]
    fn test_teradata_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE_TERADATA.into(), super::HIGHLIGHTS_QUERY_TERADATA)
            .expect("teradata_sql highlights query does not compile");
    }

    #[cfg(feature = "hana")]
    #[test]
    fn test_can_load_hana_grammar() {
        let mut parser = tree_sitter::Parser::new();
        parser
            .set_language(&super::LANGUAGE_HANA.into())
            .expect("Error loading hana_sql parser");
    }

    #[cfg(feature = "hana")]
    #[test]
    fn test_hana_highlights_query_compiles() {
        tree_sitter::Query::new(&super::LANGUAGE_HANA.into(), super::HIGHLIGHTS_QUERY_HANA)
            .expect("hana_sql highlights query does not compile");
    }
}
