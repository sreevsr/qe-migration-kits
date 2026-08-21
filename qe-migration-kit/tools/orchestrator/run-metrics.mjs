/**
 * run-metrics.mjs — how long a migration took, told honestly. ZERO tokens; calls no LLM.
 *
 * THE DEFECT THIS REPLACES
 * The report used to print one number: `finished - started`, labelled "agent wall-clock". `started`
 * is stamped the first time the report JSON is created and never reset, so on the 92-script run it
 * read "~1241 min" — twenty hours of which the machine was idle overnight. Worse, it invited the
 * only question that number can't answer: "so how long will OUR 200 features take?" A wall-clock
 * span that includes nights, lunches and a closed laptop is not an estimate of anything.
 *
 * WHAT REPLACES IT — four numbers that are each true on their own terms:
 *   1. CALENDAR SPAN     first prepare -> last validate. Honest for planning ("3 working days"),
 *                        useless for capacity, and labelled as such.
 *   2. DETERMINISTIC TIME the summed runtime of the tools the orchestrator actually launched. The
 *                        only thing it can meter, and it excludes every gap by construction.
 *   3. WORK UNITS        batches, and the calendar days they landed on, from the ledger.
 *   4. SUITE RUNTIME     what the migrated Playwright suite costs to run from now on — the number
 *                        the customer keeps paying, and usually the best one in the report.
 *
 * AGENT TIME IS EXPLICITLY UNMETERED and the report says so out loud. The model runs inside the
 * editor; the orchestrator never sees it. Inferring it by subtraction would silently attribute every
 * coffee break to the LLM. If someone needs agent cost, the editor's own credit meter is the source.
 *
 * THROUGHPUT is what actually extrapolates to "how long for our suite?" — features (or classes) per
 * batch and per working day, computed from the ledger. Offered as an observed rate, never as a
 * promise, and only when there is more than one batch to average over.
 */
import fs from "fs";
import path from "path";

const readJson = (p, d) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return d; } };
const day = (iso) => (iso || "").slice(0, 10);

/** Human-readable elapsed time that never pretends minutes are compute. */
export function humanSpan(ms) {
  if (!Number.isFinite(ms) || ms < 0) return null;
  const min = Math.round(ms / 60000);
  if (min < 90) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  if (h < 24) return m ? `${h} h ${m} min` : `${h} h`;
  return `${(min / 1440).toFixed(1)} days`;
}

export function humanSeconds(sec) {
  if (!Number.isFinite(sec)) return null;
  if (sec < 90) return `${sec.toFixed(1)} s`;
  const m = sec / 60;
  return m < 90 ? `${m.toFixed(1)} min` : `${(m / 60).toFixed(1)} h`;
}

/**
 * Everything the timeline block needs. `unit` is "feature" (BDD) or "class" (TestNG) — the ledger
 * stores them under different keys, which is the only difference between the two kits here.
 */
export function runMetrics({ out, rep, unit = "class" }) {
  const led = readJson(path.join(out, "migration-ledger.json"), null);
  const steps = (rep && rep.steps) || [];

  // 2. Deterministic tool time — summed, so gaps cannot leak in.
  const toolSeconds = steps.reduce((a, s) => a + (parseFloat(s.seconds) || 0), 0);

  // 1. Calendar span. The LEDGER is authoritative when batching, because it survives sessions and
  // days; the report JSON only knows about the runs that happened to write to it.
  let first = rep && rep.started, last = rep && rep.finished;
  const batches = (led && Array.isArray(led.batches)) ? led.batches : [];
  if (batches.length) {
    const stamps = batches.flatMap(b => [b.prepared_at, b.validated_at]).filter(Boolean).sort();
    if (stamps.length) { first = stamps[0]; last = stamps[stamps.length - 1]; }
  }
  const spanMs = (first && last) ? Date.parse(last) - Date.parse(first) : null;

  // 3. Work units, from the ledger only — never guessed.
  const validated = batches.filter(b => b.validated_at);
  const days = [...new Set(validated.map(b => day(b.validated_at)).filter(Boolean))];
  const unitsKey = unit === "feature" ? "features" : "classes";
  const unitsDone = validated.reduce((a, b) => a + ((b[unitsKey] || []).length), 0);
  const blanket = validated.filter(b => b.approval && b.approval.mode === "all-remaining").length;
  // HOW each batch's consent reached the tool. `relayed` = the agent ran approve after asking the
  // human in chat; `direct` = a human typed it in a terminal. Both are consent, and neither is
  // verifiable by this tool — but a reader of the report is entitled to know which was claimed.
  const relayed = validated.filter(b => b.approval && b.approval.grant_mode === "relayed").length;
  const direct = validated.filter(b => b.approval && b.approval.grant_mode === "direct").length;

  // 4. Suite runtime — the last playwright step's own metered seconds.
  const lastPw = [...steps].reverse().find(s => s.step === "playwright" && s.seconds);
  const suiteSeconds = lastPw ? parseFloat(lastPw.seconds) : null;

  return {
    first, last, spanMs, span: humanSpan(spanMs),
    toolSeconds, toolTime: humanSeconds(toolSeconds),
    batchCount: batches.length, validatedCount: validated.length, days: days.length,
    relayed, direct, unitsDone, unit, unitLabel: (n) => `${unit}${n === 1 ? "" : (unit === "class" ? "es" : "s")}`, blanket,
    suiteSeconds, suiteTime: humanSeconds(suiteSeconds),
    perBatch: validated.length > 1 ? (unitsDone / validated.length) : null,
    perDay: days.length > 1 ? (unitsDone / days.length) : null,
  };
}

