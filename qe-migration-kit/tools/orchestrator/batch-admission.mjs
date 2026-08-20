/**
 * batch-admission.mjs — the mechanical batch stop and resume point. ZERO tokens; calls no LLM.
 *
 * WHY THIS EXISTS
 * Before this module, two things were instructions the agent was asked to remember, and it drifted
 * past both on long runs:
 *   1. "stop between batches and wait for the human"  — validate printed a checkpoint (exit 50) but
 *      NOTHING guarded the next prepare, and `--auto-continue` was a flag the AGENT could pass, so
 *      the pause depended entirely on the agent choosing to pause.
 *   2. "resume at the batch the ledger says is next"  — a fresh session (new day, new chat) has no
 *      memory of yesterday, and the human's instruction is word-for-word identical to day one
 *      ("run in batches of 3"), so `--batch 1` is a perfectly reasonable inference. It would
 *      re-slice and re-translate work that is already migrated and gated.
 * Both are now refusals from a deterministic tool. An instruction that must survive a context window
 * is not a control; a non-zero exit is.
 *
 * WHAT THIS CAN AND CANNOT GUARANTEE — state this honestly, do not oversell it.
 * Nothing running on the same machine as the agent can PROVE a human granted approval; the agent has
 * a shell and could write the marker itself. What this changes is the failure MODE: continuing past
 * a checkpoint stops being the natural result of forgetting an instruction and becomes a deliberate,
 * separately-named, logged action. Drift is what actually happened on the 22-feature run. This
 * removes drift. It does not, and cannot, remove circumvention.
 *
 * DESIGN NOTES
 * - Approval is COUNT-SCOPED (`--next K`), not time-scoped. It matches how humans actually work
 *   ("I'll watch ten batches, then stop for the day") and it self-terminates, so a new day needs a
 *   fresh grant without any session-detection or clock heuristics to get wrong.
 * - Re-running the SAME batch after a failure is idempotent: an already-consumed batch is admitted
 *   again. A checkpoint should not punish a retry.
 * - Approval is recorded per batch in the ledger, so the run report can show exactly which batches
 *   ran per-batch and which ran under a blanket grant. That audit trail is the point.
 *
 * Exit codes (50s = flow control, matching the stage grouping used everywhere else):
 *   50 batch checkpoint (informational, emitted by validate)
 *   51 out-of-order batch — the requested batch is not the one the ledger expects next
 *   52 approval required — a checkpoint was crossed and no approval covers this batch
 */
import fs from "fs";
import os from "os";
import path from "path";

export const APPROVAL_FILE = "batch-approval.json";

const readJson = (p, d) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return d; } };
const who = () => { try { return `${os.userInfo().username}@${os.hostname()}`; } catch { return "unknown"; } };

/** The batch the ledger says comes next, plus what it is resuming from. */
export function ledgerState(out) {
  const led = readJson(path.join(out, "migration-ledger.json"), null);
  if (!led || !Array.isArray(led.batches) || !led.batches.length) return { exists: !!led, expected: 1, last: null, total: null };
  // Only NUMERIC batch labels form a sequence. `--only-features` runs are labelled `only:a+b` and
  // are deliberately human-directed, so they are never sequence-checked.
  const numeric = led.batches.filter(b => typeof b.batch === "number");
  const last = numeric.length ? numeric[numeric.length - 1] : null;
  if (!last) return { exists: true, expected: null, last: null, total: null };
  return {
    exists: true,
    last,
    total: last.total_batches || null,
    // remaining_after is authoritative for "is the engagement finished"; total_batches is a moving
    // projection once the batch size can vary between sessions.
    remainingAfter: typeof last.remaining_after === "number" ? last.remaining_after : null,
    // A prepared-but-never-validated batch is resumed, not advanced past.
    expected: last.validated_at ? last.batch + 1 : last.batch,
  };
}

export function readApproval(out) { return readJson(path.join(out, APPROVAL_FILE), null); }

function writeApproval(out, a) {
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, APPROVAL_FILE), JSON.stringify(a, null, 2));
}

/** Does this approval cover `batch`? `count: null` means all remaining. */
export function covers(a, batch) {
  if (!a || typeof a.from !== "number") return false;
  if ((a.consumed || []).includes(batch)) return true;      // idempotent retry of a batch already admitted
  if (batch < a.from) return false;
  return a.count === null || batch < a.from + a.count;
}

export function describeApproval(a) {
  if (!a) return "none";
  const scope = a.count === null ? `all remaining batches from ${a.from}` : `batch(es) ${a.from}\u2013${a.from + a.count - 1}`;
  const left = a.count === null ? "unlimited" : Math.max(0, a.from + a.count - 1 - Math.max(...[a.from - 1, ...(a.consumed || [])]));
  const mode = a.grant_mode === "relayed" ? " [relayed via the agent]" : "";
  return `${scope}, granted ${a.granted_at} by ${a.granted_by}${mode}${a.count === null ? "" : ` (${left} unused)`}`;
}

