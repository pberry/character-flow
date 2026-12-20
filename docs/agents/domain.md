# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`GLOSSARY.md`** at the repo root.
- **`docs/adr/`**: read ADRs that touch the area you're about to work in.
- **`PRD.md` → _Decisions log_**: read the rows that touch the area you're about to work in. Until the project nears
  2.0 and introduces ADRs, this log is where product and technical decisions are recorded, each with its date and
  why.

If any of these files don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily when terms or decisions actually get resolved.

## File structure

This is a single-context repo:

```
/
├── GLOSSARY.md
├── PRD.md          ← decisions log (until ADRs)
├── docs/adr/
│   └── 0001-....md
└── app/
```

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `GLOSSARY.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag decision conflicts

If your output contradicts an existing ADR or a row in the PRD decisions log, surface it explicitly rather than silently overriding:

> _Contradicts the 2026-10-21 decision (portrait keeps the canvas width), but worth reopening because…_
