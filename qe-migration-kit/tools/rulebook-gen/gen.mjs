#!/usr/bin/env node
/**
 * gen.mjs — generate the per-kit translation rulebooks from ONE rule pool, so the shared
 * translation rules can never drift between the TestNG and BDD kits again.
 *
 *   node gen.mjs generate [testng|bdd]   write the kit's 3 rulebooks (both kits if omitted)
 *   node gen.mjs check    [testng|bdd]    diff generated vs committed; exit 1 on any mismatch
 *
 * A rulebook trio per kit:
 *   SKILL.md                = shell/<kit>/frontmatter.txt      + BODY
 *   .github/copilot-*.md    = agent/CLAUDE.md (verbatim, live)  + shell/<kit>/part2-preamble.txt + BODY
 *   .cursor/rules           = byte-identical to copilot
 * where BODY = shell/<kit>/body-head.md + <manifest-ordered rules> + shell/<kit>/body-tail.md.
 *
 * Rules live in rules/rules.md; each rule emits its <kit> variant (or its unlabelled default).
 * Exit codes: 0 ok · 1 mismatch (check) · 2 bad usage · 3 source/pool error.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TESTNG_KIT = path.resolve(HERE, "..", "..");           // gen.mjs lives in <TESTNG_KIT>/tools/rulebook-gen
const argv = process.argv.slice(2);
const opt = (k, d = "") => { const i = argv.indexOf(k); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };

// Resolve the BDD kit as a sibling, exactly like init.mjs does.
const BDD_KIT = path.resolve(opt("--bdd-kit") || path.resolve(TESTNG_KIT, "..", "qe-bdd-migration-kit"));

const rd = (p) => fs.readFileSync(p, "utf8");
const die = (code, msg) => { console.error(`⛔ ${msg}`); process.exit(code); };

// ---- kit descriptors -------------------------------------------------------------------------
const KITS = {
  testng: {
    root: TESTNG_KIT,
    skill: "agent/.claude/skills/migrate-selenium-playwright/SKILL.md",
    claude: "agent/CLAUDE.md",
    copilot: "agent/.github/copilot-instructions.md",
    cursor: "agent/.cursor/rules",
    manifest: "testng.txt",
  },
  bdd: {
    root: BDD_KIT,
    skill: "agent/.claude/skills/migrate-cucumber-playwright/SKILL.md",
    claude: "agent/CLAUDE.md",
    copilot: "agent/.github/copilot-instructions.md",
    cursor: "agent/.cursor/rules",
    manifest: "bdd.txt",
  },
};

// ---- rule pool parser ------------------------------------------------------------------------
// Returns { id: { default: [lines], variants: { testng:[lines], bdd:[lines] } } }.
// A `<!-- rationale: … -->` block (single- or multi-line) is human-only and never captured.
function parsePool(text) {
  const rules = {};
  let cur = null, target = null, inRationale = false;
  const push = (line) => {
    if (!cur) return;                              // prose before the first rule marker
    (target === "default" ? rules[cur].default : rules[cur].variants[target]).push(line);
  };
  for (const line of text.split("\n")) {
    let m;
    if (inRationale) { if (/-->\s*$/.test(line)) inRationale = false; continue; }
    if ((m = line.match(/^<!--\s*rule:\s*([A-Za-z0-9_-]+)\s*-->\s*$/))) {
      cur = m[1]; target = "default"; rules[cur] = { default: [], variants: {} }; continue;
    }
    if ((m = line.match(/^<!--\s*variant:\s*([A-Za-z0-9_-]+)\s*-->\s*$/))) {
      target = m[1]; if (cur) rules[cur].variants[target] = []; continue;
    }
    if (/^<!--\s*rationale:/.test(line)) { if (!/-->\s*$/.test(line)) inRationale = true; continue; }
    push(line);
  }
  const trim = (a) => { const b = a.slice(); while (b.length && b[0] === "") b.shift();
    while (b.length && b[b.length - 1] === "") b.pop(); return b; };
  for (const id of Object.keys(rules)) {
    rules[id].default = trim(rules[id].default);
    for (const k of Object.keys(rules[id].variants)) rules[id].variants[k] = trim(rules[id].variants[k]);
  }
  return rules;
}

function emitRule(rules, id, kit) {
  const r = rules[id];
  if (!r) die(3, `manifest lists unknown rule id "${id}" (not in rules/rules.md)`);
  if (r.variants[kit] && r.variants[kit].length) return r.variants[kit];
  if (r.default.length) return r.default;
  die(3, `rule "${id}" has no ${kit} variant and no default body`);
}

function manifestIds(kit) {
  return rd(path.join(HERE, "manifests", KITS[kit].manifest))
    .split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
}

// ---- assembly --------------------------------------------------------------------------------
function build(kit) {
  const K = KITS[kit];
  const shell = (name) => rd(path.join(HERE, "shell", kit, name));
  const rules = parsePool(rd(path.join(HERE, "rules", "rules.md")));

  const rulesText = manifestIds(kit).map((id) => emitRule(rules, id, kit).join("\n")).join("\n") + "\n";
  const body = shell("body-head.md") + rulesText + shell("body-tail.md");

  const skill = shell("frontmatter.txt") + body;
  const claude = rd(path.join(K.root, K.claude));               // verbatim, read live
  const copilot = claude + shell("part2-preamble.txt") + body;

  return [
    { path: path.join(K.root, K.skill), content: skill },
    { path: path.join(K.root, K.copilot), content: copilot },
    { path: path.join(K.root, K.cursor), content: copilot },    // cursor == copilot, byte for byte
  ];
}

// first line that differs, for a readable check failure
function firstDiff(a, b) {
  const A = a.split("\n"), B = b.split("\n");
  for (let i = 0; i < Math.max(A.length, B.length); i++)
    if (A[i] !== B[i]) return { line: i + 1, want: A[i], got: B[i] };
  return null;
}

// ---- commands --------------------------------------------------------------------------------
const cmd = argv[0];
const kitArg = argv[1] && !argv[1].startsWith("--") ? argv[1] : null;
if (!["generate", "check"].includes(cmd) || (kitArg && !KITS[kitArg]))
  die(2, `usage: node gen.mjs <generate|check> [testng|bdd] [--bdd-kit <path>]`);
const kits = kitArg ? [kitArg] : ["testng", "bdd"];

if (cmd === "generate") {
  for (const kit of kits) for (const f of build(kit)) {
    fs.mkdirSync(path.dirname(f.path), { recursive: true });
    fs.writeFileSync(f.path, f.content);
    console.log(`  ✓ wrote ${path.relative(process.cwd(), f.path)}`);
  }
} else {
  let bad = 0;
  for (const kit of kits) for (const f of build(kit)) {
    const rel = path.relative(process.cwd(), f.path);
    let committed = null; try { committed = rd(f.path); } catch { committed = null; }
    if (committed === f.content) { console.log(`  ✓ ${rel}`); continue; }
    bad++;
    if (committed === null) { console.log(`  ✗ ${rel} — committed file missing`); continue; }
    const d = firstDiff(f.content, committed);
    console.log(`  ✗ ${rel} — differs at line ${d.line}\n      want: ${JSON.stringify(d.want)}\n      got : ${JSON.stringify(d.got)}`);
  }
  if (bad) die(1, `${bad} rulebook(s) differ from committed`);
  console.log("all rulebooks byte-identical to committed");
}
