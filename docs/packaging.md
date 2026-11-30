---
title: Packaging and size limits
---

# Packaging and size limits

Every dialect ships a generated parser, and generated parsers grow faster than the grammar behind
them. The repository commits only the brotli-compressed blobs (`parser.c.br`, `node-types.json.br`);
the packages inflate them at build time. CI enforces a size budget so that a grammar that outgrows a
registry fails a pull request instead of a release.

## Registry limits

Last checked 2026-11-30. Re-check the source before relying on a number.

| Registry | Limit | Applies to | Source |
| --- | --- | --- | --- |
| crates.io | 10 MB per `.crate` | the compressed crate | [Cargo book, publishing](https://doc.rust-lang.org/cargo/reference/publishing.html) |
| PyPI | 100 MB per file (default) | each sdist and wheel | not re-verified here; see [PyPI help](https://pypi.org/help/) |
| npm | no hard limit we are near | the tarball | not re-verified here |
| Go, Swift | none, but consumers fetch the repository at a tag | the whole repository | see issue #32 |

## Budgets enforced in CI

`tools/size-budget.json` holds the budgets and `scripts/check-sizes.js` checks them:

| Check | Budget | Where it runs |
| --- | --- | --- |
| compressed blobs of one grammar | 3 MiB | every grammar job in `ci.yml` |
| `.crate` | 9 MiB | `publish.yml`, before `cargo publish` |
| npm tarball | 40 MiB | `publish.yml`, before `npm publish` |
| sdist, each wheel | 50 MiB | `publish.yml`, before the PyPI upload |

```bash
node scripts/check-sizes.js blobs            # every grammar
node scripts/check-sizes.js blobs snowflake  # one grammar
node scripts/check-sizes.js crate target/package/*.crate
```

When a check fails, find the rules that blow up the parse table with `tools/perf/glr_scan.py`
(large `choice` dispatch lists, `repeat` of optional clauses) before raising a budget.
