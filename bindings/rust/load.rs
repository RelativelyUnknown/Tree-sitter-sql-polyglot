//! Finds a dialect's native shared library and opens it (docs/dialects.md). The contract and its
//! cases are shared with the Node and Python loaders (test/dialect-loader-conformance.json).

use std::fmt;
use std::fs;
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};
use tree_sitter_language::LanguageFn;

use crate::symbols::SYMBOLS;

const REPOSITORY: &str = "RelativelyUnknown/Tree-sitter-sql-polyglot";
const VERSION: &str = env!("CARGO_PKG_VERSION");

/// What went wrong, so callers and tests can tell the failures apart.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ErrorKind {
    UnknownDialect,
    UnsupportedPlatform,
    NotFound,
    MissingSymbol,
    Open,
    Checksum,
}

#[derive(Debug)]
pub struct LoadError {
    pub kind: ErrorKind,
    pub message: String,
}

impl fmt::Display for LoadError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for LoadError {}

fn error<T>(kind: ErrorKind, message: String) -> Result<T, LoadError> {
    Err(LoadError { kind, message })
}

/// The release file name for a dialect on a platform, e.g. `postgres-linux-x64.so`.
pub fn library_name(dialect: &str, os: &str, arch: &str) -> Result<String, LoadError> {
    let (os_name, extension) = match os {
        "linux" => ("linux", "so"),
        "macos" => ("macos", "dylib"),
        "windows" => ("windows", "dll"),
        _ => ("", ""),
    };
    let arch_name = match arch {
        "x86_64" => "x64",
        "aarch64" => "arm64",
        _ => "",
    };
    if os_name.is_empty() || arch_name.is_empty() {
        return error(
            ErrorKind::UnsupportedPlatform,
            format!("no dialect libraries for {os}/{arch}; supported: linux, macos and windows on x64 and arm64"),
        );
    }
    Ok(format!("{dialect}-{os_name}-{arch_name}.{extension}"))
}

fn this_library(dialect: &str) -> Result<String, LoadError> {
    library_name(dialect, std::env::consts::OS, std::env::consts::ARCH)
}

/// `$TSSQL_CACHE_DIR` or the user cache directory, plus the package name and version.
pub fn cache_dir(env: &dyn Fn(&str) -> Option<String>) -> PathBuf {
    let base = env("TSSQL_CACHE_DIR")
        .map(PathBuf::from)
        .or_else(dirs::cache_dir)
        .unwrap_or_else(std::env::temp_dir);
    base.join("tree-sitter-sql-polyglot").join(VERSION)
}

fn is_path(target: &str) -> bool {
    target.contains('/')
        || target.contains('\\')
        || [".so", ".dylib", ".dll"].iter().any(|e| target.ends_with(e))
}

fn symbol_for(dialect: &str) -> Option<&'static str> {
    SYMBOLS.iter().find(|(name, _)| *name == dialect).map(|(_, symbol)| *symbol)
}

fn release_url(file: &str, env: &dyn Fn(&str) -> Option<String>) -> String {
    let base = env("TSSQL_RELEASE_URL")
        .unwrap_or_else(|| format!("https://github.com/{REPOSITORY}/releases/download/v{VERSION}"));
    format!("{base}/{file}")
}