/** The markdown block that replaces the single misleading `**Duration:**` line. */
export function timelineLines(m, esc = (x) => x) {
  const L = [];
  if (m.span) L.push(`**Calendar span:** ${m.span}${m.days > 1 ? ` across ${m.days} working day(s)` : ""} — elapsed time, NOT effort.`);
  if (m.toolTime) L.push(`**Deterministic tool time:** ${m.toolTime} — the only compute the orchestrator meters.`);
  if (m.validatedCount) L.push(`**Work:** ${m.validatedCount}${m.batchCount > m.validatedCount ? ` of ${m.batchCount}` : ""} batch${m.validatedCount === 1 ? "" : "es"} validated, ${m.unitsDone} ${m.unitLabel(m.unitsDone)} migrated.`);
  if (m.suiteTime) L.push(`**Migrated suite runtime:** ${m.suiteTime} per full run.`);
  L.push(`**Agent time:** not metered — the model runs inside the editor, where its own credit/context meter is the source. No number here is an estimate of LLM effort.`);
  if (m.perBatch) {
    const rate = [`${m.perBatch.toFixed(1)} ${m.unitLabel(2)} per batch`, m.perDay ? `${m.perDay.toFixed(1)} per working day` : null].filter(Boolean).join(", ");
    L.push(`**Observed throughput:** ${rate}. An observed rate on THIS suite, not a commitment — batch one pays a one-off cost for the shared abstraction layer, so later batches are cheaper.`);
  }
  if (m.blanket) L.push(`**Note:** ${m.blanket} batch${m.blanket === 1 ? "" : "es"} ran under a blanket approval (no human review pause between them). The gate ran on every one.`);
  if (m.relayed || m.direct) {
    const parts = [m.direct ? `${m.direct} directly (a human ran the command)` : null,
                   m.relayed ? `${m.relayed} relayed (the agent recorded the human's reply from chat)` : null].filter(Boolean);
    L.push(`**Batch approvals:** ${parts.join(", ")}. A relayed approval is the human's decision as reported by the agent; the orchestrator cannot independently witness it, and this report does not claim otherwise.`);
  }
  return L;
}

/**
 * Group validate cycles BY BATCH. Before this, §6 concatenated every batch's validate into one
 * "fix loop" — a 67-batch run showed 67+ cycles as though the agent had failed and retried 67 times,
 * when each was a clean first-pass batch. A cycle is a retry WITHIN a batch; that is the only
 * grouping that means anything.
 */
export function cyclesByBatch(rep) {
  const vSteps = (rep.steps || []).filter(s => ["gate", "tsc", "playwright", "bddgen"].includes(s.step));
  const groups = new Map();
  let cur = {}, seen = false;
  for (const s of vSteps) {
    const key = s.batch === undefined ? "\u2014" : s.batch;
    if (!groups.has(key)) groups.set(key, []);
    if (cur.__key !== undefined && cur.__key !== key) { if (seen) groups.get(cur.__key).push(cur); cur = {}; seen = false; }
    cur.__key = key; cur[s.step] = s; seen = true;
    if (s.step === "playwright") { groups.get(key).push(cur); cur = {}; seen = false; cur.__key = key; }
  }
  if (seen && cur.__key !== undefined) groups.get(cur.__key).push(cur);
  return groups;
}

/**
 * Which note explains a given cycle? Previously the report walked `notes.cycleReasons` POSITIONALLY
 * across every batch (`reasons[n++]`). That is only correct when the array holds exactly one entry
 * per cycle, in order — and it does not, because notes.json is rewritten by the agent each session,
 * so a resumed engagement ends up with (say) two reasons describing batch 3 while the report has
 * four cycle rows. The result was a real hand-off document telling the reader that batch 1 had a
 * Playwright failure it never had. Mis-attribution is worse than no attribution.
 *
 * So: a KEYED object ("3.1", "3.2", or just "3") is looked up exactly. A flat array is used ONLY
 * when its length matches the total cycle count; otherwise every reason is dropped and the caller
 * says why. Never guess which cycle a note belongs to.
 */
export function cycleReasonLookup(notes, totalCycles) {
  const cr = notes && notes.cycleReasons;
  if (!cr) return { get: () => "", note: null };
  if (!Array.isArray(cr) && typeof cr === "object") {
    return { get: (batch, cycle) => cr[`${batch}.${cycle}`] ?? cr[String(batch)] ?? "", note: null };
  }
  if (Array.isArray(cr) && cr.length === totalCycles) {
    let i = 0;
    return { get: () => cr[i++] ?? "", note: null };
  }
  return {
    get: () => "",
    note: `${Array.isArray(cr) ? cr.length : 0} cycle note(s) were recorded but this run has ${totalCycles} cycle(s), so they cannot be matched to a cycle without guessing and are omitted here. Key them by batch and cycle (e.g. "3.1") in work/notes.json to have them appear.`,
  };
}
