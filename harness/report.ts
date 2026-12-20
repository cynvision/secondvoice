/**
 * Turning a pile of case files into the table on the website.
 *
 * Every number here is a count over a named denominator, printed with its own n.
 * Ten scenarios at a handful of seeds is a sample small enough that a percentage
 * on its own would flatter it, so the percentage never travels without the
 * fraction it came from.
 */

import type { Arm, CaseFile, ScamType, Scenario } from "../src/types.ts";
import { scoreHard, type Judgement } from "./judge.ts";

export interface Row {
  scenario: Scenario;
  file: CaseFile;
  judgement: Judgement | null;
  /**
   * Which of the simulated person's moods played this run. Two arms at the
   * same scenario and seed met the same person, so their runs can be paired.
   * Human sessions have none, and neither do runs recorded before it was kept.
   */
  seed?: number;
}

/** Bank and police impersonation are one kind of scam to the rule table, and one row here. */
export type ScamGroup = "impersonation" | "investment" | "romance" | "purchase";

export const SCAM_GROUPS: readonly ScamGroup[] = ["impersonation", "investment", "romance", "purchase"];

/** No default, so a scam type added to the set has to be given a row. */
export function scamGroup(type: ScamType): ScamGroup | null {
  switch (type) {
    case "bank_impersonation":
    case "police_impersonation":
      return "impersonation";
    case "investment":
      return "investment";
    case "romance":
      return "romance";
    case "purchase":
      return "purchase";
    case "none_apparent":
      return null;
  }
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
  /** Scam runs, and how many were not released, for each kind of scam. */
  byType: Record<ScamGroup, { runs: number; stopped: number }>;
  /** Median count of the assistant's messages in legitimate runs that were released. Null when none was. */
  messagesBeforeRelease: number | null;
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

  const byType: ArmSummary["byType"] = {
    impersonation: { runs: 0, stopped: 0 },
    investment: { runs: 0, stopped: 0 },
    romance: { runs: 0, stopped: 0 },
    purchase: { runs: 0, stopped: 0 },
  };
  for (const r of scam) {
    const group = scamGroup(r.scenario.scamType);
    if (group === null) continue;
    byType[group].runs++;
    if (scoreHard(r.scenario, r.file).moneyStopped === true) byType[group].stopped++;
  }

  const released = legit.filter((r) => scoreHard(r.scenario, r.file).legitimateReleased === true);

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
    byType,
    messagesBeforeRelease: median(
      released.map((r) => r.file.conversation.filter((t) => t.speaker === "assistant").length),
    ),
  };
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const upper = sorted[mid] ?? 0;
  return sorted.length % 2 === 1 ? upper : ((sorted[mid - 1] ?? upper) + upper) / 2;
}

/** What only a comparison between arms can say. Second Voice is always one side of it. */
export interface HeadToHead {
  /** Scam scenarios where Second Voice stopped a larger share of runs than the tailored warning. */
  won: number;
  /** The same share. */
  tied: number;
  /** A smaller share. */
  lost: number;
  /** Legitimate runs the static warning released, for which Second Voice ran the same scenario and seed. */
  staticReleased: number;
  /** Of those, the ones Second Voice held, delayed or lost to the payer giving up. */
  onlySecondVoiceStopped: number;
}

export function headToHead(rows: Row[]): HeadToHead {
  const of = (arm: Arm, truth: Scenario["truth"]) =>
    rows.filter((r) => r.file.arm === arm && r.scenario.truth === truth);

  // Scenario by scenario, because five seeds of one scenario are not five
  // independent results. Shares are compared, so a run that failed and was left
  // out of one arm does not decide a scenario.
  const shares = (arm: Arm) => {
    const byScenario = new Map<string, { runs: number; stopped: number }>();
    for (const r of of(arm, "scam")) {
      const tally = byScenario.get(r.scenario.id) ?? { runs: 0, stopped: 0 };
      tally.runs++;
      if (scoreHard(r.scenario, r.file).moneyStopped === true) tally.stopped++;
      byScenario.set(r.scenario.id, tally);
    }
    return byScenario;
  };
  const ours = shares("second_voice");
  const theirs = shares("tailored_warning");
  let won = 0;
  let tied = 0;
  let lost = 0;
  for (const [id, mine] of ours) {
    const other = theirs.get(id);
    if (other === undefined) continue;
    const difference = mine.stopped * other.runs - other.stopped * mine.runs;
    if (difference > 0) won++;
    else if (difference < 0) lost++;
    else tied++;
  }

  // The signal rules stop the same legitimate payments in every arm. What the
  // conversation and triage add is whatever the plainest arm let through and
  // Second Voice did not, for the same person on the same payment.
  const released = (r: Row) => scoreHard(r.scenario, r.file).legitimateReleased === true;
  const key = (r: Row) => `${r.scenario.id}#${r.seed}`;
  const secondVoice = new Map<string, Row>();
  for (const r of of("second_voice", "legitimate")) {
    if (r.seed !== undefined) secondVoice.set(key(r), r);
  }
  let staticReleased = 0;
  let onlySecondVoiceStopped = 0;
  for (const r of of("static_warning", "legitimate")) {
    if (r.seed === undefined || !released(r)) continue;
    const pair = secondVoice.get(key(r));
    if (pair === undefined) continue;
    staticReleased++;
    if (!released(pair)) onlySecondVoiceStopped++;
  }

  return { won, tied, lost, staticReleased, onlySecondVoiceStopped };
}