/**
 * `approve` subcommand. Deliberately a SEPARATE command a human types — not a flag on prepare — so
 * that granting consent can never be a side effect of the agent running the normal sequence.
 */
/** Must be called BEFORE anything ledger-derived, or the caller prints nonsense about a ledger
 *  that does not exist ("the ledger expects batch 1") on its way to reporting that there is none. */
export function requireLedger({ out, stop }) {
  if (fs.existsSync(path.join(out, "migration-ledger.json"))) return;
  console.error(`\n\u26d4 NO LEDGER IN: ${out}`);
  console.error(`   approve records consent for a run that is already under way, so there must be a ledger here.`);
  console.error(`   This directory has none, which almost always means the command was run from the wrong place:`);
  console.error(`   with no --out and no migration.json, the work dir defaults to the CURRENT directory.`);
  if (fs.existsSync(path.join(out, "work", "migration-ledger.json")))
    console.error(`\n   The ledger is in the work/ subdirectory here \u2014 add:  --out "${path.join(out, "work")}"`);
  else
    console.error(`\n   Fix: cd into the migration project (the folder holding migration.json) and run it there.`);
  stop(2, `no migration-ledger.json in ${out}.`);
}

export function grantApproval({ out, from, count, note, stop, orchestrator, relayed }) {
  requireLedger({ out, stop });
  if (typeof from !== "number" || from < 1) stop(2, "approve needs --batch <n> (the next batch to admit); see `status` for which that is.");
  if (count !== null && (!Number.isInteger(count) || count < 1)) stop(2, "approve --next <k> needs a positive whole number of batches.");
  if (relayed !== null && relayed !== undefined && !String(relayed).trim())
    stop(2, "--relayed needs the human's actual words, quoted. An empty relay records nothing.");
  const a = {
    from, count, granted_at: new Date().toISOString(),
    // WHO the machine says ran the command, and HOW the consent reached it. `direct` means a human
    // typed this in a terminal. `relayed` means the AGENT ran it after asking in chat, and carries
    // the human's own words. Both are consent; they are not equally witnessed, so the report says
    // which. See the honesty note below.
    granted_by: who(), grant_mode: relayed ? "relayed" : "direct",
    relayed_words: relayed ? String(relayed).trim() : null,
    note: note || null, consumed: [],
  };
  writeApproval(out, a);
  console.log(`\n\u2713 Approval recorded: ${describeApproval(a)}`);
  if (relayed) {
    console.log(`  Mode: RELAYED \u2014 recorded from the human's reply in chat: "${a.relayed_words}"`);
    console.log(`  The run report names this as relayed, not directly witnessed.`);
  }
  if (count === null) {
    console.log(`  NOTE  This is a BLANKET approval — every remaining batch will be admitted without`);
    console.log(`        another stop. It is recorded against each batch in the ledger and named in the`);
    console.log(`        run report, so the hand-off shows which batches nobody looked at.`);
  } else {
    console.log(`  After batch ${from + count - 1} the run stops again and needs a fresh approval.`);
  }
  return a;
}

/**
 * Called at the very TOP of prepare, before any expensive work (classpath, extract). Refuses an
 * out-of-order batch and an unapproved one. Returns the approval that admitted it (or null when no
 * approval was required), so the caller can stamp it into the ledger.
 */
