#!/usr/bin/env python3
"""Harvest check. Run against a finished engagement's work/fixes.json:

    python qe-migration-kit/tools/check_fix_harvest.py <work-dir> [<work-dir> ...]

The kit's cost story is that a recurring fix becomes a RULE, so the next suite hits it pre-solved
instead of paying an agent to rediscover it. That only stays true if someone actually harvests. This
turns "we should fold recurring fixes into the rulebook" from an intention into a check you can run
after every engagement.

It classifies each recorded fix against the known rule signatures and reports:
  - fixes COVERED by an existing rule  -> the rulebook is doing its job; no action
  - fixes NOT covered                  -> candidates. Two or more engagements showing the same
                                          uncovered signature is the trigger to write a rule.

It never fails a build. It is a prompt for judgement, not a gate: one instance of something is an
incident, and turning every incident into a rule is how a rulebook becomes noise nobody reads.
"""
import json, os, re, sys

# signature -> the rule id in tools/rulebook-gen/rules/rules.md that already covers it
KNOWN = {
    r"force:\s*true|intercepts pointer|pointer[- ]interception|moveToElement": "actionability",
    r"strict mode|resolved to \d+ element|\.first\(\)|linkText": "strict-mode",
    r"frameset|frameLocator|switchTo\(\)\.frame|waitForEvent\(\"page\"\)|getWindowHandles": "frames-windows",
    r"shadowRoot|shadow[- ]dom": "shadow-dom",
    r"XLSX|SheetJS|xlsx|worksheet": "data-files",
    r"dialog|alert\(\)|confirm\(\)": "dialogs",
    r"WebDriverWait|Thread\.sleep|wait\.until": "waits",
}

def classify(text):
    for pat, rule in KNOWN.items():
        if re.search(pat, text, re.I):
            return rule
    return None

covered, candidates = {}, []
for d in sys.argv[1:] or ["."]:
    p = os.path.join(d, "fixes.json")
    try:
        fixes = json.load(open(p, encoding="utf-8"))
    except Exception as e:
        print(f"  (skipped {p}: {e})")
        continue
    for f in fixes or []:
        blob = " ".join(str(f.get(k, "")) for k in ("change", "cause", "evidence"))
        rule = classify(blob)
        if rule:
            covered.setdefault(rule, 0)
            covered[rule] += 1
        else:
            candidates.append((d, f.get("change", "?"), f.get("cause", "?")[:120]))

if covered:
    print("  Covered by an existing rule (the rulebook pre-solved these):")
    for r, n in sorted(covered.items()):
        print(f"    {n:>3} x  {r}")
if candidates:
    print("\n  NOT covered by any rule — harvest candidates:")
    for d, change, cause in candidates:
        print(f"    - {change}\n        cause: {cause}\n        from:  {d}")
    print("\n  Two or more engagements showing the SAME signature is the trigger to add a rule to")
    print("  tools/rulebook-gen/rules/rules.md and both manifests, then regenerate. One instance is")
    print("  an incident, not a pattern — a rulebook that grows on every incident becomes noise.")
if not covered and not candidates:
    print("  No fixes recorded — nothing to harvest.")
