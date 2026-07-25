# Rule pool — the single source of truth for both kits' translation rulebooks

Each rule is a block opened by `<!-- rule: <id> -->`. A rule carries one or more bodies:
a `<!-- variant: testng -->` and/or `<!-- variant: bdd -->` clause (a rule with a single
unlabelled body applies to every kit). `gen.mjs` emits, for a given kit, that kit's variant —
so a rule shared by both kits is written ONCE here and can never drift between them again.

`<!-- rationale: … -->` is human-only. It carries the "why" migrated out of the two
helper contracts; it is NEVER emitted into a rulebook. Keep it — it is why the rule reads the
way it does, and the condensed rule body alone does not preserve it.

Manifests (`manifests/<kit>.txt`) pick which rules a kit uses and in what order. A rule listed
in both manifests is genuinely shared. Body bytes below are lifted verbatim from the CURRENT
committed rulebooks so regeneration is byte-for-byte identical.

---

<!-- rule: structure -->
<!-- variant: testng -->
- **Structure:** one TS page-object class per Java page object; keep the same class and method
  names so specs and the parity gate line up. Constructor `constructor(private page: Page) {}`.
  Fluent `return this` stays; page-transition methods return the migrated page object; UI methods `async`.
<!-- variant: bdd -->
- **Page objects:** one TS class per Java page object, same class/method names.
  `constructor(private page: Page) {}`; UI methods `async`. No `PageFactory`.
<!-- rationale:
Contract §1. The class/method names are not cosmetic: the parity gate maps generated specs back
to extracted oracles by name, so a rename silently breaks the gate's ability to score the spec.
Fluent methods that returned `this` keep returning `this`; methods that returned another page
object return the migrated page object. In the BDD kit the page object carries no constructor DI
(no PageFactory) because construction moves into a fixture — see [[di-fixtures]].
-->

<!-- rule: locators -->
- **Locators:** `By.id("x")`→`page.locator("#x")`; `By.name("x")`→`page.locator("[name='x']")`; `By.cssSelector`→`page.locator(css)`;
  `By.xpath`→`page.locator("xpath=...")`; custom locator wrappers → resolve to the raw selector.
<!-- rationale:
Contract §2. `By.name("x")` maps to the attribute selector `[name='x']`, not to any Playwright
name API. A custom `LocatorUtil.by(...)` wrapper must be resolved to the underlying selector
before translation — the wrapper itself does not survive. ONE shared body for both kits now — the
BDD rulebook historically dropped the `By.name` line; that drift is closed by unifying to this body.
-->

<!-- rule: waits -->
- **Waits — DELETE, don't port:** remove `WebDriverWait`, `wait.until`, `Thread.sleep`, and
  retry/stale-element loops. Playwright auto-waits. Keep an `await expect(...).toBeVisible()` only
  where it was an actual assertion. `waitForUrlContains("/x")`→`await expect(page).toHaveURL(/x/)` (only if it was asserting).
<!-- rationale:
Contract §3. Playwright auto-waits, so explicit waits and retry/`Thread.sleep` loops are deleted,
not translated — porting them reintroduces the flakiness the migration removes. A `toBeVisible()`
survives ONLY where it was a genuine assertion, not where it was a wait dressed up as one.
`waitForUrlContains("/x")` becomes `await expect(page).toHaveURL(/x/)` only if it was asserting
the URL. ONE shared body now — the BDD rulebook historically dropped the `toHaveURL` mapping;
unifying to this body closes that drift.
-->

<!-- rule: actions -->
<!-- variant: testng -->
- **Actions:** `click()`→`click()`; `sendKeys`/`clear()+sendKeys`→`fill()`; `getText()`→
  `innerText()`; `driver.get`/`load()`→`page.goto(url)`; `Select.selectByVisibleText`→
  `selectOption({label})`.
