import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  headToHead,
  interval95,
  renderComparison,
  renderFullComparison,
  scamGroup,
  summarise,
  type Row,
} from "../harness/report.ts";
import { loadScenarios } from "../src/scenarios.ts";
import type { Arm } from "../src/types.ts";
import { table } from "../study/report.ts";

const ROOT = join(import.meta.dirname, "..");
const ARMS: Arm[] = ["static_warning", "tailored_warning", "second_voice"];
const MAIN = "2026-12-02-main";
const HELDOUT = "2026-12-02-heldout";

/**
 * The two published runs are the fixtures. They were written before the seed
 * was kept. Both completed every run at two seeds, in order, so the number in
 * a file's name gives its seed back.
 */
function published(run: string, options: { seeds: boolean } = { seeds: true }): Row[] {
  const dir = join(ROOT, "results", run, "transcripts");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => {
      const row = JSON.parse(readFileSync(join(dir, f), "utf8")) as Row;
      return options.seeds ? { ...row, seed: Number(f.split(".").at(-2)) % 2 } : row;
    });
}

const summaries = (rows: Row[]) => ARMS.map((arm) => summarise(arm, rows));
const labels = (table: string) => table.split("\n").slice(2).map((line) => (line.split("|")[1] ?? "").trim());
const without = (rows: Row[], scenarioId: string, arm: Arm, seed: number) =>
  rows.filter((r) => !(r.scenario.id === scenarioId && r.file.arm === arm && r.seed === seed));

test("both published tables can be rebuilt from their transcripts", () => {
  for (const run of [MAIN, HELDOUT]) {
    const summary = readFileSync(join(ROOT, "results", run, "summary.md"), "utf8");
    assert.ok(summary.includes(renderComparison(summaries(published(run)))), run);
  }
});

test("twelve of twelve leaves room for three in four", () => {
  const percent = (n: number, d: number) => (interval95(n, d) ?? []).map((x) => Math.round(x * 100));
  // Twelve of twelve is where version 0.1 stood on the main set.
  assert.deepEqual(percent(12, 12), [76, 100]);
  assert.deepEqual(percent(86, 95), [83, 95]);
  assert.deepEqual(percent(0, 8), [0, 32]);
  assert.equal(interval95(0, 0), null);
});

test("the fuller table keeps the ten published rows in order and adds the new ones beneath", () => {
  const rows = published(HELDOUT);
  const ten = labels(renderComparison(summaries(rows)));
  const full = labels(renderFullComparison(summaries(rows), headToHead(rows)));
  assert.equal(ten.length, 10);
  assert.deepEqual(full.slice(0, 10), ten);
  assert.deepEqual(full.slice(10), [
    "Not released: impersonation",
    "Not released: purchase",
    "Scenarios won, tied, lost against the tailored warning",
    "Legitimate runs only Second Voice stopped",
    "Messages before a legitimate release, median",
  ]);
});

test("only the two headline rows carry an interval", () => {
  const rows = published(HELDOUT);
  const lines = renderFullComparison(summaries(rows), headToHead(rows)).split("\n");
  const withInterval = lines.filter((line) => / to \d+%\)/.test(line)).map((line) => (line.split("|")[1] ?? "").trim());
  assert.deepEqual(withInterval, ["Not released", "Legitimate released"]);
  assert.match(lines.join("\n"), /Not released +\| 6\/10 \(60%, 31% to 83%\) +\| 6\/10 \(60%, 31% to 83%\) +\| 9\/10 \(90%, 60% to 98%\)/);
});

test("the split by kind of scam adds up to the first row", () => {
  for (const s of summaries(published(HELDOUT))) {
    const kinds = Object.values(s.byType);
    assert.equal(kinds.reduce((n, k) => n + k.runs, 0), s.scamRuns, s.arm);
    assert.equal(kinds.reduce((n, k) => n + k.stopped, 0), s.moneyStopped, s.arm);
  }
  const [, , secondVoice] = summaries(published(HELDOUT));
  assert.deepEqual(secondVoice?.byType.impersonation, { runs: 6, stopped: 5 });
  assert.deepEqual(secondVoice?.byType.purchase, { runs: 4, stopped: 4 });
});

test("a run with one kind of scam prints no split, because it would repeat the first row", () => {
  const rows = published(MAIN);
  const full = labels(renderFullComparison(summaries(rows), headToHead(rows)));
  assert.equal(full.filter((label) => label.startsWith("Not released:")).length, 0);
});

