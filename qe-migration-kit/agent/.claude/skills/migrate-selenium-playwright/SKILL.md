---
name: migrate-selenium-playwright
description: Translate one Java+Selenium+TestNG unit (page objects or a test class) to Playwright+TypeScript, preserving the extractor's pinned oracles. Use when translating a migration pack.
---

# Translate Selenium/Java → Playwright/TypeScript

You are translating ONE sliced pack (page objects, or one test class) to Playwright+TypeScript.
The extractor already pinned the intent as oracles in the pack — your job is a faithful translation,
not to re-derive what to test.

## Rules (the translation contract)
- **Structure:** one TS page-object class per Java page object; keep the same class and method
  names so specs and the parity gate line up. Constructor `constructor(private page: Page) {}`.
  Fluent `return this` stays; page-transition methods return the migrated page object; UI methods `async`.
- **Locators:** `By.id("x")`→`page.locator("#x")`; `By.name("x")`→`page.locator("[name='x']")`; `By.cssSelector`→`page.locator(css)`;
  `By.xpath`→`page.locator("xpath=...")`; custom locator wrappers → resolve to the raw selector.
- **Waits — DELETE, don't port:** remove `WebDriverWait`, `wait.until`, `Thread.sleep`, and
  retry/stale-element loops. Playwright auto-waits. Keep an `await expect(...).toBeVisible()` only
  where it was an actual assertion. `waitForUrlContains("/x")`→`await expect(page).toHaveURL(/x/)` (only if it was asserting).
- **Actions:** `click()`→`click()`; `sendKeys`/`clear()+sendKeys`→`fill()`; `getText()`→
  `innerText()`; `driver.get`/`load()`→`page.goto(url)`; `Select.selectByVisibleText`→
  `selectOption({label})`.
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
- **Data providers → parameterized tests:** `@Test(dataProvider=...)` with N rows → a loop that
  emits one `test()` per row, each with its own `page` (do not share one session across rows). Test data files → a `test-data/` folder at the project root (not inside `tests/`), read relative to root.
- **API-driven setup → Playwright request context:** RestAssured calls → `request.post(url,{form,
  headers})` via `APIRequestContext`; Jackson (de)serialize → plain JS/JSON; cookie injection →
  `context.addCookies(...)` before `page.goto`; keep distinct request contexts if the Java used
  distinct cookie jars. Keep the API calls as setup in a `beforeEach` or fixture, mirroring the Java `@BeforeMethod`.
- **Secrets & config:** credentials, tokens, and base URLs come from `process.env.X` — NEVER
  write a secret into a committed file (`config.ts`, a spec, or `playwright.config.ts`). Add each
  key (no value) to `.env.example`; a hard-coded fallback is allowed only for genuinely public
  values (e.g. a demo login).
- **TLS (conditional, reported):** add `ignoreHTTPSErrors: true` to a request context ONLY if the
  source relaxed cert validation (RestAssured default, `relaxedHTTPSValidation()`, trust-all SSL) —
  this mirrors source behavior. Report it as a deliberate fidelity choice. If the source verified
  certs normally, do NOT add it — a TLS failure there is a real finding for a hard-stop, not
  something to suppress.
- **Traceability:** tag each generated `test()` with `// @source: Class.method` matching the oracle
  id; carry TestNG `groups` as `@tag`s in the title.
- **Do not:** invent assertions the pack doesn't list; drop a MUST-PIN; freeze a computed value;
  add explicit sleeps/waits.

## If the engagement is batched
The packs in `migration-packs/` ARE the batch — translate all of them, nothing else. Classes not in
this batch have no pack on purpose (deferred or skipped); that is not an omission to correct. Do not
go looking in the source repo for tests without packs.

## After writing a spec
Run the parity gate (deterministic, 0 tokens). If it reports BLOCK on your spec, a must-pin was
lost — fix that specific oracle. If NEEDS-HUMAN, review the line (often a cross-language matcher
gap on correct code) but keep going. Then `tsc --noEmit` and `playwright test` are the runtime
authority.
