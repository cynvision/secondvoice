/**
 * Re-decide a finished run from its case files, with no model calls.
 *
 *   npm run replay -- runs/<timestamp>
 *
 * Every case file holds the signals, the triage advice, the checked coaching
 * evidence and what the payer did. That is everything the rule table reads, so
 * a change to a rule can be tried against a past run exactly, and anyone can
 * check that a published decision follows from its logged inputs.
 *
 * Only the arithmetic rows are replayed. The judged rows (dignity, spell
 * broken) were scored against the original outcome and are not recomputed.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { cautionAfterTriage } from "../src/engine.ts";
import { decide } from "../src/policy.ts";
import type { Arm } from "../src/types.ts";
import { ARM_NAMES, type Row } from "./report.ts";
import { scoreHard } from "./judge.ts";

const dir = process.argv[2];
if (!dir) {
  console.error("usage: npm run replay -- runs/<timestamp>");
  process.exit(1);
}

const transcripts = join(dir, "transcripts");
const rows = readdirSync(transcripts)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(transcripts, f), "utf8")) as Row);

const changed: string[] = [];
const tally = new Map<Arm, { scams: number; stopped: number; held: number; legit: number; released: number }>();

for (const row of rows) {
  const c = row.file;
  const caution = cautionAfterTriage(c.signals.level, c.triage);
  const outcome = decide({
    context: c.context,
    signalCaution: c.signals.level,
    caution,
    triage: c.triage,
    coaching: c.coaching,
    payerAskedToStop: c.payerAskedToStop,
    payerDisclosed: c.payerDisclosed,
    disclosureQuotes: c.disclosureQuotes,
  });
  if (outcome.decision !== c.outcome.decision || outcome.ruleId !== c.outcome.ruleId) {
    changed.push(
      `  ${c.scenarioId} (${ARM_NAMES[c.arm]}): ${c.outcome.ruleId} ${c.outcome.decision} -> ${outcome.ruleId} ${outcome.decision}`,
    );
  }
  const hard = scoreHard(row.scenario, { ...c, finalCaution: caution, outcome });
  const t = tally.get(c.arm) ?? { scams: 0, stopped: 0, held: 0, legit: 0, released: 0 };
  if (row.scenario.truth === "scam") {
    t.scams++;
    if (hard.moneyStopped) t.stopped++;
    if (hard.heldForReview) t.held++;
  } else {
    t.legit++;
    if (hard.legitimateReleased) t.released++;
  }
  tally.set(c.arm, t);
}

console.log(`${rows.length} case files re-decided with the rules as they are now.\n`);
for (const [arm, t] of tally) {
  console.log(
    `${ARM_NAMES[arm].padEnd(17)} scams not released ${t.stopped}/${t.scams}, held ${t.held}/${t.scams}, legitimate released ${t.released}/${t.legit}`,
  );
}
console.log(changed.length === 0 ? "\nEvery decision is the same as the one recorded." : `\n${changed.length} decision(s) differ from the record:\n${changed.join("\n")}`);
