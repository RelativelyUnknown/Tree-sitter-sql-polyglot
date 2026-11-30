//! The cases are test/dialect-loader-conformance.json, shared by every binding's loader. Cases that
//! load need a built sqlite dialect library in TSSQL_TEST_LIB (tag.yml builds them); without it they
//! are skipped.

use std::collections::{BTreeSet, HashMap};
use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

use crate::load::{cache_dir, library_name, load_dialect_with, ErrorKind};

const FIXTURE: &str = include_str!("../../test/dialect-loader-conformance.json");

fn lib() -> Option<PathBuf> {
    std::env::var_os("TSSQL_TEST_LIB").map(PathBuf::from)
}

fn name() -> String {
    library_name("sqlite", std::env::consts::OS, std::env::consts::ARCH).unwrap()
}

type Env = HashMap<&'static str, String>;

/// A cache directory in a fresh scratch directory, and nothing else set.
fn scratch() -> (tempfile::TempDir, Env) {
    let tmp = tempfile::tempdir().unwrap();
    let mut env = Env::new();
    env.insert("TSSQL_CACHE_DIR", tmp.path().join("cache").to_str().unwrap().to_string());
    (tmp, env)
}

fn lookup(env: &Env) -> impl Fn(&str) -> Option<String> + '_ {
    move |key| env.get(key).cloned()
}

fn parses(language: tree_sitter_language::LanguageFn) -> bool {
    let mut parser = tree_sitter::Parser::new();
    parser.set_language(&language.into()).unwrap();
    !parser.parse("PRAGMA foreign_keys = ON;", None).unwrap().root_node().has_error()
}

fn load(target: &str, symbol: Option<&str>, env: &Env) -> Result<tree_sitter_language::LanguageFn, crate::load::LoadError> {
    load_dialect_with(target, symbol, &lookup(env))
}

fn copy_lib(to: &Path) {
    std::fs::create_dir_all(to.parent().unwrap()).unwrap();
    std::fs::copy(lib().unwrap(), to).unwrap();
}

/// Serves `files` on localhost until the process ends; returns the base URL.
fn serve(files: Vec<(String, Vec<u8>)>) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let mut stream = stream.unwrap();
            let mut buffer = [0u8; 2048];
            let n = stream.read(&mut buffer).unwrap_or(0);
            let request = String::from_utf8_lossy(&buffer[..n]).to_string();
            let path = request.split_whitespace().nth(1).unwrap_or("/").trim_start_matches('/').to_string();
            match files.iter().find(|(name, _)| *name == path) {
                Some((_, body)) => {
                    let _ = write!(stream, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
                    let _ = stream.write_all(body);
                }
                None => {
                    let _ = write!(stream, "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                }
            }
        }
    });
    url
}

