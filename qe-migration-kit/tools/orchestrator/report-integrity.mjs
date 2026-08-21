/**
 * report-integrity.mjs — what the report may claim, and what it must refuse to emit.
 * ZERO tokens; calls no LLM.
 *
 * TWO DISTINCT PROBLEMS, and conflating them is why this took three attempts to design.
 *
 * 1. A CLEAN RUN IS NOT A MISSING NOTE. A report on a run where nothing failed used to print
 *    "Key fix: — agent note pending —", implying the agent forgot something. There was no key fix,
 *    because there was no fix. The honest line is "no fixes were needed", and no gate should demand
 *    paperwork for an event that did not happen.
 *
 * 2. A FAIL→RECOVER CYCLE WITH NO RECORDED FIX IS A REAL GAP. On a 92-script run §6 showed a dozen
 *    recovery cycles while §5 said "None recorded". Something was changed to make those tests pass
 *    and the hand-off document does not say what. That is the case worth refusing to publish, and
 *    it is mechanically detectable: a failed playwright step followed by a passing one.
 *
 * 3. THE ATTESTATION IS THE HEADLINE CLAIM. "COMPLETE — all intent preserved" is what a customer
 *    reads first. It should not be printed over an empty attestation field.
 *
 * The refusals are deliberately narrow: they fire on evidence in the run record, never on a hunch,
 * and never on a clean run. A gate that demands paperwork nobody reads gets worked around, and then
 * it protects nothing.
 */

/** Did any batch show a playwright failure that a later attempt in the SAME batch recovered from? */
export function recoveryCycles(steps) {
  const out = [];
  const byBatch = new Map();
  for (const s of steps || []) {
    if (s.step !== "playwright") continue;
    const k = s.batch === undefined ? "\u2014" : s.batch;
    if (!byBatch.has(k)) byBatch.set(k, []);
    byBatch.get(k).push(s);
  }
  for (const [k, runs] of byBatch) {
    const failedAt = runs.findIndex(r => r.status === "FAILED");
    if (failedAt >= 0 && runs.slice(failedAt + 1).some(r => r.status === "ok")) out.push(k);
  }
  return out;
}

/**
 * Returns the reasons `report` must refuse, or [] to proceed. Each reason names what is missing,
 * what evidence says it should be there, and the exact file to write.
 */
export function integrityFailures({ steps, fixes, notes, out }) {
  const problems = [];
  const recovered = recoveryCycles(steps);
  const haveFixes = Array.isArray(fixes) && fixes.length > 0;

  if (recovered.length && !haveFixes) {
    problems.push(
      `A Playwright run FAILED and a later run in the same batch PASSED (batch ${recovered.join(", ")}), ` +
      `but ${out}/fixes.json is ${fixes === null ? "absent" : "empty"}.\n` +
      `   Something was changed to make those tests pass, and the hand-off report would not say what.\n` +
      `   Record each fix as {file, change, cause, evidence, assertionsTouched} — the same detail you\n` +
      `   used to satisfy HARD-STOP 3 in the first place. If the recovery needed NO code change (a\n` +
      `   flake, a transient network failure), say exactly that in one entry rather than leaving it blank.`
    );
  }

  const att = (notes && notes.attestation) || {};
  const attested = typeof att === "string" ? att.trim() : String(att.attested ?? "").trim();
  if (!attested) {
    problems.push(
      `${out}/notes.json has no attestation.\n` +
      `   The report's headline is "all intent preserved"; that claim is not printed unattested.\n` +
      `   Record what the suite owner confirmed at HARD-STOP 1 under notes.attestation.attested.`
    );
  }
  return problems;
}

/** The §5 line for a run where nothing failed — not a pending note, because nothing is pending. */
export function noFixesLine(steps) {
  return recoveryCycles(steps).length
    ? `None recorded.`
    : `**No fixes were needed** — no Playwright cycle failed, so HARD-STOP 3 never arose and nothing was changed after translation.`;
}

/** The header key-fix line. A clean run has no key fix; say so instead of implying an omission. */
export function keyFixLine(notes, steps, esc, PEND) {
  if (notes && notes.keyFix && String(notes.keyFix).trim()) return esc(notes.keyFix);
  return recoveryCycles(steps).length
    ? PEND("header key-fix summary")
    : `none — green on the first run, no interaction fixes applied.`;
}
