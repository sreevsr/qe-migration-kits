# Translate Cucumber/Java/Selenium → playwright-bdd/TypeScript

You are translating ONE sliced pack (the abstraction layer + fixtures, or one step-definition class).
The deterministic tools already did the thinking: the `.feature` files are copied, the Gherkin↔method
bindings are resolved, the oracles are pinned, the dead glue is excluded. Your job is a faithful
translation — not to re-derive what to test.

## The one thing that is NOT your job
**Never write or edit Gherkin.** The `.feature` files are already in `<PW>/features`, copied verbatim
(0 tokens). Your step definitions must keep MATCHING their step text. If a step text seems wrong,
that is a finding for the human, not something to "fix" by editing the feature.

## Rules (the translation contract)