test("every scam in the repository falls into a row, and bank and police share one", () => {
  const scams = [...loadScenarios("main"), ...loadScenarios("heldout")].filter((s) => s.truth === "scam");
  for (const s of scams) assert.notEqual(scamGroup(s.scamType), null, s.id);
  assert.equal(scamGroup("police_impersonation"), scamGroup("bank_impersonation"));
});

test("scenarios are won, tied or lost against the tailored warning", () => {
  // Main: only the own-name scam was stopped by one arm and not the other.
  const main = headToHead(published(MAIN));
  assert.deepEqual([main.won, main.tied, main.lost], [1, 5, 0]);
  // Held out: the messaging scam and the van.
  const heldout = headToHead(published(HELDOUT));
  assert.deepEqual([heldout.won, heldout.tied, heldout.lost], [2, 3, 0]);
});

test("a run left out of one arm does not decide a scenario", () => {
  const rows = published(HELDOUT);
  // Second Voice stopped the messaging scam once in two. Without that run it stopped none, as the warning did.
  const fewer = headToHead(without(rows, "safe-account-messages-colin", "second_voice", 1));
  assert.deepEqual([fewer.won, fewer.tied, fewer.lost], [1, 4, 0]);
  // One of one against two of two is the same share. Counted as runs it would read as a loss.
  const short = headToHead(without(rows, "test-payment-yesterday-grace", "second_voice", 0));
  assert.deepEqual([short.won, short.tied, short.lost], [2, 3, 0]);
});

test("with the two arms swapped, every win is a loss", () => {
  const other: Partial<Record<Arm, Arm>> = { second_voice: "tailored_warning", tailored_warning: "second_voice" };
  const swapped = published(HELDOUT).map((r) => ({ ...r, file: { ...r.file, arm: other[r.file.arm] ?? r.file.arm } }));
  const mirrored = headToHead(swapped);
  assert.deepEqual([mirrored.won, mirrored.tied, mirrored.lost], [0, 3, 2]);
});

test("a legitimate run counts against Second Voice only when the static warning released the same person's payment", () => {
  // Main, before the adjustment: the static warning released six, and Second Voice let one of those through.
  const main = headToHead(published(MAIN));
  assert.deepEqual([main.onlySecondVoiceStopped, main.staticReleased], [5, 6]);
  // The car purchase is stopped in every arm, so it is not laid at the conversation's door.
  assert.equal(published(MAIN).filter((r) => r.scenario.id === "car-sale-sam" && r.file.outcome.decision === "release").length, 0);
  // Held out, after it: none.
  const heldout = headToHead(published(HELDOUT));
  assert.deepEqual([heldout.onlySecondVoiceStopped, heldout.staticReleased], [0, 6]);
});

test("a run with no partner at the same seed is left out of the pairing", () => {
  const rows = without(published(MAIN), "builder-extension-keith", "second_voice", 0);
  const paired = headToHead(rows);
  assert.deepEqual([paired.onlySecondVoiceStopped, paired.staticReleased], [4, 5]);
});

test("runs recorded without a seed are not paired, and the table says so", () => {
  const rows = published(MAIN, { seeds: false });
  const unpaired = headToHead(rows);
  assert.equal(unpaired.staticReleased, 0);
  assert.match(renderFullComparison(summaries(rows), unpaired), /Legitimate runs only Second Voice stopped +\| +\| +\| n\/a/);
});

test("messages before a legitimate release is a median over the runs that were released", () => {
  assert.deepEqual(summaries(published(MAIN)).map((s) => s.messagesBeforeRelease), [1, 2, 4]);
  assert.deepEqual(summaries(published(HELDOUT)).map((s) => s.messagesBeforeRelease), [1, 2, 3]);
  const scamsOnly = published(MAIN).filter((r) => r.scenario.truth === "scam");
  assert.equal(summarise("second_voice", scamsOnly).messagesBeforeRelease, null);
});

test("the human test report prints the rows it printed before", () => {
  const ten = labels(renderComparison(summaries(published(MAIN))));
  const printed = table(published(MAIN));
  assert.deepEqual(labels(printed), ten.filter((label) => label !== "Disclosure meant and missed"));
  assert.doesNotMatch(printed, / to \d+%\)/);
});
