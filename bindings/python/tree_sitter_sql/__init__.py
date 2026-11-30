"""Tree-sitter Grammar for SQL (ANSI base; dialects are native libraries, see load_dialect)"""

from importlib.resources import files as _files

from ._binding import language
from .dialects import load_dialect

__all__ = ["language", "load_dialect", "HIGHLIGHTS_QUERY"]


def __getattr__(name):
    if name == "HIGHLIGHTS_QUERY":
        globals()[name] = (_files(f"{__package__}.queries") / "highlights.scm").read_text()
        return globals()[name]
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