<!-- variant: bdd -->
- **Actions:** `click()`→`click()`; `sendKeys`/`clear()+sendKeys`→`fill()`; `getText()`→`innerText()`;
  `driver.get`/`navigate().to`→`page.goto(url)`; `Select.selectByVisibleText`→`selectOption({label})`.
<!-- rationale:
Contract §4. Direct action mappings. `fill()` replaces `sendKeys` and the `clear()+sendKeys`
idiom (it clears first). `getText()` maps to `innerText()`. Navigation (`driver.get`,
`navigate().to`, `load()`) maps to `page.goto(url)`.
-->

<!-- rule: assertions -->
- **Assertions — preserve every oracle in the pack:** `assertEquals(a,"t")`→`expect(a).toBe("t")`
  or `toHaveText`; `assertTrue(x.contains(y))`→`expect(x).toContain(y)`/`toContainText`;
  `assertEquals(list,exp)`→`toEqual`; `assertTrue(cond)`→`expect(cond).toBeTruthy()`. **MUST-PIN oracles are non-negotiable** — every one must
  appear or the gate BLOCKs. **Computed oracles must be re-derived in TS** (build the expected value
  the same way; never freeze a computation to a literal). Preserve exact characters (e.g. curly
  quotes `“ ”`) — the live app may match on them.
<!-- rationale:
Contract §5. Map assertions by intent; every MUST-PIN oracle must appear or the gate BLOCKs.
A `computed` oracle (`"Search results: " + searchFor`, `subtotal.add(tax)`) MUST be re-derived
in TS the same way — a frozen numeric/string literal in place of the computation is the "frozen
literal" the gate rejects. Exact characters (curly quotes) are preserved because the live app may
match on them; normalising them changes what the assertion tests. The bare `assertTrue(cond)` →
`expect(cond).toBeTruthy()` case is included — the BDD rulebook historically dropped it; unifying
to this ONE shared body closes that drift. NOTE: the BDD rulebook previously carried a BDD-only
line — "TestNG order is `(actual, expected[, message])`, message is the LAST arg" — that is a
useful trap-warning; it is NOT in this shared body because the shared body must equal the TestNG
text byte-for-byte, and TestNG never carried it. Re-add it to BOTH kits (a separate change that
touches TestNG output) if it should be kept.
-->

<!-- rule: data-providers -->
<!-- variant: testng -->
- **Data providers → parameterized tests:** `@Test(dataProvider=...)` with N rows → a loop that
  emits one `test()` per row, each with its own `page` (do not share one session across rows). Test data files → a `test-data/` folder at the project root (not inside `tests/`), read relative to root.
<!-- rationale:
Contract §6. One `test()` per data row, each with its own `page` — running all rows in one shared
session loses per-row isolation and the gate flags it as a data-row-loop smell. Test-data files
the source read from resources (CSV/JSON/Excel/text) go into a `test-data/` folder at the PROJECT
ROOT, alongside `tests/` and never nested inside it, read by a path relative to the root. (The BDD
kit handles row data through Gherkin Examples/DataTables instead — see [[params]] — so this rule is
TestNG-only. The `test-data/` PLACEMENT clause, however, is shared — it lives here inline for TestNG
and as the standalone [[test-data]] rule for BDD.)
-->

<!-- rule: test-data -->
<!-- variant: bdd -->
- **Test data files:** copy the source's data files (CSV/JSON/Excel/text) into a `test-data/`
  folder at the project root — alongside `features/` and `steps/`, never nested inside them —
  read by a path relative to the project root.
<!-- rationale:
Contract §6, the placement half of it. Test-data files the source read from resources go into a
`test-data/` folder at the PROJECT ROOT, read by a root-relative path. In the TestNG kit this
clause rides INSIDE the [[data-providers]] bullet (the `@DataProvider`→loop mechanism is
TestNG-only); the BDD kit has no such mechanism, so the placement clause needs to stand alone. It
is a SEPARATE rule (not a shared variant of data-providers) on purpose: splitting it out of the
TestNG data-providers bullet would change that bullet's bytes, and the TestNG output must stay
byte-for-byte identical. Fold the two together in a later pass if TestNG output is allowed to move.
-->

