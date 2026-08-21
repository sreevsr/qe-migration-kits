---
name: migrate-cucumber-playwright
description: Translate one Cucumber+Java+Selenium unit (the abstraction layer, or one step-definition class) to playwright-bdd + TypeScript, preserving the extractor's pinned oracles. Use when translating a BDD migration pack.
---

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
- **Step binding:** the pack's table gives the exact step text and the Java method. Java regex →
  cucumber-expression: `@When("^he searches for \"([^\"]*)\"$")` → `When("he searches for {string}", ...)`;
  capture groups → `{string}` / `{int}`. `@And`/`@But` do not exist in code — use the keyword the
  binder recorded (Given/When/Then).
- **Import Given/When/Then from `../fixtures`**, never from `@playwright/test` directly — they must
  come from `createBdd(test)` so the fixtures are injected.
- **DI → fixtures (built once in pack 00):** step classes lose their constructors entirely.
  `TestContext`/`PageObjectManager.getX()` → a named fixture per page object; `ScenarioContext` → a
  `scenarioContext` fixture; `DriverFactory.getDriver()` / `new XxxPage(driver)` → a page-object
  fixture over the built-in `page`. A step receives what it names:
  `When("...", async ({ demoPage }, arg) => {...})`. Code calling `getDriver().foo()` directly → `page.foo()`.
- **Hooks:** driver-lifecycle hooks (`@Before initDriver`, `@After quitDriver`) are **DELETED** —
  Playwright owns the browser. A screenshot-on-failure `@After` is **DELETED** — set
  `screenshot: 'only-on-failure'` in `playwright.config.ts`. Only genuine setup/teardown survives.
- **Page objects:** one TS class per Java page object, same class/method names.
  `constructor(private page: Page) {}`; UI methods `async`. No `PageFactory`.
- **Locators:** `By.id("x")`→`page.locator("#x")`; `By.name("x")`→`page.locator("[name='x']")`; `By.cssSelector`→`page.locator(css)`;
  `By.xpath`→`page.locator("xpath=...")`; custom locator wrappers → resolve to the raw selector.
- **Waits — DELETE, don't port:** remove `WebDriverWait`, `wait.until`, `Thread.sleep`, and
  retry/stale-element loops. Playwright auto-waits. Keep an `await expect(...).toBeVisible()` only
  where it was an actual assertion. `waitForUrlContains("/x")`→`await expect(page).toHaveURL(/x/)` (only if it was asserting).
- **Actions:** `click()`→`click()`; `sendKeys`/`clear()+sendKeys`→`fill()`; `getText()`→`innerText()`;
  `driver.get`/`navigate().to`→`page.goto(url)`; `Select.selectByVisibleText`→`selectOption({label})`.
- **Shadow DOM:** a Selenium `executeScript("return arguments[0].shadowRoot")` hop followed by
  `findElement` collapses to a plain nested locator — `host.locator(css)`. Playwright's engine
  pierces OPEN shadow roots for CSS selectors natively. Do not port the JS hop, and do not reach for
  `evaluateHandle`. A CLOSED shadow root is not reachable by either tool: if the source used one, say
  so as a finding rather than inventing a workaround. XPath does NOT pierce shadow roots — an
  `By.xpath` aimed inside one must become CSS.
- **Frames and windows:** `<frameset>`/`<frame>` is NOT `<iframe>` — keep frame selectors
  tag-agnostic (`[name='source']`, never `iframe[name='source']`), because a legacy frameset page
  matches zero iframes. `driver.switchTo().frame(x)` has no Playwright equivalent as *state*:
  Playwright has no implicit frame context, so a page object that relied on switchTo must track the
  current `FrameLocator` explicitly (`frameLocator(sel)`, cleared on navigation) — or the frame
  switch must be inlined at each use. Window handles map the same way: `getWindowHandles()` polling
  becomes `context.pages()` plus `context.waitForEvent("page")` for a tab that has not opened yet,
  and the "active window" becomes an explicit field.
- **Actionability failures (`intercepts pointer events`, `element is not visible`, timeouts on
  click/hover):** translate FAITHFULLY FIRST — never pre-emptively add `{ force: true }`. When the
  run fails, read the Playwright call log. If it says another element intercepts pointer events AND
  the source used an API that does no hit-testing (`Actions.moveToElement`, `Actions.click`,
  `executeScript("arguments[0].click()")`), then Playwright is enforcing a precondition Selenium
  never had, and `{ force: true }` (or `.evaluate(el => el.click())` for a JS click) restores the
  source's semantics. Record it as a HARD-STOP 3 interaction fix. If the source used an ordinary
  `element.click()`, do NOT force it: Selenium would have failed too, and forcing hides a real defect.
