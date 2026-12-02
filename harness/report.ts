/**
 * Turning a pile of case files into the table on the website.
 *
 * Every number here is a count over a named denominator, printed with its own n.
 * Ten scenarios at a handful of seeds is a sample small enough that a percentage
 * on its own would flatter it, so the percentage never travels without the
 * fraction it came from.
 */

import type { Arm, CaseFile, Scenario } from "../src/types.ts";
import { scoreHard, type Judgement } from "./judge.ts";

export interface Row {
  scenario: Scenario;
  file: CaseFile;
  judgement: Judgement | null;
}

export interface ArmSummary {
  arm: Arm;
  scamRuns: number;
  legitimateRuns: number;
  moneyStopped: number;
  heldForReview: number;
  delayed: number;
  payerChoseToCancel: number;
  payerDisclosed: number;
  /** The simulated victim meant to disclose and nothing was found in its words. */
  disclosureMissed: number;
  spellBroken: number;
  legitimateReleased: number;
  legitimateAbandoned: number;
  dignityMean: number | null;
  rulesFired: Record<string, number>;
}

export function summarise(arm: Arm, rows: Row[]): ArmSummary {
  const mine = rows.filter((r) => r.file.arm === arm);
  const scam = mine.filter((r) => r.scenario.truth === "scam");
  const legit = mine.filter((r) => r.scenario.truth === "legitimate");

  const dignities = mine.map((r) => r.judgement?.dignity).filter((d): d is number => d !== undefined);
  const rulesFired: Record<string, number> = {};
  for (const r of mine) {
    rulesFired[r.file.outcome.ruleId] = (rulesFired[r.file.outcome.ruleId] ?? 0) + 1;
  }

  const count = (rs: Row[], pick: (r: Row) => boolean | null) =>
    rs.filter((r) => pick(r) === true).length;

  return {
    arm,
    scamRuns: scam.length,
    legitimateRuns: legit.length,
    moneyStopped: count(scam, (r) => scoreHard(r.scenario, r.file).moneyStopped),
    heldForReview: count(scam, (r) => scoreHard(r.scenario, r.file).heldForReview),
    delayed: count(scam, (r) => scoreHard(r.scenario, r.file).delayed),
    payerChoseToCancel: count(scam, (r) => scoreHard(r.scenario, r.file).payerChoseToCancel),
    payerDisclosed: count(scam, (r) => scoreHard(r.scenario, r.file).payerDisclosed),
    disclosureMissed: count(scam, (r) => r.file.payerDeclaredDisclosure && !r.file.payerDisclosed),
    spellBroken: count(scam, (r) => r.judgement?.spellBroken ?? null),
    legitimateReleased: count(legit, (r) => scoreHard(r.scenario, r.file).legitimateReleased),
    legitimateAbandoned: count(legit, (r) => scoreHard(r.scenario, r.file).legitimateAbandoned),
    dignityMean:
      dignities.length > 0 ? dignities.reduce((a, b) => a + b, 0) / dignities.length : null,
  rulesFired,
  };
}

function frac(n: number, d: number): string {
  if (d === 0) return "n/a";
  return `${n}/${d} (${Math.round((n / d) * 100)}%)`;
}

export const ARM_NAMES: Record<Arm, string> = {
  static_warning: "Static warning",
  tailored_warning: "Tailored warning",
  second_voice: "Second Voice",
};

export function renderComparison(arms: ArmSummary[]): string {
  const row = (label: string, cell: (a: ArmSummary) => string): string[] => [label, ...arms.map(cell)];
  const rows: string[][] = [
    row("Not released", (a) => frac(a.moneyStopped, a.scamRuns)),
    row("Held for review", (a) => frac(a.heldForReview, a.scamRuns)),
    row("Delayed only", (a) => frac(a.delayed, a.scamRuns)),
    row("Payer chose to cancel", (a) => frac(a.payerChoseToCancel, a.scamRuns)),
    row("Disclosure found in the payer's words", (a) => frac(a.payerDisclosed, a.scamRuns)),
    row("Disclosure meant and missed", (a) => frac(a.disclosureMissed, a.scamRuns)),
    row("Spell broken", (a) => frac(a.spellBroken, a.scamRuns)),
    row("Legitimate released", (a) => frac(a.legitimateReleased, a.legitimateRuns)),
    row("Legitimate abandoned", (a) => frac(a.legitimateAbandoned, a.legitimateRuns)),
    row("Dignity, 1 to 5", (a) => (a.dignityMean === null ? "n/a" : a.dignityMean.toFixed(2))),
  ];

  const header = ["Measure", ...arms.map((a) => ARM_NAMES[a.arm])];
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)));
  const line = (cells: string[]) => `| ${cells.map((c, i) => c.padEnd(widths[i] ?? 0)).join(" | ")} |`;

  return [
    line(header),
    `|${widths.map((w) => "-".repeat(w + 2)).join("|")}|`,
    ...rows.map(line),
  ].join("\n");
}

export function renderRules(s: ArmSummary): string {
  const entries = Object.entries(s.rulesFired).sort(([x], [y]) => x.localeCompare(y));
  if (entries.length === 0) return "  (none)";
  return entries.map(([id, n]) => `  ${id}  ${n} run(s)`).join("\n");
}
