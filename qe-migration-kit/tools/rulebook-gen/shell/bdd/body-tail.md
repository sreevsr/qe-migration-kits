
## Shape of a generated step file
```ts
import { Given, When, Then } from "../fixtures";
import { expect } from "@playwright/test";

// @source: FrameWindowSteps.validateNewTabUrl
Then("New tab should open with URL {string}", async ({ demoPage }, expectedUrl: string) => {
  const actualUrl = await demoPage.getCurrentUrl();
  expect(actualUrl).toContain(expectedUrl);      // MUST-PIN [external] — from the .feature
});
```

## If the engagement is batched
The packs in `migration-packs/` ARE the batch — translate all of them, nothing else. A step class
with no pack needs nothing from you this batch; that is not an omission to correct, and you must not
go hunting in the source for step classes without packs.

A pack headed **"(EXTEND an existing step file)"** means an earlier batch already migrated some
methods of that class — one step class commonly serves several features with different method
subsets. **ADD the step definitions in this pack to the existing file. Do NOT rewrite it, and do NOT
touch the definitions already there**: earlier features depend on them, and the gate re-verifies them
on every batch, so breaking one is a BLOCK on work that was already green.

Pack 00 (page objects + `fixtures.ts`) is migrated ONCE, on the first batch. On later batches it is
headed "ALREADY MIGRATED — reference only": do not re-translate it. Regenerating it would rewrite
files every earlier step file depends on.

## After writing a pack
Run the shared gate in BDD mode (deterministic, 0 tokens):
`node <TESTNG_KIT>/tools/gate/parity_check_ast.mjs --oracles <WORK>/oracles.json --generated <PW> --bdd`
BLOCK on your file = a must-pin was lost; fix that specific oracle, don't regenerate. Then
`npx bddgen` → `npx tsc --noEmit` → `npx playwright test` are the runtime authority.
