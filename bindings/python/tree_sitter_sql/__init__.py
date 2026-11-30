"""Tree-sitter Grammar for SQL (ANSI base; dialects are optional extras)"""

import importlib
from importlib.resources import files as _files

from ._binding import language

# name -> dialect, for the lazy __getattr__ below. Each dialect lives in its own distribution,
# tree-sitter-sql-polyglot-<dialect>, importable as tree_sitter_sql_<dialect>.
_DIALECTS = {
    "language_spark": "spark",
    "language_postgres": "postgres",
    "language_mysql": "mysql",
    "language_databricks": "databricks",
    "language_snowflake": "snowflake",
    "language_bigquery": "bigquery",
    "language_mariadb": "mariadb",
    "language_sqlite": "sqlite",
    "language_hive": "hive",
    "language_oracle": "oracle",
    "language_db2": "db2",
    "language_tsql": "tsql",
    "language_duckdb": "duckdb",
    "language_trino": "trino",
    "language_athena": "athena",
    "language_redshift": "redshift",
    "language_clickhouse": "clickhouse",
    "language_flink": "flink",
    "language_cockroachdb": "cockroachdb",
    "language_spanner": "spanner",
    "language_teradata": "teradata",
    "language_hana": "hana",
}


def _dialect_module(dialect):
    module = f"tree_sitter_sql_{dialect}"
    try:
        return importlib.import_module(module)
    except ModuleNotFoundError as e:
        if e.name != module:
            raise
        raise ImportError(
            f"the {dialect} dialect is not installed; "
            f'install it with: pip install "tree-sitter-sql-polyglot[{dialect}]"'
        ) from e


def __getattr__(name):
    if name in _DIALECTS:
        fn = _dialect_module(_DIALECTS[name]).language
        globals()[name] = fn
        return fn

    if name == "HIGHLIGHTS_QUERY":
        globals()[name] = (_files(f"{__package__}.queries") / "highlights.scm").read_text()
        return globals()[name]
    # A dialect's standalone highlights (see scripts/bundle-highlights.js);
    # the base HIGHLIGHTS_QUERY does not compile against a dialect.
    if name.startswith("HIGHLIGHTS_QUERY_"):
        dialect = name[len("HIGHLIGHTS_QUERY_"):].lower()
        if f"language_{dialect}" in _DIALECTS:
            globals()[name] = _dialect_module(dialect).HIGHLIGHTS_QUERY
            return globals()[name]

    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")


__all__ = [
    "language",
    "language_spark",
    "language_postgres",
    "language_mysql",
    "language_databricks",
    "language_snowflake",
    "language_bigquery",
    "language_mariadb",
    "language_sqlite",
    "language_hive",
    "language_oracle",
    "language_db2",
    "language_tsql",
    "language_duckdb",
    "language_trino",
    "language_athena",
    "language_redshift",
    "language_clickhouse",
    "language_flink",
    "language_cockroachdb",
    "language_spanner",
    "language_teradata",
    "language_hana",
    "HIGHLIGHTS_QUERY",
    "HIGHLIGHTS_QUERY_SPARK",
    "HIGHLIGHTS_QUERY_POSTGRES",
    "HIGHLIGHTS_QUERY_MYSQL",
    "HIGHLIGHTS_QUERY_DATABRICKS",
    "HIGHLIGHTS_QUERY_SNOWFLAKE",
    "HIGHLIGHTS_QUERY_BIGQUERY",
    "HIGHLIGHTS_QUERY_MARIADB",
    "HIGHLIGHTS_QUERY_SQLITE",
    "HIGHLIGHTS_QUERY_HIVE",
    "HIGHLIGHTS_QUERY_ORACLE",
    "HIGHLIGHTS_QUERY_DB2",
    "HIGHLIGHTS_QUERY_TSQL",
    "HIGHLIGHTS_QUERY_DUCKDB",
    "HIGHLIGHTS_QUERY_TRINO",
    "HIGHLIGHTS_QUERY_ATHENA",
    "HIGHLIGHTS_QUERY_REDSHIFT",
    "HIGHLIGHTS_QUERY_CLICKHOUSE",
    "HIGHLIGHTS_QUERY_FLINK",
    "HIGHLIGHTS_QUERY_COCKROACHDB",
    "HIGHLIGHTS_QUERY_SPANNER",
    "HIGHLIGHTS_QUERY_TERADATA",
    "HIGHLIGHTS_QUERY_HANA",
]


def __dir__():
    return sorted(__all__ + [
        "__all__", "__builtins__", "__cached__", "__doc__", "__file__",
        "__loader__", "__name__", "__package__", "__path__", "__spec__",
    ])