<!-- rule: api-setup -->
<!-- variant: testng -->
- **API-driven setup → Playwright request context:** RestAssured calls → `request.post(url,{form,
  headers})` via `APIRequestContext`; Jackson (de)serialize → plain JS/JSON; cookie injection →
  `context.addCookies(...)` before `page.goto`; keep distinct request contexts if the Java used
  distinct cookie jars. Keep the API calls as setup in a `beforeEach` or fixture, mirroring the Java `@BeforeMethod`.
<!-- variant: bdd -->
- **API-driven setup → Playwright request context:** RestAssured calls → `request.post(url, {form,
  headers})` via `APIRequestContext`; Jackson (de)serialize → plain JS/JSON; cookie injection →
  `context.addCookies(...)` before `page.goto`; keep distinct request contexts if the Java used
  distinct cookie jars. Keep the API calls as setup in a fixture or a `Before` hook from
  `createBdd`, mirroring the Cucumber `@Before` that ran them (never inline them into a step).
<!-- rationale:
Contract §7. Some suites set up state via REST (RestAssured) then inject cookies. RestAssured →
`APIRequestContext`; Jackson (de)serialize → plain JS objects / `JSON.parse` / `JSON.stringify`;
`injectCookiesToBrowser` → `context.addCookies(...)` BEFORE `page.goto`. Distinct cookie jars in
the Java stay distinct request contexts. The API calls remain setup — a `beforeEach` or fixture —
mirroring the Java `@BeforeMethod` that ran them; base URL and credentials come from `process.env`
(see [[secrets]]), never a literal. TLS handling for these contexts is its own rule — see [[tls]].
-->

<!-- rule: secrets -->
<!-- variant: testng -->
- **Secrets & config:** credentials, tokens, and base URLs come from `process.env.X` — NEVER
  write a secret into a committed file (`config.ts`, a spec, or `playwright.config.ts`). Add each
  key (no value) to `.env.example`; a hard-coded fallback is allowed only for genuinely public
  values (e.g. a demo login). Full rule: contract §10.
<!-- variant: bdd -->
- **Secrets & config:** credentials, tokens, and base URLs come from `process.env.X` — NEVER
  write a secret into a committed file (`config.ts`, a step file, or `playwright.config.ts`). Add
  each key (no value) to `.env.example` (committed; `.env` holds the real values and is gitignored).
  A hard-coded fallback is allowed only for genuinely public values (e.g. a demo login's public
  username) — never a real credential.
