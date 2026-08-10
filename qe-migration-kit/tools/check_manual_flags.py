#!/usr/bin/env python3
"""Manual-vs-tool check. Run after ANY edit to a manual, a drop-in, or an orchestrator.

Every defect this project has shipped was a value computed correctly and DOCUMENTED wrongly: a
per-pack gate command missing --scope, a --generated pointing one directory too deep, a manual
naming a flag no tool accepts. Nothing crashes; everything looks green. So the manuals get checked
mechanically, exactly like the code.

Two assertions:
  1. every `--flag` a manual tells the agent to pass is a flag some tool actually reads
  2. every `exit NN` a manual names is a code some orchestrator actually emits
"""
import glob, re, sys

KITS = {
    "qe-migration-kit": ["qe-migration-kit/tools/**/*.mjs"],
    "qe-bdd-migration-kit": ["qe-bdd-migration-kit/tools/**/*.mjs", "qe-migration-kit/tools/**/*.mjs"],
}
MANUALS = ["{kit}/agent/CLAUDE.md", "{kit}/agent/.github/copilot-instructions.md",
           "{kit}/agent/.cursor/rules", "{kit}/agent/.claude/skills/*/SKILL.md", "{kit}/README.md"]

# Flags that belong to third-party tools the manuals legitimately invoke (npm, npx, tsc, git, java).
FOREIGN = {"--noEmit", "--save-dev", "-D", "--version", "--help", "--reporter", "--headed", "--ui",
           "--project", "--grep", "--workers", "--depth", "--global", "--use-system-ca", "--jar"}

bad = 0
for kit, srcglobs in KITS.items():
    src = ""
    for g in srcglobs:
        for f in glob.glob(g, recursive=True):
            src += open(f, encoding="utf-8").read()
    known_flags = set(re.findall(r'"(--[a-z0-9-]+)"', src)) | set(re.findall(r"'(--[a-z0-9-]+)'", src))
    known_exits = set(re.findall(r'process\.exit\((\d+)\)', src)) | set(re.findall(r'stopGate\((\d+)', src)) \
                | set(re.findall(r'stop\((\d+)', src))

    for pat in MANUALS:
        for man in glob.glob(pat.format(kit=kit)):
            text = open(man, encoding="utf-8").read()
            # Flags only from lines that actually invoke one of OUR tools, so prose like
            # "--force-batch is recorded" in a sentence isn't double-counted as an invocation.
            for line in text.splitlines():
                if not re.search(r'(orchestrate\w*\.mjs|prepare_\w+\.mjs|parity_check_ast\.mjs|init\.mjs|gen\.mjs)', line):
                    continue
                for flag in re.findall(r'(--[a-z0-9-]+)', line):
                    if flag in FOREIGN or flag in known_flags:
                        continue
                    print(f"  BAD FLAG: {man}: {flag!r} is passed to a kit tool but no tool reads it")
                    bad += 1
            for code in set(re.findall(r'exit (\d+)', text)):
                if code not in known_exits:
                    print(f"  BAD EXIT: {man}: names 'exit {code}' but no orchestrator emits it")
                    bad += 1

print("  manuals: CLEAN — every documented flag and exit code exists" if not bad else f"  {bad} problem(s)")
sys.exit(1 if bad else 0)
