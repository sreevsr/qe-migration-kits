/**
 * batch-scope.mjs — which items does THIS batch cover? ZERO tokens; calls no LLM.
 *
 * THE DEFECT THIS REPLACES
 * Batches used to be ABSOLUTE slices of the sorted candidate list:
 *     inScope = ordered.slice((BATCH_NO - 1) * BATCH_SIZE, BATCH_NO * BATCH_SIZE)
 * That is only correct while the batch size never changes. It does change, because the size is a
 * plain-English instruction the user gives afresh in every session, and nothing carries yesterday's
 * number into today's sentence. On 66 features: session 1 does batches 1-2 at size 3 (f01-f06);
 * session 2 says "batches of 5", the ledger says batch 3 is next, and batch 3 at size 5 is f11-f15.
 * f07, f08, f09 and f10 are skipped ENTIRELY — never migrated, never reported missing, and the run
 * still ends green. The reverse (5 then 3) re-translates work that is already migrated and gated.
 *
 * The fix is to make the code mean what the user already believes it means: a batch is THE NEXT N
 * ITEMS THAT ARE NOT YET DONE. The ledger records what each batch covered, so "not yet done" is a
 * fact on disk, not a calculation from a size that may since have changed.
 *
 * CONSEQUENCE WORTH UNDERSTANDING: with a variable size, "batch 3 of 22" is not meaningful — the
 * denominator moves when the size does. The batch index becomes a plain SEQUENCE NUMBER (the Nth
 * batch run on this engagement) and progress is reported as items done / items remaining, which is
 * true regardless of how the sizes varied.
 */

/** Everything any earlier batch already covered. `key` is "features" (BDD) or "classes" (TestNG). */
export function alreadyMigrated(ledger, key) {
  const done = new Set();
  for (const b of (ledger && ledger.batches) || []) for (const item of (b[key] || [])) done.add(item);
  return done;
}

/**
 * @param ordered    the sorted candidate list (post skip/only filtering), as DISPLAY NAMES
 * @param done       Set of names already migrated, from alreadyMigrated()
 * @param size       this session's requested batch size
 * @param requested  the --batch number, used only to sanity-check against the ledger
 * @param batchesRun how many batches the ledger already records
 *
 * Returns { inScope, remainingBefore, remainingAfter, index, projectedTotal, alreadyDone }.
 * `projectedTotal` is an ESTIMATE — what the total would be IF the current size held for the rest —
 * and is labelled as such wherever it is printed, because a later size change moves it.
 */
export function nextBatchScope({ ordered, done, size, requested, batchesRun }) {
  const remaining = ordered.filter(n => !done.has(n));
  const inScope = remaining.slice(0, size);
  const index = typeof requested === "number" && Number.isFinite(requested) ? requested : batchesRun + 1;
  return {
    inScope,
    alreadyDone: ordered.length - remaining.length,
    remainingBefore: remaining.length,
    remainingAfter: remaining.length - inScope.length,
    index,
    projectedTotal: batchesRun + Math.ceil(remaining.length / size),
  };
}

/**
 * The message when there is nothing left. Reaching here with a batch number is not an error the user
 * made — it is the normal end of an engagement, and it must not read like a crash.
 */
export function nothingRemaining(unit, total) {
  return `all ${total} ${unit}(s) are already migrated according to the ledger — nothing left to batch.`;
}
