import json
from os import path, makedirs, stat
from sysconfig import get_config_var

from setuptools import Extension, find_packages, setup
from setuptools.command.build import build
from setuptools.command.build_ext import build_ext
from setuptools.command.egg_info import egg_info
from wheel.bdist_wheel import bdist_wheel

# The base package is ANSI only. Each dialect is its own distribution,
# tree-sitter-sql-polyglot-<dialect> (staged by scripts/stage-packages.js), and an
# extra of the same name installs it. The dialect list and the version come from
# tree-sitter.json, the registry of grammars, so there is no second list to keep.
with open("tree-sitter.json", encoding="utf-8") as _f:
    _REGISTRY = json.load(_f)
VERSION = _REGISTRY["metadata"]["version"]
DIALECT_DIRS = [g["path"] for g in _REGISTRY["grammars"] if g["path"] != "."]
EXTRAS = {
    "core": ["tree-sitter~=0.25"],
    **{d: [f"tree-sitter-sql-polyglot-{d}=={VERSION}"] for d in DIALECT_DIRS},
}
EXTRAS["all"] = [dep for d in DIALECT_DIRS for dep in EXTRAS[d]]


class Build(build):
    def run(self):
        dest = path.join(self.build_lib, "tree_sitter_sql", "queries")
        if path.isdir("queries"):
            self.copy_tree("queries", dest)
        super().run()


def _inflate(src_dir):
    """Decompresses `<src_dir>/parser.c.br` into `<src_dir>/parser.c` if the
    plain file is missing or older than the blob. Only the Brotli-compressed
    blob is committed (see scripts/compress-parsers.js); this must run before
    the Extension's sources are compiled.
    """
    plain_path = path.join(src_dir, "parser.c")
    blob_path = f"{plain_path}.br"
    if not path.exists(blob_path):
        # An sdist ships the already-inflated parser.c and no .br blob: the
        # blobs are a git-checkout build input, not a distributed source
        # (EggInfo.find_sources never adds them, while parser.c comes along
        # as an Extension source). Missing blob + present parser.c is that
        # case and there is nothing to inflate; missing both is a broken tree.
        if path.exists(plain_path):
            return
        raise FileNotFoundError(
            f"missing {blob_path} (run `node scripts/compress-parsers.js`)"
        )
    if path.exists(plain_path) and stat(plain_path).st_mtime >= stat(blob_path).st_mtime:
        return
    # Imported lazily so the sdist path above, which never inflates anything,
    # does not need brotli installed at all.
    import brotli

    makedirs(src_dir, exist_ok=True)
    with open(blob_path, "rb") as f:
        data = brotli.decompress(f.read())
    with open(plain_path, "wb") as f:
        f.write(data)


_inflate("src")


class BuildExt(build_ext):
    def build_extension(self, ext: Extension):
        if self.compiler.compiler_type != "msvc":
            ext.extra_compile_args = ["-std=c11", "-fvisibility=hidden"]
        else:
            # /GL (whole-program optimization) forces the linker into /LTCG;
            # measured locally, linking several enormous parser.c translation
            # units into one module that way ran the 64-bit linker out of heap
            # space (LNK1102). Kept off since it costs nothing for a single
            # parser.c.
            ext.extra_compile_args = ["/std:c11", "/utf-8", "/GL-"]
            ext.extra_link_args = ["/LTCG:OFF"]
        scanner = path.join(ext.include_dirs[0], "scanner.c")
        if path.exists(scanner):
            ext.sources.append(scanner)
        if ext.py_limited_api:
            ext.define_macros.append(("Py_LIMITED_API", "0x030A0000"))
        super().build_extension(ext)


class BdistWheel(bdist_wheel):
    def get_tag(self):
        python, abi, platform = super().get_tag()
        if python.startswith("cp"):
            python, abi = "cp310", "abi3"
        return python, abi, platform


class EggInfo(egg_info):
    def find_sources(self):
        super().find_sources()
        self.filelist.recursive_include("queries", "*.scm")
        self.filelist.include("src/tree_sitter/*.h")
        # compiled into _binding by BuildExt, so not an Extension source
        self.filelist.include("src/scanner.c")
        # setup.py reads the dialect list and version from here
        self.filelist.include("tree-sitter.json")


setup(
    version=VERSION,
    extras_require=EXTRAS,
    packages=find_packages("bindings/python"),
    package_dir={"": "bindings/python"},
    package_data={
        "tree_sitter_sql": ["*.pyi", "py.typed"],
        "tree_sitter_sql.queries": ["*.scm"],
    },
    ext_package="tree_sitter_sql",
    ext_modules=[
        Extension(
            name="_binding",
            sources=[
                "bindings/python/tree_sitter_sql/binding.c",
                "src/parser.c",
            ],
            define_macros=[
                ("PY_SSIZE_T_CLEAN", None),
                ("TREE_SITTER_HIDE_SYMBOLS", None),
            ],
            include_dirs=["src"],
            py_limited_api=not get_config_var("Py_GIL_DISABLED"),
        ),
    ],
    cmdclass={
        "build": Build,
        "build_ext": BuildExt,
        "bdist_wheel": BdistWheel,
        "egg_info": EggInfo,
    },
    zip_safe=False
)
