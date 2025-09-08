# Changelog

## [1.5.0] - 2025-09-08

### ✨ Major Features
- Bright Data–powered website ingestion (sitemap + BFS) from a single root URL
- Optional Web Unlocker API support (token + zone) and proxy fallback
- “Official Website” tab in setup UI: paste docs URL and index entire site

### 🔧 Improvements
- Dynamic Progress UI: shows actual repo count and products from metadata/DB
- New `mongodb-fetch-full-context` tool in MCP manifest; schemas synced to server
- Minimal `embedocs-status` CLI and MCP status tool for health checks
- Version alignment and repo/homepage links fixed

### 🧱 Internals
- Added `src/webcrawl/brightdata.ts` (discovery, fetch, extraction)
- Indexer routes `type: 'website'` sources through website pipeline
- Coordinator + server APIs for testing Voyage, MongoDB, Bright Data

### 🛡️ Safety
- `.env` stays local (gitignored); `files` exclude sensitive files from npm
- `.repos/` metadata gitignored; no default repos hardcoded

### 🧪 Tests
- Chunker tests mock axios to avoid network; stable CI

### ⚠️ Notes
- First website run may take time while search indexes confirm READY
- Use API token + zone (preferred) or proxy creds in the UI (Step 1)

## [1.4.0] - 2025-08-21

### 🚨 BREAKING CHANGE
- **Removed all hardcoded repositories** - The system no longer includes any pre-configured repositories
- Users now have complete control over what gets indexed

### ✨ Features
- **User-controlled repository management** - All repositories must be explicitly added by users
- **Metadata-based system** - Repositories stored in `.repos/metadata.json`
- **Web UI saves metadata** - Selected repositories automatically saved for CLI access
- **Helpful empty state messages** - Clear instructions when no repositories configured

### 🔧 Technical Changes
- Modified `getRepositories()` to read from `.repos/metadata.json` instead of hardcoded config
- Web Coordinator now saves repository metadata when indexing
- Config repositories array is now empty by default
- CLI commands read from user-defined metadata

### 📝 Documentation
- Updated README to reflect new repository management system
- Added clear instructions for adding repositories
- Removed outdated indexing command examples
- Added troubleshooting for "No repositories configured" message

### 🔒 Security
- Users can now safely index private repositories without mixing with public defaults
- Complete control over what documentation gets indexed

## [1.3.5] - Previous
- Token limit handling improvements
- Character-level splitting for edge cases
- Network resilience for API errors
- Empty array bug fixes