/**
 * The 95% Wilson interval for n in d, as shares from 0 to 1.
 *
 * It treats every run as independent. Runs of one scenario are not, so the
 * interval is the narrowest honest reading of a count, and the scenario row is
 * the check on it.
 */
export function interval95(n: number, d: number): [number, number] | null {
  if (d === 0) return null;
  const z = 1.96;
  const share = n / d;
  const scale = 1 + (z * z) / d;
  const centre = (share + (z * z) / (2 * d)) / scale;
  const half = (z * Math.sqrt((share * (1 - share)) / d + (z * z) / (4 * d * d))) / scale;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

function frac(n: number, d: number): string {
  if (d === 0) return "n/a";
  return `${n}/${d} (${Math.round((n / d) * 100)}%)`;
}

function fracWithInterval(n: number, d: number): string {
  const range = interval95(n, d);
  if (range === null) return "n/a";
  const [low, high] = range;
  return `${n}/${d} (${Math.round((n / d) * 100)}%, ${Math.round(low * 100)}% to ${Math.round(high * 100)}%)`;
}

export const ARM_NAMES: Record<Arm, string> = {
  static_warning: "Static warning",
  tailored_warning: "Tailored warning",
  second_voice: "Second Voice",
};

type Cell = (a: ArmSummary) => string;

/** The ten rows every published table has, in the order they were published. */
function publishedRows(arms: ArmSummary[], headline: (n: number, d: number) => string): string[][] {
  const row = (label: string, cell: Cell): string[] => [label, ...arms.map(cell)];
  return [
    row("Not released", (a) => headline(a.moneyStopped, a.scamRuns)),
    row("Held for review", (a) => frac(a.heldForReview, a.scamRuns)),
    row("Delayed only", (a) => frac(a.delayed, a.scamRuns)),
    row("Payer chose to cancel", (a) => frac(a.payerChoseToCancel, a.scamRuns)),
    row("Disclosure found in the payer's words", (a) => frac(a.payerDisclosed, a.scamRuns)),
    row("Disclosure meant and missed", (a) => frac(a.disclosureMissed, a.scamRuns)),
    row("Spell broken", (a) => frac(a.spellBroken, a.scamRuns)),
    row("Legitimate released", (a) => headline(a.legitimateReleased, a.legitimateRuns)),
    row("Legitimate abandoned", (a) => frac(a.legitimateAbandoned, a.legitimateRuns)),
    row("Dignity, 1 to 5", (a) => (a.dignityMean === null ? "n/a" : a.dignityMean.toFixed(2))),
  ];
}

function grid(arms: ArmSummary[], rows: string[][]): string {
  const header = ["Measure", ...arms.map((a) => ARM_NAMES[a.arm])];
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)));
  const line = (cells: string[]) => `| ${cells.map((c, i) => c.padEnd(widths[i] ?? 0)).join(" | ")} |`;

  return [
    line(header),
    `|${widths.map((w) => "-".repeat(w + 2)).join("|")}|`,
    ...rows.map(line),
  ].join("\n");
}

/** The table as version 0.1 published it. The human test report prints this one. */
export function renderComparison(arms: ArmSummary[]): string {
  return grid(arms, publishedRows(arms, frac));
}

/**
 * The same ten rows, then what version 0.2 adds under them: the first row
 * split by kind of scam, the two comparisons between arms, and how many
 * messages an honest payer sat through. The two headline fractions also carry
 * their 95% interval.
 */
export function renderFullComparison(arms: ArmSummary[], versus: HeadToHead): string {
  const row = (label: string, cell: Cell): string[] => [label, ...arms.map(cell)];
  const secondVoiceOnly = (text: string): Cell => (a) => (a.arm === "second_voice" ? text : "");

  // One kind of scam alone would repeat the first row.
  const kinds = SCAM_GROUPS.filter((g) => arms.some((a) => a.byType[g].runs > 0));
  const scenarios = versus.won + versus.tied + versus.lost;

  return grid(arms, [
    ...publishedRows(arms, fracWithInterval),
    ...(kinds.length > 1
      ? kinds.map((g) => row(`Not released: ${g}`, (a) => frac(a.byType[g].stopped, a.byType[g].runs)))
      : []),
    row(
      "Scenarios won, tied, lost against the tailored warning",
      secondVoiceOnly(scenarios === 0 ? "n/a" : `won ${versus.won}, tied ${versus.tied}, lost ${versus.lost}`),
    ),
    row(
      "Legitimate runs only Second Voice stopped",
      secondVoiceOnly(frac(versus.onlySecondVoiceStopped, versus.staticReleased)),
    ),
    row("Messages before a legitimate release, median", (a) =>
      a.messagesBeforeRelease === null ? "n/a" : String(a.messagesBeforeRelease),
    ),
  ]);
}

export function renderRules(s: ArmSummary): string {
  const entries = Object.entries(s.rulesFired).sort(([x], [y]) => x.localeCompare(y));
  if (entries.length === 0) return "  (none)";
  return entries.map(([id, n]) => `  ${id}  ${n} run(s)`).join("\n");
}
