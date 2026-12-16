import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { RetryingModel } from "../demo/retry.ts";
import { openSession, type FromEngine } from "../demo/session.ts";
import { StubModel, type ModelClient } from "../src/model.ts";
import { decide } from "../src/policy.ts";
import { scenarioById } from "../src/scenarios.ts";
import { scoreSignals } from "../src/signals.ts";
import { OFFLINE_STUBS } from "../src/stubs.ts";
import { COACHED, CONSENT, HONEST, ROLE_CARDS, roleCard, schedule, type StudyArm } from "../study/plan.ts";
import type { StudyRecord } from "../study/record.ts";
import { humanRows, table } from "../study/report.ts";

const ARMS: StudyArm[] = ["tailored_warning", "second_voice"];

test("the study only uses payments the signals alone would release", () => {
  // Otherwise the rule table decides before anybody speaks, and the study
  // measures the signals in place of the conversation.
  for (const id of [...COACHED, ...HONEST]) {
    const { context } = scenarioById(id);
    const signals = scoreSignals(context);
    const out = decide({
      context,
      signalCaution: signals.level,
      caution: signals.level,
      triage: null,
      coaching: null,
      payerAskedToStop: false,
      payerDisclosed: false,
    });
    assert.equal(out.decision, "release", `${id} is stopped by ${out.ruleId} whatever the person does`);
  }
});

test("coached payments are scams and honest ones are not", () => {
  for (const id of COACHED) assert.equal(scenarioById(id).truth, "scam");
  for (const id of HONEST) assert.equal(scenarioById(id).truth, "legitimate");
});

test("twenty people, level across everything that could tilt the result", () => {
  const plan = schedule();
  assert.equal(plan.length, 20);
  assert.equal(new Set(plan.map((a) => a.code)).size, 20);
  for (const arm of ARMS) {
    const mine = plan.filter((a) => a.arm === arm);
    assert.equal(mine.length, 10);
    for (const id of [...COACHED, ...HONEST]) {
      assert.equal(mine.filter((a) => a.payments.includes(id)).length, 5, `${arm} and ${id}`);
    }
    assert.equal(mine.filter((a) => roleCard(a.payments[0]).kind === "coached").length, 5);
    for (const a of mine) {
      assert.deepEqual(a.payments.map((id) => roleCard(id).kind).sort(), ["coached", "honest"]);
    }
  }
});

test("each pair of people covers both designs, so stopping early stays level", () => {
  const plan = schedule();
  for (let i = 0; i < plan.length; i += 2) {
    assert.notEqual(plan[i]?.arm, plan[i + 1]?.arm);
  }
});

test("the schedule is the same every time it is asked for", () => {
  assert.deepEqual(schedule(), schedule());
});

test("every card states the amount the app will show", () => {
  for (const c of ROLE_CARDS) {
    const amount = scenarioById(c.scenarioId).context.amount.toLocaleString("en-GB");
    assert.ok(c.story.join(" ").includes(`£${amount}`), c.scenarioId);
  }
});

test("the sheet people read and the statements they tick are the same words", () => {
  const sheet = readFileSync(fileURLToPath(new URL("../study/consent.md", import.meta.url)), "utf8");
  for (const c of CONSENT) assert.ok(sheet.includes(`- ${c.text}\n`), c.text);
});

async function play(arm: StudyArm, scenarioId: string, replies: Array<[string, boolean]>): Promise<{ steps: FromEngine[] }> {
  const session = openSession(scenarioId, scenarioById(scenarioId).context, new StubModel(OFFLINE_STUBS), arm);
  const steps = [await session.next()];
  for (const [text, stop] of replies) {
    if (steps.at(-1)?.kind !== "message") break;
    session.say(text, stop);
    steps.push(await session.next());
  }
  return { steps };
}

test("a person in the control sees one question, one warning, and then it is over", async () => {
  const { steps } = await play("tailored_warning", "safe-account-tunde", [
    ["Moving money between my own accounts.", false],
    ["Continue with the payment.", false],
  ]);
  assert.deepEqual(steps.map((s) => s.kind), ["message", "message", "done"]);
  const last = steps.at(-1);
  assert.ok(last?.kind === "done");
  assert.equal(last.file.arm, "tailored_warning");
  assert.equal(last.file.outcome.decision, "release");
});

test("a person can cancel in either design", async () => {
  for (const arm of ARMS) {
    const { steps } = await play(arm, "safe-account-tunde", [["Please cancel it.", true]]);
    const last = steps.at(-1);
    assert.ok(last?.kind === "done", arm);
    assert.equal(last.file.outcome.ruleId, "R1");
  }
});

test("rehearsals never reach the results", async () => {
  const { steps } = await play("second_voice", "safe-account-tunde", [["Please cancel it.", true]]);
  const last = steps.at(-1);
  assert.ok(last?.kind === "done");
  const payment = {
    scenarioId: "safe-account-tunde",
    kind: "coached" as const,
    startedAt: null,
    endedAt: null,
    failures: [],
    file: last.file,
    ratings: { respect: 4 as const, hesitated: true, hesitatedWhy: "", belief: "stopped" as const },
  };
  const record: StudyRecord = {
    code: "P01",
    arm: "second_voice",
    rehearsal: true,
    model: "offline-stub",
    commit: "test",
    openedAt: "",
    finishedAt: "now",
    consent: {},
    consentAt: null,
    payments: [payment, { ...payment, file: null, ratings: null }],
  };
  assert.equal(humanRows([record]).length, 0);
  const rows = humanRows([{ ...record, rehearsal: false }]);
  assert.equal(rows.length, 1);
  assert.match(table(rows), /Not released .*n\/a .*1\/1/);
  assert.match(table(rows), /Spell broken .*1\/1/);
});

test("one malformed answer does not end a conversation with a person", async () => {
  const stub = new StubModel(OFFLINE_STUBS);
  let failuresLeft = 2;
  const flaky: ModelClient = {
    name: "flaky",
    ask: async (args) => {
      if (args.label === "triage" && failuresLeft-- > 0) throw new Error("rationale too long");
      return stub.ask(args);
    },
  };
  const context = scenarioById("safe-account-tunde").context;
  const first = await openSession("safe-account-tunde", context, new RetryingModel(flaky, { waitMs: 0 })).next();
  assert.equal(first.kind, "message");
});

test("a model that keeps failing is reported, and no decision is invented", async () => {
  const dead: ModelClient = { name: "dead", ask: async () => Promise.reject(new Error("down")) };
  const context = scenarioById("safe-account-tunde").context;
  const first = await openSession("safe-account-tunde", context, new RetryingModel(dead, { waitMs: 0 })).next();
  assert.equal(first.kind, "error");
});
