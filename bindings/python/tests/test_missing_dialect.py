import sys
from unittest import TestCase
from unittest.mock import patch

import tree_sitter_sql


class TestMissingDialect(TestCase):
    """A dialect that is not installed must say which extra provides it."""

    def setUp(self):
        # Other tests cache what they read from the dialect; drop it so the import runs again.
        for cached in ("language_postgres", "HIGHLIGHTS_QUERY_POSTGRES"):
            vars(tree_sitter_sql).pop(cached, None)
        # A None entry in sys.modules makes the import fail as if the package were absent.
        patcher = patch.dict(sys.modules, {"tree_sitter_sql_postgres": None})
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_language_names_the_install_command(self):
        with self.assertRaises(ImportError) as ctx:
            tree_sitter_sql.language_postgres()
        self.assertIn('pip install "tree-sitter-sql-polyglot[postgres]"', str(ctx.exception))

    def test_highlights_query_names_the_install_command(self):
        with self.assertRaises(ImportError) as ctx:
            tree_sitter_sql.HIGHLIGHTS_QUERY_POSTGRES
        self.assertIn('pip install "tree-sitter-sql-polyglot[postgres]"', str(ctx.exception))

    def test_unknown_dialect_is_still_an_attribute_error(self):
        with self.assertRaises(AttributeError):
            tree_sitter_sql.language_nosuchdialect
