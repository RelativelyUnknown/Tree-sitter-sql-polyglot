import hashlib
import json
import os
import shutil
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest import TestCase, skipUnless
from unittest.mock import patch

from tree_sitter import Language, Parser
import tree_sitter_sql
from tree_sitter_sql import dialects

# The cases are test/dialect-loader-conformance.json, shared by every binding's loader. Cases that load
# need a built sqlite dialect library in TSSQL_TEST_LIB (tag.yml builds them); without it they are skipped.
FIXTURE = json.loads(
    (Path(__file__).parents[3] / "test" / "dialect-loader-conformance.json").read_text()
)
LIB = os.environ.get("TSSQL_TEST_LIB")
needs_lib = skipUnless(LIB, "TSSQL_TEST_LIB is not set")


def parses(capsule):
    tree = Parser(Language(capsule)).parse(b"PRAGMA foreign_keys = ON;")
    return not tree.root_node.has_error


class Serve:
    """Serves a dict of file name -> bytes on localhost for the download cases."""

    def __init__(self, files):
        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                body = files.get(self.path.lstrip("/"))
                self.send_response(200 if body is not None else 404)
                self.end_headers()
                if body is not None:
                    self.wfile.write(body)

            def log_message(self, *args):
                pass

        self.server = HTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_port}"

    def __enter__(self):
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        return self

    def __exit__(self, *exc):
        self.server.shutdown()
        self.server.server_close()


class TestDialectLoader(TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp, ignore_errors=True)
        # An environment that sees no real cache, library directory or network setting.
        self.env = {"TSSQL_CACHE_DIR": str(self.tmp / "cache")}
        self.name = dialects.library_name("sqlite")
        cache = dialects.cache_dir(self.env)
        self.cached = cache / self.name

    def load(self, target, **kwargs):
        return dialects.load_dialect(target, env=self.env, **kwargs)

    def test_every_fixture_case_has_a_test_and_the_reverse(self):
        tested = {n[len("test_case_"):].replace("_", "-") for n in dir(self) if n.startswith("test_case_")}
        self.assertEqual(tested, {c["id"] for c in FIXTURE["cases"]})

    @needs_lib
    def test_case_path_with_separator(self):
        path = self.tmp / self.name
        shutil.copy(LIB, path)
        self.assertTrue(parses(self.load(str(path))))

    @needs_lib
    def test_case_path_by_extension(self):
        shutil.copy(LIB, self.tmp / self.name)
        cwd = os.getcwd()
        os.chdir(self.tmp)
        self.addCleanup(os.chdir, cwd)
        self.assertTrue(dialects._is_path(self.name))
        self.assertTrue(parses(self.load(self.name)))

    @needs_lib
    def test_case_path_with_explicit_symbol(self):
        path = self.tmp / "unrelated.so"
        shutil.copy(LIB, path)
        self.assertTrue(parses(self.load(str(path), symbol="tree_sitter_sqlite_sql")))

    @needs_lib
    def test_case_path_unknown_symbol(self):
        path = self.tmp / self.name
        shutil.copy(LIB, path)
        with self.assertRaisesRegex(AttributeError, rf"{self.name}.*tree_sitter_nope"):
            self.load(str(path), symbol="tree_sitter_nope")

    @needs_lib
    def test_case_path_no_symbol_for_unrelated_name(self):
        path = self.tmp / "unrelated.so"
        shutil.copy(LIB, path)
        with self.assertRaisesRegex(ValueError, "pass symbol"):
            self.load(str(path))

    def test_case_path_missing(self):
        with self.assertRaisesRegex(FileNotFoundError, "missing.so"):
            self.load(str(self.tmp / "missing.so"))

    @needs_lib
    def test_case_name_from_lib_dir(self):
        shutil.copy(LIB, self.tmp / self.name)
        env = {**self.env, "TSSQL_LIB_DIR": str(self.tmp), "TSSQL_OFFLINE": "1"}
        self.assertTrue(parses(dialects.load_dialect("sqlite", env=env)))

    @needs_lib
    def test_case_name_from_cache(self):
        self.cached.parent.mkdir(parents=True)
        shutil.copy(LIB, self.cached)
        self.env["TSSQL_OFFLINE"] = "1"
        self.assertTrue(parses(self.load("sqlite")))

    @needs_lib
    def test_case_lib_dir_wins_over_cache(self):
        self.cached.parent.mkdir(parents=True)
        self.cached.write_bytes(b"not a library")
        shutil.copy(LIB, self.tmp / self.name)
        self.env.update(TSSQL_LIB_DIR=str(self.tmp), TSSQL_OFFLINE="1")
        self.assertTrue(parses(self.load("sqlite")))

    def test_case_offline_not_found(self):
        self.env["TSSQL_OFFLINE"] = "1"
        with self.assertRaises(FileNotFoundError) as ctx:
            self.load("sqlite")
        for part in (self.name, "TSSQL_LIB_DIR", "cache", "TSSQL_OFFLINE"):
            self.assertIn(part, str(ctx.exception))

    def test_case_not_found_lists_locations_in_order(self):
        self.env.update(TSSQL_LIB_DIR=str(self.tmp), TSSQL_OFFLINE="1")
        with self.assertRaises(FileNotFoundError) as ctx:
            self.load("sqlite")
        message = str(ctx.exception)
        self.assertLess(message.index("TSSQL_LIB_DIR"), message.index("cache:"))
        self.assertLess(message.index("cache:"), message.index("download"))

    def test_case_unknown_dialect(self):
        with self.assertRaisesRegex(ValueError, "unknown dialect.*postgres"):
            self.load("nosuchdialect")

    def test_case_unsupported_platform(self):
        with patch.object(dialects.platform, "machine", return_value="riscv64"):
            with self.assertRaisesRegex(OSError, "riscv64.*supported"):
                self.load("sqlite")

    def test_case_not_a_library(self):
        path = self.tmp / "sqlite-garbage.so"
        path.write_bytes(b"not a library")
        with self.assertRaisesRegex(OSError, "sqlite-garbage.so"):
            self.load(str(path))

    @needs_lib
    def test_case_download_verifies_checksum(self):
        data = Path(LIB).read_bytes()
        sums = f"{hashlib.sha256(data).hexdigest()}  {self.name}\n".encode()
        with Serve({self.name: data, "SHA256SUMS": sums}) as server:
            self.env["TSSQL_RELEASE_URL"] = server.url
            self.assertTrue(parses(self.load("sqlite")))
        self.assertTrue(self.cached.exists(), "the verified download is cached")

    @needs_lib
    def test_case_download_checksum_mismatch(self):
        data = Path(LIB).read_bytes()
        sums = f"{'0' * 64}  {self.name}\n".encode()
        with Serve({self.name: data, "SHA256SUMS": sums}) as server:
            self.env["TSSQL_RELEASE_URL"] = server.url
            with self.assertRaisesRegex(ValueError, "checksum mismatch"):
                self.load("sqlite")
        self.assertFalse(self.cached.exists(), "a mismatching download is not cached")

    @needs_lib
    def test_case_local_files_are_not_checksummed(self):
        shutil.copy(LIB, self.tmp / self.name)
        env = {**self.env, "TSSQL_LIB_DIR": str(self.tmp), "TSSQL_OFFLINE": "1"}
        # No SHA256SUMS anywhere: a local file loads without one.
        self.assertTrue(parses(dialects.load_dialect("sqlite", env=env)))


class TestExport(TestCase):
    def test_load_dialect_is_exported(self):
        self.assertIs(tree_sitter_sql.load_dialect, dialects.load_dialect)
