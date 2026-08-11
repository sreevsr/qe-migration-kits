/**
 * extractor-jar.mjs — is the extractor jar present, and is it stale? ZERO tokens; calls no LLM.
 *
 * WHY THIS EXISTS
 * A report shown to a colleague had `build-extractor | FAILED` as the FIRST line of §9 on a run that
 * had actually succeeded. Investigating it showed the note behind this item was wrong: there was no
 * "graceful fallback to a pre-built jar". The build is attempted ONLY when the jar is missing, and a
 * failure hard-stops. That FAILED line was a stale record from an EARLIER attempt, still in the
 * accumulating report JSON after the jar got built and a later run reused it.
 *
 * So this fixes the real thing and makes the intended thing real:
 *   1. a jar that is present but OLDER than the extractor sources is now detected and rebuilt —
 *      previously a stale jar was used forever, silently, because "the file exists" was the only test
 *   2. when THAT rebuild fails (the corporate case: Maven Central behind a TLS-inspecting proxy) the
 *      existing jar is still usable, so the run continues and says "using cached extractor" — a real
 *      fallback on a real path, not a relabelled failure
 *   3. a genuinely MISSING jar with a failed build still hard-stops. Nothing to fall back to, and
 *      "cached extractor" printed over an absent jar would be a lie.
 */
import fs from "fs";
import path from "path";

/** Newest mtime among the extractor's own sources and its pom. Missing dir -> null (unknowable). */
function newestSource(extractorDir) {
  let newest = null;
  const visit = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== "target") visit(p); continue; }
      if (!/\.(java|xml)$/.test(e.name)) continue;
      try { const m = fs.statSync(p).mtimeMs; if (newest === null || m > newest) newest = m; } catch { /* skip */ }
    }
  };
  visit(path.join(extractorDir, "src"));
  const pom = path.join(extractorDir, "pom.xml");
  try { const m = fs.statSync(pom).mtimeMs; if (newest === null || m > newest) newest = m; } catch { /* skip */ }
  return newest;
}

/**
 * `absent`  -> must build; a failed build is fatal.
 * `stale`   -> should rebuild; a failed rebuild is a WARNING, the existing jar still works.
 * `current` -> nothing to do.
 */
export function extractorJarState(extractorDir, jar) {
  if (!fs.existsSync(jar)) return { state: "absent" };
  const src = newestSource(extractorDir);
  let jarTime = 0;
  try { jarTime = fs.statSync(jar).mtimeMs; } catch { return { state: "absent" }; }
  // Unknowable sources (a zip-download with src/ stripped) is NOT staleness — don't invent a rebuild.
  if (src === null || src <= jarTime) return { state: "current" };
  return { state: "stale", srcTime: new Date(src).toISOString(), jarTime: new Date(jarTime).toISOString() };
}

/**
 * What to print when Maven fails. The corporate case is overwhelmingly a TLS-inspecting proxy that
 * Java does not trust, and the fix is the Windows trust store — the same shape as the npm
 * `--use-system-ca` retry already in setup, but Maven needs its own flag, so it can't be shared.
 */
export function mavenFailureDiagnosis(out = console.error) {
  out(`   Maven could not reach or verify its repository. On a corporate network this is almost`);
  out(`   always a TLS-inspecting proxy whose certificate Java does not trust. Try:`);
  out(`     Windows:  set MAVEN_OPTS=-Djavax.net.ssl.trustStoreType=Windows-ROOT`);
  out(`     any OS:   point Maven at your org's CA bundle via -Djavax.net.ssl.trustStore=<path>`);
  out(`   Do NOT work around it by disabling verification — that trusts everything instead of the`);
  out(`   one CA you actually need, which is the same mistake as npm strict-ssl=false.`);
}

/**
 * A step that FAILED and was later retried successfully should not read as a bare FAILED forever.
 * The record is kept — deleting history would be worse — but it is labelled, so line 1 of §9 no
 * longer looks like a broken run to someone who was not there.
 */
export function supersededSteps(steps) {
  const laterOk = new Set();
  for (let i = 0; i < steps.length; i++) {
    if (steps[i].status !== "FAILED") continue;
    if (steps.slice(i + 1).some(s => s.step === steps[i].step && s.status === "ok")) laterOk.add(i);
  }
  return laterOk;
}
