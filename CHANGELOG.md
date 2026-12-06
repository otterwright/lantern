# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [1.1.0] - 2026-12-06

### Added
- Keyword search without AI: a Keywords form on the Search page (titles, locations, remote, exclusions, companies, salary, seniority) builds the criteria directly, and results are ranked locally.
- A **Use Claude** setting (auto, on, off). With it off, no data goes to Claude Code.
- Five board types: Gem, Pinpoint, Manatal, Homerun and Oracle Recruiting Cloud.
- Board discovery now also finds Gem, Pinpoint, Manatal, Homerun, BambooHR, Workday and Oracle boards, refreshed from the latest Common Crawl.
- Per-phase timings for each scan in the server log.

### Changed
- Searches are about twice as fast: a fresh live fetch went from 76 s to 36 s. More boards fetch at once, Workday pages and aggregator keywords load in parallel, duplicate checks are cheaper, and grading runs three batches at a time.

### Fixed
- README no longer says no data leaves your laptop; it names what goes to Claude Code.
- The embedding model is ~23 MB everywhere (the README and Settings said ~25 MB).

## [1.0.0] - 2026-11-21

First public release.

### Added
- Query-driven search over ~460 company boards and keyword aggregators.
- Two-tier filtering (deterministic L1, Claude L2) with semantic rescue.
- Local web UI.

### Changed
- Runs on Node 22+ and npm (was Bun).
- Upgraded to zod 4 and transformers.js 4.3.

### Fixed
- Embeddings failing in the server.
- Remote listings restricted to other countries slipping past the location filter.

### Removed
- 10 dead boards.
- The Muse is off by default (Cloudflare 403).
