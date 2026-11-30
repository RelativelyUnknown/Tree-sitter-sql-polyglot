from unittest import TestCase

from tree_sitter import Language, Query
import tree_sitter_sql


class TestHighlightsQueries(TestCase):
    def test_base_highlights_query_compiles(self):
        Query(Language(tree_sitter_sql.language()), tree_sitter_sql.HIGHLIGHTS_QUERY)