- **Strict-mode violations (`resolved to N elements`):** find out WHY the source matched one element
  and the translation matches several, and encode that difference. Do NOT append `.first()` — it
  picks whichever element happens to come first in DOM order and the test then passes for the wrong
  reason. Common cause: `By.linkText`/`By.partialLinkText` match on VISIBLE TEXT, whereas
  `getByRole('link', { name })` matches on ACCESSIBLE NAME, so an image link and a text link sharing
  an accessible name both match. Use a text-based selector (`a:text-is("…")`, or an XPath on text)
  to reproduce the source's semantics.
- **Native dialogs:** Selenium's `driver.switchTo().alert()` is a POLL — the dialog is already open
  and you accept or dismiss it afterwards. Playwright's `page.on("dialog", …)` is a HANDLER that must
  be registered BEFORE the action that triggers it, and an unhandled dialog is auto-dismissed, so a
  faithful translation registers the handler first and then performs the click. Assert on
  `dialog.message()` where the source asserted on `alert.getText()`; the assertion itself is
  unchanged.
- **Spreadsheet and CSV test data:** SheetJS is CommonJS — under ESM (`"type": "module"`) use
  `import XLSX from "xlsx"`, not `import * as XLSX`, or every call is `undefined at runtime`.
  Read the workbook the source actually ships; do not regenerate or "clean" it — it is evidence of
  what the suite tested. If a spec-compliant reader sees zero worksheets in a workbook Apache POI
  read happily, suspect ZIP entry names stored with backslashes (POI tolerates it; OOXML requires
  forward slashes) and normalise ON READ.
- **Assertions — preserve every oracle in the pack:** `assertEquals(a,"t")`→`expect(a).toBe("t")`
  or `toHaveText`; `assertTrue(x.contains(y))`→`expect(x).toContain(y)`/`toContainText`;
  `assertEquals(list,exp)`→`toEqual`; `assertTrue(cond)`→`expect(cond).toBeTruthy()`. **MUST-PIN oracles are non-negotiable** — every one must
  appear or the gate BLOCKs. **Computed oracles must be re-derived in TS** (build the expected value
  the same way; never freeze a computation to a literal). Preserve exact characters (e.g. curly
  quotes `“ ”`) — the live app may match on them.
  TestNG `assertEquals(actual, expected[, message])` — the message is the LAST arg, don't mistake it for the expected value.
- **Params are feature data:** a step's params come from the `.feature` (step text, an Examples row,
  or a DataTable). That is why an oracle compared against one is a MUST-PIN. Keep the comparison.
- **DEAD methods:** if the pack lists methods under "DEAD methods — DO NOT translate", skip them.
  The source block is the whole class; only the methods in the step table are live.
- **Test data files:** copy the source's data files (CSV/JSON/Excel/text) into a `test-data/`
  folder at the project root — alongside `features/` and `steps/`, never nested inside them —
  read by a path relative to the project root.
- **API-driven setup → Playwright request context:** RestAssured calls → `request.post(url, {form,
  headers})` via `APIRequestContext`; Jackson (de)serialize → plain JS/JSON; cookie injection →
  `context.addCookies(...)` before `page.goto`; keep distinct request contexts if the Java used
  distinct cookie jars. Keep the API calls as setup in a fixture or a `Before` hook from
  `createBdd`, mirroring the Cucumber `@Before` that ran them (never inline them into a step).
- **Secrets & config:** credentials, tokens, and base URLs come from `process.env.X` — NEVER
  write a secret into a committed file (`config.ts`, a step file, or `playwright.config.ts`). Add
  each key (no value) to `.env.example` (committed; `.env` holds the real values and is gitignored).
  A hard-coded fallback is allowed only for genuinely public values (e.g. a demo login's public
  username) — never a real credential.
- **Traceability — REQUIRED, exact format:** tag every step definition
  `// @source: <StepClass>.<method>` immediately above the `Given/When/Then` call. It must equal the
  oracle `id`. The gate matches `[\w.]+` — colons or spaces break it and the step reports as
  "no generated step definition".
- **TLS (conditional, reported):** add `ignoreHTTPSErrors: true` ONLY if the source relaxed cert
  validation. If the source verified certs, a TLS failure is a real finding — do not suppress it.
- **Do not:** edit a `.feature`; invent a step definition for an unbound step; invent assertions the
  pack doesn't list; drop a MUST-PIN; freeze a computed value; add sleeps.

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