fn download(url: &str) -> Result<Vec<u8>, String> {
    let response = ureq::get(url).call().map_err(|e| format!("{url}: {e}"))?;
    let mut bytes = Vec::new();
    std::io::Read::read_to_end(&mut response.into_reader(), &mut bytes).map_err(|e| e.to_string())?;
    Ok(bytes)
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn resolve(dialect: &str, env: &dyn Fn(&str) -> Option<String>) -> Result<PathBuf, LoadError> {
    if symbol_for(dialect).is_none() {
        let mut names: Vec<&str> = SYMBOLS.iter().map(|(name, _)| *name).collect();
        names.sort_unstable();
        return error(
            ErrorKind::UnknownDialect,
            format!("unknown dialect \"{dialect}\"; one of: {}", names.join(", ")),
        );
    }
    let file = this_library(dialect)?;
    let mut tried = Vec::new();

    if let Some(dir) = env("TSSQL_LIB_DIR") {
        let candidate = Path::new(&dir).join(&file);
        tried.push(format!("$TSSQL_LIB_DIR: {}", candidate.display()));
        if candidate.exists() {
            return Ok(candidate);
        }
    }

    let cached = cache_dir(env).join(&file);
    tried.push(format!("cache: {}", cached.display()));
    if cached.exists() {
        return Ok(cached);
    }

    if env("TSSQL_OFFLINE").as_deref() == Some("1") {
        tried.push("download: skipped (TSSQL_OFFLINE=1)".to_string());
    } else {
        let url = release_url(&file, env);
        tried.push(format!("download: {url}"));
        match (download(&url), download(&release_url("SHA256SUMS", env))) {
            (Ok(library), Ok(sums)) => {
                let sums = String::from_utf8_lossy(&sums);
                let expected = sums.lines().find_map(|line| {
                    let mut parts = line.split_whitespace();
                    let (hash, name) = (parts.next()?, parts.next()?);
                    (name.trim_start_matches('*') == file).then(|| hash.to_string())
                });
                let Some(expected) = expected else {
                    return error(ErrorKind::Checksum, format!("{file} is not listed in SHA256SUMS"));
                };
                let actual = hex(&Sha256::digest(&library));
                if actual != expected {
                    return error(
                        ErrorKind::Checksum,
                        format!("checksum mismatch for {url}: expected {expected}, got {actual}"),
                    );
                }
                let io = |e: std::io::Error| LoadError { kind: ErrorKind::Open, message: format!("{}: {e}", cached.display()) };
                fs::create_dir_all(cached.parent().unwrap()).map_err(io)?;
                let partial = cached.with_extension(format!("{}.tmp", std::process::id()));
                fs::write(&partial, &library).map_err(io)?;
                fs::rename(&partial, &cached).map_err(io)?;
                return Ok(cached);
            }
            (Err(e), _) | (_, Err(e)) => {
                let last = tried.last_mut().unwrap();
                last.push_str(&format!(" ({e})"));
            }
        }
    }

    error(
        ErrorKind::NotFound,
        format!(
            "no {file} found. Looked in, in order:\n  {}\nFix it by setting TSSQL_LIB_DIR to a directory with the file, \
             passing a path to the library, or allowing the download (unset TSSQL_OFFLINE).",
            tried.join("\n  ")
        ),
    )
}

/// Opens a dialect's shared library and returns its language, usable with the ordinary
/// `tree_sitter::Parser`. `target` is a dialect name (`"postgres"`) or a path to a library; for a path
/// whose file name does not start with a dialect name, `symbol` names the exported function.
pub fn load_dialect(target: &str, symbol: Option<&str>) -> Result<LanguageFn, LoadError> {
    load_dialect_with(target, symbol, &|name| std::env::var(name).ok())
}

/// [`load_dialect`] reading its settings (`TSSQL_*`) from `env` instead of the process environment.
pub fn load_dialect_with(
    target: &str,
    symbol: Option<&str>,
    env: &dyn Fn(&str) -> Option<String>,
) -> Result<LanguageFn, LoadError> {
    let (path, symbol) = if is_path(target) {
        let path = PathBuf::from(target);
        if !path.exists() {
            return error(ErrorKind::NotFound, format!("no such file: {}", path.display()));
        }
        let inferred = path
            .file_name()
            .and_then(|n| n.to_str())
            .and_then(|n| n.split('-').next())
            .and_then(symbol_for);
        let Some(symbol) = symbol.or(inferred) else {
            return error(
                ErrorKind::MissingSymbol,
                format!(
                    "cannot tell which dialect {} is from its name; pass a symbol, e.g. \"tree_sitter_postgres_sql\"",
                    path.display()
                ),
            );
        };
        (std::fs::canonicalize(&path).unwrap_or(path), symbol.to_string())
    } else {
        let path = resolve(target, env)?;
        (path, symbol.or(symbol_for(target)).unwrap().to_string())
    };

    // Opening a library runs its code; see docs/dialects.md.
    let library = unsafe { libloading::Library::new(&path) }.map_err(|e| LoadError {
        kind: ErrorKind::Open,
        message: format!("{} could not be opened as a library: {e}", path.display()),
    })?;
    let raw = {
        let function: libloading::Symbol<unsafe extern "C" fn() -> *const ()> =
            unsafe { library.get(symbol.as_bytes()) }.map_err(|e| LoadError {
                kind: ErrorKind::MissingSymbol,
                message: format!("{} has no symbol {symbol}: {e}", path.display()),
            })?;
        *function
    };
    // The language points into the library, so it stays loaded for the life of the process.
    std::mem::forget(library);
    Ok(unsafe { LanguageFn::from_raw(raw) })
}
