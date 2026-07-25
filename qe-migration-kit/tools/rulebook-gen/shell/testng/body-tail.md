
## If the engagement is batched
The packs in `migration-packs/` ARE the batch — translate all of them, nothing else. Classes not in
this batch have no pack on purpose (deferred or skipped); that is not an omission to correct. Do not
go looking in the source repo for tests without packs.

## After writing a spec
Run the parity gate (deterministic, 0 tokens). If it reports BLOCK on your spec, a must-pin was
lost — fix that specific oracle. If NEEDS-HUMAN, review the line (often a cross-language matcher
gap on correct code) but keep going. Then `tsc --noEmit` and `playwright test` are the runtime
authority.
