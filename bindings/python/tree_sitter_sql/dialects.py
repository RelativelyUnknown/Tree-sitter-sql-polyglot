"""Loads a dialect from its native shared library (docs/dialects.md).

``Language(load_dialect("postgres"))`` gives a language that works with the ordinary
``tree_sitter.Parser``. The contract and its cases are shared with the Node and Rust loaders
(test/dialect-loader-conformance.json).
"""

import ctypes
import hashlib
import os
import platform
import sys
import urllib.request
from importlib.metadata import version as _version
from pathlib import Path

from ._dialects import SYMBOLS

__all__ = ["load_dialect", "library_name", "cache_dir"]

_REPOSITORY = "RelativelyUnknown/Tree-sitter-sql-polyglot"
_EXTENSIONS = (".so", ".dylib", ".dll")
_OS = {"linux": ("linux", "so"), "darwin": ("macos", "dylib"), "win32": ("windows", "dll")}
_ARCH = {"x86_64": "x64", "amd64": "x64", "aarch64": "arm64", "arm64": "arm64"}


def _platform():
    os_name = _OS.get(sys.platform)
    arch = _ARCH.get(platform.machine().lower())
    if os_name is None or arch is None:
        raise OSError(
            f"no dialect libraries for {sys.platform}/{platform.machine()}; "
            "supported: linux, macos and windows on x64 and arm64"
        )
    return os_name[0], arch, os_name[1]


def library_name(dialect):
    """The release file name for a dialect on this platform, e.g. ``postgres-linux-x64.so``."""
    os_name, arch, extension = _platform()
    return f"{dialect}-{os_name}-{arch}.{extension}"


def cache_dir(env=os.environ):
    """``$TSSQL_CACHE_DIR`` or the user cache directory, plus the package name and version."""
    base = env.get("TSSQL_CACHE_DIR")
    if not base:
        if sys.platform == "win32":
            base = env.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
        elif sys.platform == "darwin":
            base = str(Path.home() / "Library" / "Caches")
        else:
            base = env.get("XDG_CACHE_HOME") or str(Path.home() / ".cache")
    return Path(base) / "tree-sitter-sql-polyglot" / _version("tree-sitter-sql-polyglot")


def _is_path(target):
    return "/" in target or "\\" in target or target.endswith(_EXTENSIONS)


def _release_url(file, env):
    base = env.get("TSSQL_RELEASE_URL") or (
        f"https://github.com/{_REPOSITORY}/releases/download/v{_version('tree-sitter-sql-polyglot')}"
    )
    return f"{base}/{file}"


def _download(url):
    with urllib.request.urlopen(url, timeout=60) as response:
        return response.read()


def _resolve(dialect, env):
    if dialect not in SYMBOLS:
        raise ValueError(f'unknown dialect "{dialect}"; one of: {", ".join(sorted(SYMBOLS))}')
    file = library_name(dialect)
    tried = []

    if env.get("TSSQL_LIB_DIR"):
        candidate = Path(env["TSSQL_LIB_DIR"]) / file
        tried.append(f"$TSSQL_LIB_DIR: {candidate}")
        if candidate.exists():
            return candidate

    cached = cache_dir(env) / file
    tried.append(f"cache: {cached}")
    if cached.exists():
        return cached

    if env.get("TSSQL_OFFLINE") == "1":
        tried.append("download: skipped (TSSQL_OFFLINE=1)")
    else:
        url = _release_url(file, env)
        tried.append(f"download: {url}")
        try:
            library = _download(url)
            sums = _download(_release_url("SHA256SUMS", env)).decode()
        except OSError as e:
            tried[-1] += f" ({e})"
        else:
            expected = next(
                (line.split()[0] for line in sums.splitlines()
                 if len(line.split()) == 2 and line.split()[1].lstrip("*") == file),
                None,
            )
            if expected is None:
                raise ValueError(f"{file} is not listed in SHA256SUMS")
            actual = hashlib.sha256(library).hexdigest()
            if actual != expected:
                raise ValueError(f"checksum mismatch for {url}: expected {expected}, got {actual}")
            cached.parent.mkdir(parents=True, exist_ok=True)
            partial = cached.with_name(f"{cached.name}.{os.getpid()}.tmp")
            partial.write_bytes(library)
            partial.replace(cached)
            return cached

    lines = "\n  ".join(tried)
    raise FileNotFoundError(
        f"no {file} found. Looked in, in order:\n  {lines}\n"
        "Fix it by setting TSSQL_LIB_DIR to a directory with the file, passing a path to the library, "
        "or allowing the download (unset TSSQL_OFFLINE)."
    )


def _infer_symbol(path):
    stem = Path(path).name.split("-", 1)[0]
    return SYMBOLS.get(stem)


def _capsule(pointer):
    new = ctypes.pythonapi.PyCapsule_New
    new.restype = ctypes.py_object
    new.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_void_p]
    return new(pointer, b"tree_sitter.Language", None)


def load_dialect(target, symbol=None, env=None):
    """Opens a dialect library and returns its language as a capsule for ``tree_sitter.Language``.

    ``target`` is a dialect name (``"postgres"``) or a path to a library; for a path whose file name
    does not start with a dialect name, ``symbol`` names the exported ``tree_sitter_*`` function.
    """
    env = os.environ if env is None else env
    if _is_path(target):
        path = Path(target)
        if not path.exists():
            raise FileNotFoundError(f"no such file: {path}")
        symbol = symbol or _infer_symbol(path)
        if symbol is None:
            raise ValueError(
                f"cannot tell which dialect {path.name} is from its name; pass symbol=, "
                "e.g. symbol='tree_sitter_postgres_sql'"
            )
    else:
        path = _resolve(target, env)
        symbol = symbol or SYMBOLS[target]
    try:
        library = ctypes.CDLL(str(path.resolve()))
    except OSError as e:
        raise OSError(f"{path} could not be opened as a library: {e}") from e
    try:
        function = getattr(library, symbol)
    except AttributeError as e:
        raise AttributeError(f"{path} has no symbol {symbol}") from e
    function.restype = ctypes.c_void_p
    function.argtypes = []
    return _capsule(function())
