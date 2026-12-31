# Repo instructions

## Living documents

`PRD.md`, `README.md`, `CHANGELOG.md`, and the release notes page are living documents. Keep them current
**in the same commit or PR as the code change**, not as a later cleanup:

- **PRD.md**: update it when a goal, requirement, or product decision changes, or when the user makes a decision
  in conversation. Add a row to the decisions log with the date and the *why*. Keep the roadmap in sync with
  GitHub issues, and bump the "Last updated for" version on release.
- **README.md**: update it when user-visible behavior, shortcuts, setup, ports, project layout, or known
  limitations change.
- **CHANGELOG.md**: add every user-visible change under the version being released, following
  Keep a Changelog. Never release without an entry.
- **Release notes** (`app/templates/pages/release-notes.html`): add a section, in plain words for players, when a
  release gives them something new. Fixes and internal changes stay in the changelog.

Before tagging a release, check all of these documents against what shipped.

## Workflow

- Module map: `README.md` → "Project layout" says what every file does. Read it before opening source files.
- Pushing a `vX.Y.Z` tag deploys to characterflow.app. Push `main`, wait for CI to pass, then ask before tagging.
- Small commits. Track follow-up work as GitHub issues (`gh issue create`).
- Tests are required: `uv run pytest` (API and Playwright e2e) and `npm test` (pure JS). Both must pass before a
  commit.
- Boring technology: Flask, sqlite3, vanilla ES modules, and SVG. No frontend build step.
- Docker serves on host port 5050 (`compose.yaml`). Confirm any new port is free before using it.
- `Meren abilities.pdf` is a local reference mock-up and is never committed.

## Agent skills

### Issue tracker

GitHub Issues on `pberry/character-flow`, through the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root, plus the PRD decisions log until ADRs arrive. See `docs/agents/domain.md`.