export function admitBatch({ out, requested, batching, force, stop, orchestrator }) {
  if (!batching) return null;                       // full-suite run: no batches, no checkpoints
  const st = ledgerState(out);
  if (!st.exists || st.expected === null) return null;   // first batch of a fresh run, or only-features mode
  const n = typeof requested === "number" ? requested : null;
  if (n === null) return null;

  // ---- 1. RESUME POINT ------------------------------------------------------------------------
  // A FINISHED engagement first. Without this the message reads "Ledger expects: batch 5 of 4" and
  // then helpfully suggests preparing batch 5 — a batch that cannot exist. Correct value, wrong
  // message: the number is right, the sentence built from it is nonsense.
  // `total` is now a PROJECTION (batches run + ceil(remaining / current size)), so it moves whenever
  // the user changes the size. It can no longer be the test for "engagement finished" — the slicer
  // owns that, and reports NOTHING TO DO when the ledger accounts for every item. This branch stays
  // only for the case the ledger itself marks complete.
  if (st.total && st.expected > st.total && st.last && st.last.remaining_after === 0 && !force) {
    console.error(`\n\u2705 ENGAGEMENT COMPLETE \u2014 nothing to prepare.`);
    console.error(`   All ${st.total} batch(es) are migrated, gated and validated (last: batch ${st.last.batch} at ${st.last.validated_at}).`);
    console.error(`   You asked for batch ${n}, which is already done.`);
    console.error(``);
    console.error(`   If you meant to inspect the result:   ${orchestrator} report`);
    console.error(`   If you meant to re-run batch ${n} deliberately, pass --force-batch (recorded in the ledger).`);
    console.error(`   If the source suite has CHANGED and you want a fresh engagement, run init into a new folder`);
    console.error(`   rather than re-preparing this one \u2014 the ledger and packs here describe the old feature list.`);
    stop(51, `engagement complete (${st.total} of ${st.total} batches); batch ${n} is already validated.`);
  }
  if (n !== st.expected && !force) {
    const done = st.last && st.last.validated_at;
    console.error(`\n\u26d4 OUT-OF-ORDER BATCH \u2014 refused before doing any work.`);
    console.error(`   You asked for : batch ${n}`);
    console.error(`   Ledger expects: batch ${st.expected}${st.remainingAfter !== null ? ` (${st.remainingAfter} item(s) still unmigrated)` : (st.total ? ` of ~${st.total} projected` : "")}`);
    console.error(`   Last recorded : batch ${st.last.batch} \u2014 ${done ? `validated ${st.last.validated_at}` : "PREPARED BUT NEVER VALIDATED"}`);
    console.error(``);
    if (n < st.expected) {
      console.error(`   Batch ${n} is already migrated and gated. Re-preparing it would re-slice packs and`);
      console.error(`   invite re-translation of work that is already green. This is the classic new-session`);
      console.error(`   mistake: a fresh chat has no memory of yesterday, and "run it in batches of N" reads`);
      console.error(`   the same on day 4 as it did on day 1. The ledger is the memory \u2014 not the session.`);
    } else {
      console.error(`   Skipping ahead would leave batch ${st.expected} unmigrated while later batches EXTEND`);
      console.error(`   step files that batch never created.`);
    }
    console.error(``);
    console.error(`   Do this instead:  ${orchestrator} status          (shows the resume point)`);
    console.error(`                     ${orchestrator} prepare --batch ${st.expected} --batch-size <the size asked for THIS session>`);
    console.error(`   The size may differ from last session's ${st.last.size || "?"} \u2014 a batch is the next N items`);
    console.error(`   the ledger does not yet account for, so the sizes compose without gaps.`);
    console.error(`   If you genuinely mean to re-run batch ${n}, pass --force-batch (recorded in the ledger).`);
    stop(51, `requested batch ${n}, ledger expects ${st.expected}.`);
  }

  // ---- 2. HUMAN APPROVAL ----------------------------------------------------------------------
  // Batch 1 crosses no checkpoint, so it needs no approval. Every later batch does.
  if (n <= 1) return null;
  const a = readApproval(out);
  if (!covers(a, n)) {
    console.error(`\n\u26d4 BATCH CHECKPOINT \u2014 approval required before batch ${n}.`);
    console.error(`   Current approval: ${describeApproval(a)}`);
    console.error(``);
    console.error(`   Batch ${st.last.batch} finished and was gated. A human decides whether to continue.`);
    console.error(`   ASK THE HUMAN FIRST. Show them batch ${st.last.batch}'s gate verdicts and Playwright result,`);
    console.error(`   ask whether to continue, and WAIT for their reply \u2014 do not ask and act in the same turn.`);
    console.error(`   Then record THEIR words, not a paraphrase:`);
    console.error(``);
    console.error(`     ${orchestrator} approve --batch ${n} --next 1 --relayed "<what they said>"`);
    console.error(`     ${orchestrator} approve --batch ${n} --next 10 --relayed "<what they said>"`);
    console.error(`     ${orchestrator} approve --batch ${n} --all-remaining --relayed "<what they said>"`);
    console.error(`   A human may also run these directly, without --relayed. The report names which it was.`);
    console.error(``);
    stop(52, `no approval covers batch ${n}.`);
  }
  if (!(a.consumed || []).includes(n)) { a.consumed = [...(a.consumed || []), n]; writeApproval(out, a); }
  const left = a.count === null ? "blanket" : `${Math.max(0, a.from + a.count - 1 - n)} more approved after this`;
  console.log(`\n\u2713 Batch ${n} admitted \u2014 approval granted ${a.granted_at} by ${a.granted_by} (${left}).`);
  return a;
}

/** Stamp WHICH approval admitted a batch onto its ledger entry, so the report can audit it. */
export function stampLedgerApproval(out, batch, a) {
  const p = path.join(out, "migration-ledger.json");
  const led = readJson(p, null);
  if (!led || !Array.isArray(led.batches)) return;
  const e = [...led.batches].reverse().find(b => b.batch === batch);
  if (!e) return;
  e.approval = a
    ? { mode: a.count === null ? "all-remaining" : `next-${a.count}`, granted_at: a.granted_at,
        granted_by: a.granted_by, grant_mode: a.grant_mode || "direct",
        relayed_words: a.relayed_words || undefined, note: a.note || undefined }
    : { mode: "first-batch" };
  fs.writeFileSync(p, JSON.stringify(led, null, 2));
}
