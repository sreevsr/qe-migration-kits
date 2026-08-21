# QE Migration Kits

Two migration kits that turn a Java + Selenium test suite into a working Playwright +
TypeScript one — and **prove, mechanically, that no test quietly lost what it was
checking.** One kit handles TestNG suites, the other Cucumber/BDD suites. They share a
single engine.

- **`qe-migration-kit/`** — Java + Selenium + **TestNG** → Playwright + TypeScript.
  This is the primary kit. It holds the shared engine (the extractor and the gate) and
  `init.mjs`, the single entry point for **both** kits. See its
  [README](qe-migration-kit/README.md).
- **`qe-bdd-migration-kit/`** — **Cucumber** + Selenium/Java → playwright-bdd + TypeScript.
  The sibling kit. It borrows the TestNG kit's extractor and gate and adds only the pieces
  Cucumber needs (feature-parser, step-binder, DI resolver). See its
  [README](qe-bdd-migration-kit/README.md).

## The one rule that matters

**The BDD kit is not standalone — it requires the TestNG kit present as a sibling.** Keep
both folders side by side with these exact names (`qe-migration-kit` and
`qe-bdd-migration-kit`). `init.mjs` auto-resolves the BDD kit by looking for a sibling
folder of that name, so a rename or a move breaks that wiring. There is no equivalent the
other way round: the TestNG kit runs perfectly well alone.

## How they work (in three lines)

About 90% of a migration is mechanical — find the tests, list what each one checks, work
out which checks are load-bearing (a **must-pin**), slice the work, verify the result.
Deterministic tools do all of that, for zero AI cost and with the same answer every time.
The agent only rewrites Java into TypeScript, one small pack at a time, against a fixed
rulebook. Then a deterministic **gate** re-reads both sides and confirms every check
survived. The agent never decides *what* to test — only *how to say it in TypeScript*.

You're done when three numbers line up: **must-pin recovery X/X**, **0 BLOCK**, and a
**green** Playwright run.

## Getting started

Everything runs through one command in the TestNG kit:

```
node qe-migration-kit/tools/orchestrator/init.mjs --suite "C:\path\to\your-suite" --editor claude
```

`init` detects whether the suite is TestNG or BDD, wires up the right kit, scaffolds the
Playwright project, and writes a `migration.json` the tools read — so the agent's whole
job becomes the prompt *"Migrate the suite."*

**Pick your agent with `--editor`** — it decides which instruction file lands in the
migration folder, and they are not interchangeable:

| Agent | Flag | What init drops in |
|---|---|---|
| Claude Code | `--editor claude` | `CLAUDE.md` + `.claude/skills/` (two files: manual + translation contract) |
| Cursor | `--editor cursor` | `.cursor/rules` (one file — manual and contract merged) |
| GitHub Copilot | `--editor copilot` | `.github/copilot-instructions.md` (one file — manual and contract merged) |

Claude Code reads two files; Cursor and Copilot read one, so their drop-ins carry both
halves merged. Other useful flags: `--into <dir>` puts the migration somewhere other than
`<suite>-migration` (use it to keep a second engagement on the same suite separate), and
`--no-scaffold` skips the npm install if you want to wire the Playwright project yourself.
`--help` lists them all.

Then open the migration folder in that agent and say **"Migrate the suite."**

Or, for anything bigger than a sitting's worth of review, **"Migrate the suite in batches of
5 features."** Each batch is migrated, gated and run, and then **the run stops and asks you**
before the next one — and the next batch is refused by the tool until your answer is on disk,
so the pause is a mechanism rather than something the agent has to remember. Say *"approved"*
for one batch, *"approve the next 10"* for a session's worth, or *"approve the rest"* to run
to the end. Stop mid-engagement and the ledger holds the resume point: open a fresh session
next week, say the same sentence, and it picks up where it left off — at whatever batch size
you ask for this time.

Each kit's README has the full walkthrough, including every situation you are likely to hit
(**Step 3b — One go, or in batches?**).

Full walkthroughs, batching, the four hard-stops, and the honest limitations are in each
kit's README.

## Prerequisites

- **JDK 21 + Maven** — the extractor is Java and needs Maven to resolve your suite's classpath.
- **Node 22.15+** — everything else runs on Node (22.15+ enables the corporate-CA retry).
- **A coding agent** — Claude Code, Cursor, or GitHub Copilot, in agent mode.

After installing anything, open a fresh terminal so the PATH change is picked up.

## The agent rulebooks are GENERATED — do not hand-edit them

Each kit's agent rulebook trio — `agent/.claude/skills/*/SKILL.md`, `agent/.github/copilot-instructions.md`,
and `agent/.cursor/rules` — is **generated** from a single tagged source in
`qe-migration-kit/tools/rulebook-gen/`. Editing a rulebook directly will be reverted the next time
anyone regenerates, and is blocked by the guard below.

To change the rules: edit `tools/rulebook-gen/rules/rules.md` (shared rule pool, with `testng`/`bdd`
variants) and/or `tools/rulebook-gen/manifests/<kit>.txt`, then regenerate:

```
node qe-migration-kit/tools/rulebook-gen/gen.mjs generate testng
node qe-migration-kit/tools/rulebook-gen/gen.mjs generate bdd
```

Editing a kit's `agent/CLAUDE.md` **also** requires regenerating that kit — the copilot/cursor
rulebooks embed `CLAUDE.md` verbatim. Verify sync at any time with `gen.mjs check testng` / `check bdd`.

### Enforcement (contributors only)

If you edit the rules and commit them, a set of guards keeps the generated rulebooks and the agent
manuals honest. A local pre-commit hook and a CI job (`.github/workflows/rulebook-check.yml`) run
all of them and fail on any drift:

| Check | What it catches |
|---|---|
| `gen.mjs check testng` / `check bdd` | a generated rulebook hand-edited or left un-regenerated |
| `check_dropins.py` | a Cursor/Copilot drop-in missing the translation contract half |
| `check_manual_flags.py` | a manual naming a `--flag` no tool reads, or an `exit N` no orchestrator emits |
| `check_shared_copies.py` | the two copies of a shared module drifting apart |
| `node --check` | any orchestrator or shared module that no longer parses |

These exist because every defect this project has shipped was a value computed correctly and
*documented* wrongly — nothing crashed, everything looked green. Install the hook once per clone:

```
git config core.hooksPath tools/hooks
```

Just running migrations from a download? You don't need any of this — the rulebooks in the repo are
already generated and correct; the guards are only for people changing the rules.

## Repository layout

```
qe-migration-kits/
├── README.md              ← you are here
├── .github/workflows/     ← CI: rulebook-check (generated rulebooks stay in sync with source)
├── tools/hooks/           ← pre-commit guard (wire with: git config core.hooksPath tools/hooks)
├── qe-migration-kit/      ← TestNG kit — shared engine + init.mjs + rulebook-gen live here
└── qe-bdd-migration-kit/  ← BDD kit — borrows the engine; needs the sibling above
```