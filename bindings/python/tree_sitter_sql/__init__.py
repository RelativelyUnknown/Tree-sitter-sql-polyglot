"""Tree-sitter Grammar for SQL (ANSI base; dialects are wasm files)"""

from importlib.resources import files as _files

from ._binding import language

__all__ = ["language", "HIGHLIGHTS_QUERY"]


def __getattr__(name):
    if name == "HIGHLIGHTS_QUERY":
        globals()[name] = (_files(f"{__package__}.queries") / "highlights.scm").read_text()
        return globals()[name]
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
