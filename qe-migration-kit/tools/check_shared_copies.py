#!/usr/bin/env python3
"""Shared-copy check. Run after ANY edit to a file listed below.

A few modules exist as byte-identical copies in both kits rather than one import. That is a
deliberate trade: the BDD slicer is invoked as a standalone script with no path to the TestNG kit,
so a runtime import would need plumbing that can break on a non-sibling install — while a silent
divergence between the two copies is exactly the failure this project has shipped most often (the
two agent manuals, the two drop-ins, the half-fixed twin).

So the copies are allowed, and drift is made impossible instead of unlikely.
"""
import sys

PAIRS = [
    ("qe-migration-kit/tools/prepare/batch-scope.mjs",
     "qe-bdd-migration-kit/tools/prepare/batch-scope.mjs"),
]

bad = 0
for a, b in PAIRS:
    try:
        ta, tb = open(a, encoding="utf-8").read(), open(b, encoding="utf-8").read()
    except FileNotFoundError as e:
        print(f"  MISSING: {e.filename}")
        bad += 1
        continue
    if ta != tb:
        print(f"  DRIFT: {a} and {b} differ. They must be byte-identical —")
        print(f"         copy the intended one over the other and re-run.")
        bad += 1

print("  shared copies: CLEAN — every duplicated module is byte-identical" if not bad
      else f"  {bad} problem(s)")
sys.exit(1 if bad else 0)