<!-- rationale:
Contract §10 (and §9's "do not write a secret value into any committed file"). Credentials,
tokens, and base URLs are ENVIRONMENT config, not code: read every one from `process.env.X`. A
literal secret in a tracked file — `config.ts`, a spec, `playwright.config.ts` — is the exact
defect this rule exists to prevent. For each secret the source uses, add its KEY (no value) to
`.env.example` (committed) so the next person knows what to set; `.env` holds the real values and
is gitignored. A hard-coded fallback is allowed ONLY for genuinely public, non-sensitive values
(a demo suite's public login, `process.env.SAUCE_USERNAME ?? "standard_user"`) — never a real
credential. The kit scaffolds the pattern (gitignored `.env`, `dotenv` in `playwright.config.ts`);
use it rather than inventing a place for secrets.
-->

<!-- rule: tls -->
<!-- variant: testng -->
- **TLS (conditional, reported):** add `ignoreHTTPSErrors: true` to a request context ONLY if the
  source relaxed cert validation (RestAssured default, `relaxedHTTPSValidation()`, trust-all SSL) —
  this mirrors source behavior. Report it as a deliberate fidelity choice. If the source verified
  certs normally, do NOT add it — a TLS failure there is a real finding for a hard-stop, not
  something to suppress.
<!-- variant: bdd -->
- **TLS (conditional, reported):** add `ignoreHTTPSErrors: true` ONLY if the source relaxed cert
  validation. If the source verified certs, a TLS failure is a real finding — do not suppress it.
<!-- rationale:
Contract §7 (TLS paragraph); BDD §8 restates it as "same rule as TestNG kit". The trigger is
"the source did NOT verify certs" (RestAssured's default leniency, `relaxedHTTPSValidation()`, a
trust-all `SSLContext`) — NOT "a TLS error occurred". Where the source relaxed validation,
`ignoreHTTPSErrors: true` mirrors it faithfully and MUST be flagged in the report as a deliberate
fidelity choice. Where the source verified certs normally, a TLS failure is a REAL finding
(expired/broken chain, MITM) and must surface as a hard-stop — never add the flag just to make an
error go away.
-->

<!-- rule: traceability -->
<!-- variant: testng -->
- **Traceability:** tag each generated `test()` with `// @source: Class.method` matching the oracle
  id; carry TestNG `groups` as `@tag`s in the title.
<!-- variant: bdd -->
- **Traceability — REQUIRED, exact format:** tag every step definition
  `// @source: <StepClass>.<method>` immediately above the `Given/When/Then` call. It must equal the
  oracle `id`. The gate matches `[\w.]+` — colons or spaces break it and the step reports as
  "no generated step definition".
<!-- rationale:
Contract §8 (TestNG) / §7 (BDD). The `// @source: Class.method` comment is how the gate maps a
generated test/step back to its oracle — it must EQUAL the oracle id. The gate matches on `[\w.]+`,
so a colon or space inside the identifier breaks the match and the item reports as "no generated
test / step definition". In BDD the comment goes immediately above the `Given/When/Then` call. The
TestNG kit additionally carries TestNG `groups` across as `@tag`s in the test title; Gherkin tags
need no such work — they ride along in the carried-over `.feature`.
-->

<!-- rule: do-not -->
<!-- variant: testng -->
- **Do not:** invent assertions the pack doesn't list; drop a MUST-PIN; freeze a computed value;
  add explicit sleeps/waits.
<!-- variant: bdd -->
- **Do not:** edit a `.feature`; invent a step definition for an unbound step; invent assertions the
  pack doesn't list; drop a MUST-PIN; freeze a computed value; add sleeps.
<!-- rationale:
Contract §9 (TestNG) / §8 (BDD). The prohibitions restate the failure modes the gate catches:
over-assertion the oracles don't list, a dropped MUST-PIN (BLOCK), a frozen computed value, and
added sleeps/waits. The BDD variant adds two BDD-specific prohibitions: never edit a `.feature`
(it must keep matching the step definitions) and never silently invent a step definition for an
UNBOUND step — that is a gate BLOCK / human review, not something to paper over.
-->

<!-- rule: step-binding -->
<!-- variant: bdd -->
- **Step binding:** the pack's table gives the exact step text and the Java method. Java regex →
  cucumber-expression: `@When("^he searches for \"([^\"]*)\"$")` → `When("he searches for {string}", ...)`;
  capture groups → `{string}` / `{int}`. `@And`/`@But` do not exist in code — use the keyword the
  binder recorded (Given/When/Then).
<!-- rationale:
BDD contract §2. Java regex step annotations become cucumber-expressions; capture groups
`([^\"]*)` / `(\\d+)` become `{string}` / `{int}` parameters. The exact step TEXT is preserved so
the definition keeps matching the carried-over `.feature`. `@And` / `@But` have no code
representation — the binder records which keyword each step actually bound to (Given/When/Then),
and that recorded keyword is what the definition uses, not the Gherkin And/But.
-->

<!-- rule: import-gwt -->
<!-- variant: bdd -->
- **Import Given/When/Then from `../fixtures`**, never from `@playwright/test` directly — they must
  come from `createBdd(test)` so the fixtures are injected.
<!-- rationale:
BDD contract §3. `Given/When/Then` are exported from `createBdd(test)` where `test` is the extended
fixture; importing them straight from `@playwright/test` bypasses fixture injection, so the step
functions would not receive their named page-object/context fixtures. See [[di-fixtures]].
-->

<!-- rule: di-fixtures -->
<!-- variant: bdd -->
- **DI → fixtures (built once in pack 00):** step classes lose their constructors entirely.
  `TestContext`/`PageObjectManager.getX()` → a named fixture per page object; `ScenarioContext` → a
  `scenarioContext` fixture; `DriverFactory.getDriver()` / `new XxxPage(driver)` → a page-object
  fixture over the built-in `page`. A step receives what it names:
  `When("...", async ({ demoPage }, arg) => {...})`. Code calling `getDriver().foo()` directly → `page.foo()`.
<!-- rationale:
BDD contract §3 — the core structural change of a BDD migration. Cucumber+PicoContainer DI
dissolves into Playwright fixtures, implemented ONCE from the DI plan in pack 00: `DriverManager`
/ `WebDriver` → the built-in `page` fixture; `PageObjectManager.getHomePage()` (lazy) → a
`homePage` fixture (`async ({page}, use) => use(new HomePage(page))`); `ScenarioContext` (K/V
between steps) → a `scenarioContext` fixture, one per scenario; `TestContext` dissolves — steps
receive named fixtures. Step constructors disappear; standalone step fns receive `{ fixture }`.
-->

<!-- rule: hooks -->
<!-- variant: bdd -->
- **Hooks:** driver-lifecycle hooks (`@Before initDriver`, `@After quitDriver`) are **DELETED** —
  Playwright owns the browser. A screenshot-on-failure `@After` is **DELETED** — set
  `screenshot: 'only-on-failure'` in `playwright.config.ts`. Only genuine setup/teardown survives.
<!-- rationale:
BDD contract §5. Driver-lifecycle hooks (`@Before initDriver()`, `@After quitDriver()`) are
deleted — Playwright owns the browser lifecycle. A screenshot-on-failure `@After` is deleted too;
`screenshot: 'only-on-failure'` in `playwright.config.ts` does it natively. Only genuine
setup/teardown survives, as playwright-bdd fixtures or `Before`/`After` from `createBdd`. Tagged
hooks map to tag-scoped hooks/fixtures (verify the tag-scoping API against current docs), and two
hook classes can share a simple name across packages — key them by FILE.
-->

<!-- rule: params -->
<!-- variant: bdd -->
- **Params are feature data:** a step's params come from the `.feature` (step text, an Examples row,
  or a DataTable). That is why an oracle compared against one is a MUST-PIN. Keep the comparison.
<!-- rationale:
BDD contract §4 (and §2). A step's parameters originate in the `.feature` — inline step text, an
`Examples` row, or a `DataTable`. Because those values come from outside the code, an oracle
compared against one classifies as external and is therefore a MUST-PIN; the comparison must be
kept exactly. Cucumber `DataTable` → playwright-bdd's `DataTable` arg; `DocString` → a string arg;
`Scenario Outline` `<placeholders>` are resolved by the `.feature`, so the step fn just receives
the bound param.
-->

<!-- rule: dead-methods -->
<!-- variant: bdd -->
- **DEAD methods:** if the pack lists methods under "DEAD methods — DO NOT translate", skip them.
  The source block is the whole class; only the methods in the step table are live.
<!-- rationale:
The binder finds step-definition methods referenced by no feature — dead glue, real code that
never runs. The pack shows the whole source class for context but lists the live methods in its
step table; anything under "DEAD methods — DO NOT translate" is excluded on purpose and must not
be migrated. Translating dead glue re-imports code the source itself never exercises.
-->