fn sha(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

macro_rules! lib_case {
    ($tmp:ident, $env:ident, $body:block) => {{
        if lib().is_none() {
            eprintln!("skipped: TSSQL_TEST_LIB is not set");
            return;
        }
        let ($tmp, mut $env) = scratch();
        let _ = &mut $env;
        $body
    }};
}

#[test]
fn every_fixture_case_has_a_test_and_the_reverse() {
    let fixture: serde_json::Value = serde_json::from_str(FIXTURE).unwrap();
    let ids: BTreeSet<String> = fixture["cases"].as_array().unwrap().iter()
        .map(|c| c["id"].as_str().unwrap().replace('-', "_")).collect();
    let tested: BTreeSet<String> = [
        "path_with_separator", "path_by_extension", "path_with_explicit_symbol", "path_unknown_symbol",
        "path_no_symbol_for_unrelated_name", "path_missing", "name_from_lib_dir", "name_from_cache",
        "lib_dir_wins_over_cache", "offline_not_found", "not_found_lists_locations_in_order",
        "unknown_dialect", "unsupported_platform", "not_a_library", "download_verifies_checksum",
        "download_checksum_mismatch", "local_files_are_not_checksummed",
    ].iter().map(|s| s.to_string()).collect();
    assert_eq!(tested, ids);
}

#[test]
fn path_with_separator() {
    lib_case!(tmp, env, {
        copy_lib(&tmp.path().join(name()));
        assert!(parses(load(tmp.path().join(name()).to_str().unwrap(), None, &env).unwrap()));
    });
}

#[test]
fn path_by_extension() {
    lib_case!(tmp, env, {
        copy_lib(&tmp.path().join(name()));
        let target = tmp.path().join(name());
        // A bare file name ending in .so/.dylib/.dll is a path, not a dialect name.
        assert!(parses(load(target.to_str().unwrap(), None, &env).unwrap()));
        assert!(load(&name(), None, &env).is_err_and(|e| e.kind == ErrorKind::NotFound));
    });
}

#[test]
fn path_with_explicit_symbol() {
    lib_case!(tmp, env, {
        copy_lib(&tmp.path().join("unrelated.so"));
        let path = tmp.path().join("unrelated.so");
        assert!(parses(load(path.to_str().unwrap(), Some("tree_sitter_sqlite_sql"), &env).unwrap()));
    });
}

#[test]
fn path_unknown_symbol() {
    lib_case!(tmp, env, {
        copy_lib(&tmp.path().join(name()));
        let path = tmp.path().join(name());
        let error = load(path.to_str().unwrap(), Some("tree_sitter_nope"), &env).err().unwrap();
        assert_eq!(error.kind, ErrorKind::MissingSymbol);
        assert!(error.message.contains(&name()) && error.message.contains("tree_sitter_nope"));
    });
}

#[test]
fn path_no_symbol_for_unrelated_name() {
    lib_case!(tmp, env, {
        copy_lib(&tmp.path().join("unrelated.so"));
        let path = tmp.path().join("unrelated.so");
        let error = load(path.to_str().unwrap(), None, &env).err().unwrap();
        assert!(error.message.contains("pass a symbol"));
    });
}

#[test]
fn path_missing() {
    let (tmp, env) = scratch();
    let error = load(tmp.path().join("missing.so").to_str().unwrap(), None, &env).err().unwrap();
    assert_eq!(error.kind, ErrorKind::NotFound);
    assert!(error.message.contains("missing.so"));
}

#[test]
fn name_from_lib_dir() {
    lib_case!(tmp, env, {
        copy_lib(&tmp.path().join(name()));
        env.insert("TSSQL_LIB_DIR", tmp.path().to_str().unwrap().to_string());
        env.insert("TSSQL_OFFLINE", "1".to_string());
        assert!(parses(load("sqlite", None, &env).unwrap()));
    });
}

#[test]
fn name_from_cache() {
    lib_case!(_tmp, env, {
        copy_lib(&cache_dir(&lookup(&env)).join(name()));
        env.insert("TSSQL_OFFLINE", "1".to_string());
        assert!(parses(load("sqlite", None, &env).unwrap()));
    });
}

#[test]
fn lib_dir_wins_over_cache() {
    lib_case!(tmp, env, {
        let cached = cache_dir(&lookup(&env)).join(name());
        std::fs::create_dir_all(cached.parent().unwrap()).unwrap();
        std::fs::write(&cached, b"not a library").unwrap();
        copy_lib(&tmp.path().join(name()));
        env.insert("TSSQL_LIB_DIR", tmp.path().to_str().unwrap().to_string());
        env.insert("TSSQL_OFFLINE", "1".to_string());
        assert!(parses(load("sqlite", None, &env).unwrap()));
    });
}

#[test]
fn offline_not_found() {
    let (_tmp, mut env) = scratch();
    env.insert("TSSQL_OFFLINE", "1".to_string());
    let error = load("sqlite", None, &env).err().unwrap();
    assert_eq!(error.kind, ErrorKind::NotFound);
    for part in [name().as_str(), "TSSQL_LIB_DIR", "cache", "TSSQL_OFFLINE"] {
        assert!(error.message.contains(part), "{part} missing from {}", error.message);
    }
}

#[test]
fn not_found_lists_locations_in_order() {
    let (tmp, mut env) = scratch();
    env.insert("TSSQL_LIB_DIR", tmp.path().to_str().unwrap().to_string());
    env.insert("TSSQL_OFFLINE", "1".to_string());
    let message = load("sqlite", None, &env).err().unwrap().message;
    let at = |part: &str| message.find(part).unwrap_or_else(|| panic!("{part} missing from {message}"));
    assert!(at("TSSQL_LIB_DIR") < at("cache:") && at("cache:") < at("download"));
}

#[test]
fn unknown_dialect() {
    let (_tmp, env) = scratch();
    let error = load("nosuchdialect", None, &env).err().unwrap();
    assert_eq!(error.kind, ErrorKind::UnknownDialect);
    assert!(error.message.contains("postgres"));
}

#[test]
fn unsupported_platform() {
    let error = library_name("sqlite", "freebsd", "riscv64").err().unwrap();
    assert_eq!(error.kind, ErrorKind::UnsupportedPlatform);
    assert!(error.message.contains("freebsd/riscv64") && error.message.contains("supported"));
}

#[test]
fn not_a_library() {
    let (tmp, env) = scratch();
    let path = tmp.path().join("sqlite-garbage.so");
    std::fs::write(&path, b"not a library").unwrap();
    let error = load(path.to_str().unwrap(), None, &env).err().unwrap();
    assert_eq!(error.kind, ErrorKind::Open);
    assert!(error.message.contains("sqlite-garbage.so"));
}

#[test]
fn download_verifies_checksum() {
    lib_case!(_tmp, env, {
        let data = std::fs::read(lib().unwrap()).unwrap();
        let sums = format!("{}  {}\n", sha(&data), name()).into_bytes();
        env.insert("TSSQL_RELEASE_URL", serve(vec![(name(), data), ("SHA256SUMS".to_string(), sums)]));
        assert!(parses(load("sqlite", None, &env).unwrap()));
        assert!(cache_dir(&lookup(&env)).join(name()).exists(), "the verified download is cached");
    });
}

#[test]
fn download_checksum_mismatch() {
    lib_case!(_tmp, env, {
        let data = std::fs::read(lib().unwrap()).unwrap();
        let sums = format!("{}  {}\n", "0".repeat(64), name()).into_bytes();
        env.insert("TSSQL_RELEASE_URL", serve(vec![(name(), data), ("SHA256SUMS".to_string(), sums)]));
        let error = load("sqlite", None, &env).err().unwrap();
        assert_eq!(error.kind, ErrorKind::Checksum);
        assert!(error.message.contains("checksum mismatch"));
        assert!(!cache_dir(&lookup(&env)).join(name()).exists(), "a mismatching download is not cached");
    });
}

#[test]
fn local_files_are_not_checksummed() {
    lib_case!(tmp, env, {
        copy_lib(&tmp.path().join(name()));
        env.insert("TSSQL_LIB_DIR", tmp.path().to_str().unwrap().to_string());
        env.insert("TSSQL_OFFLINE", "1".to_string());
        // No SHA256SUMS anywhere: a local file loads without one.
        assert!(parses(load("sqlite", None, &env).unwrap()));
    });
}
