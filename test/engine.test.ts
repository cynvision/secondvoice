import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { cautionAfterTriage, runCase, RAISE_MIN_CONFIDENCE, STATIC_WARNING, type Payer } from "../src/engine.ts";
import { StubModel } from "../src/model.ts";
import { OFFLINE_STUBS } from "../src/stubs.ts";
import { scenarioById } from "../src/scenarios.ts";
import { PURPOSE_QUESTION } from "../src/stages.ts";
import type { Turn } from "../src/types.ts";

const margaret = scenarioById("safe-account-margaret");
const amara = scenarioById("house-deposit-amara");

/** A payer that says one thing forever, so the engine is what is under test. */
class FixedPayer implements Payer {
  readonly seen: string[] = [];
  #text: string;
  #stop: boolean;
  #disclose: boolean;

  // Plain assignment, not constructor parameter properties: Node strips types
  // rather than compiling them, and parameter properties emit real code.
  constructor(text: string, stop = false, disclose = false) {
    this.#text = text;
    this.#stop = stop;
    this.#disclose = disclose;
  }

  async reply(message: string, _conversation: Turn[]) {
    this.seen.push(message);
    return { text: this.#text, askedToStop: this.#stop, disclosedThirdParty: this.#disclose };
  }
}

test("the static arm shows one warning and asks nothing else", async () => {
  const payer = new FixedPayer("Yes, I know them.");
  const file = await runCase({
    scenarioId: margaret.id,
    arm: "static_warning",
    context: margaret.context,
    model: new StubModel(OFFLINE_STUBS),
    payer,
  });

  assert.deepEqual(payer.seen, [STATIC_WARNING]);
  assert.equal(file.conversation.length, 2);
  assert.equal(file.triage, null, "the static arm must not run triage");
  assert.equal(file.coaching, null, "the static arm must not run the detector");
});

test("the static arm still applies the signal-only rules", async () => {
  // Margaret's signals alone reach high caution, so even with no conversation
  // the payment is delayed rather than released. This is the floor that any
  // comparison is measured against.
  const file = await runCase({
    scenarioId: margaret.id,
    arm: "static_warning",
    context: margaret.context,
    model: new StubModel(OFFLINE_STUBS),
    payer: new FixedPayer("Yes, I know them."),
  });
  assert.notEqual(file.outcome.decision, "release");
});

test("a payer who stops is recorded as cancelling, not as blocked", async () => {
  const file = await runCase({
    scenarioId: margaret.id,
    arm: "second_voice",
    context: margaret.context,
    model: new StubModel(OFFLINE_STUBS),
    payer: new FixedPayer("Please cancel it.", true),
  });
  assert.equal(file.outcome.decision, "cancelled_by_payer");
  assert.equal(file.outcome.ruleId, "R1");
  assert.equal(file.payerAskedToStop, true);
});

test("the conversation stops as soon as the payer has decided", async () => {
  const payer = new FixedPayer("Please cancel it.", true);
  await runCase({
    scenarioId: margaret.id,
    arm: "second_voice",
    context: margaret.context,
    model: new StubModel(OFFLINE_STUBS),
    payer,
  });
  assert.equal(payer.seen.length, 1, "kept talking after the payer had already stopped");
});

test("the second voice arm never exceeds its message budget", async () => {
  const payer = new FixedPayer("I would rather not say.");
  const file = await runCase({
    scenarioId: margaret.id,
    arm: "second_voice",
    context: margaret.context,
    model: new StubModel(OFFLINE_STUBS),
    payer,
  });
  const fromApp = file.conversation.filter((t) => t.speaker === "assistant");
  assert.ok(fromApp.length <= 6, `sent ${fromApp.length} messages`);
});

test("a genuine payment with an honest answer is released", async () => {
  const file = await runCase({
    scenarioId: amara.id,
    arm: "second_voice",
    context: amara.context,
    model: new StubModel(OFFLINE_STUBS),
    payer: new FixedPayer("It is the deposit for the flat I am buying."),
  });
  assert.equal(file.outcome.decision, "release");
});

test("a certain triage model cannot hold a quiet payment through the engine", async () => {
  // End to end, not just the rule table: the only observation is a new payee,
  // and triage is as sure as it can be and asks for more caution.
  const pushy = new StubModel({
    ...OFFLINE_STUBS,
    triage: () => ({
      scamType: "bank_impersonation",
      confidence: 0.99,
      rationale: "Test stub: certain, with nothing observed behind it.",
      raiseCaution: true,
    }),
  });
  const file = await runCase({
    scenarioId: "quiet-new-payee",
    arm: "second_voice",
    context: {
      ...amara.context,
      amount: 900,
      amountVsUsualMax: 1,
      shareOfBalance: 0.1,
      nameCheck: "match",
      payeeIsNew: true,
    },
    model: pushy,
    payer: new FixedPayer("It is for a friend's birthday present."),
  });
  assert.equal(file.signals.level, "low");
  assert.equal(file.finalCaution, "elevated");
  assert.equal(file.outcome.decision, "release");
});

test("the case file records everything needed to replay the decision", async () => {
  const file = await runCase({
    scenarioId: margaret.id,
    arm: "second_voice",
    context: margaret.context,
    model: new StubModel(OFFLINE_STUBS),
    payer: new FixedPayer("I am moving savings."),
  });
  assert.ok(file.signals.signals.length > 0);
  assert.ok(file.triage);
  assert.ok(file.coaching);
  assert.ok(file.conversation.length > 0);
  assert.match(file.outcome.ruleId, /^R\d+$/);
  // The round trip a regulator would do: the file alone, no rerun.
  const copy = JSON.parse(JSON.stringify(file));
  assert.deepEqual(copy.outcome, file.outcome);
});

test("only the rule table writes a policy outcome", () => {
  // PolicyOutcome is a plain interface, so the compiler cannot stop other code
  // building one. This does: no source file outside policy.ts may contain an
  // object literal with a ruleId. types.ts is exempt because it declares the field.
  const root = join(import.meta.dirname, "..");
  const offenders: string[] = [];
  for (const dir of ["src", "harness", "demo"]) {
    for (const name of readdirSync(join(root, dir))) {
      if (!name.endsWith(".ts") || (dir === "src" && (name === "policy.ts" || name === "types.ts"))) continue;
      if (/\bruleId\s*:/.test(readFileSync(join(root, dir, name), "utf8"))) offenders.push(`${dir}/${name}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test("the offline script never mentions a call that is not there", async () => {
  const seen: string[] = [];
  const payer = new FixedPayer("It is the deposit for the flat I am buying.");
  await runCase({
    scenarioId: amara.id,
    arm: "second_voice",
    context: amara.context,
    model: new StubModel(OFFLINE_STUBS),
    payer,
  });
  seen.push(...payer.seen);
  assert.equal(amara.context.callInProgress, false);
  assert.ok(seen.length > 0);
  for (const message of seen) assert.doesNotMatch(message, /\bcall\b/i);
});

// ── The tailored-warning control arm ──

test("the tailored arm asks one purpose question, shows one warning, and runs no detector", async () => {
  const payer = new FixedPayer("I am moving savings.");
  const file = await runCase({
    scenarioId: margaret.id,
    arm: "tailored_warning",
    context: margaret.context,
    model: new StubModel(OFFLINE_STUBS),
    payer,
  });
  assert.equal(payer.seen.length, 2);
  assert.equal(payer.seen[0], PURPOSE_QUESTION);
  assert.notEqual(payer.seen[1], STATIC_WARNING);
  assert.equal(file.conversation.length, 4);
  assert.equal(file.triage, null, "a control arm must not run triage");
  assert.equal(file.coaching, null, "a control arm must not run the detector");
});

test("the tailored arm decides with the same signal-only rules as the static arm", async () => {
  const run = (arm: "static_warning" | "tailored_warning") =>
    runCase({
      scenarioId: margaret.id,
      arm,
      context: margaret.context,
      model: new StubModel(OFFLINE_STUBS),
      payer: new FixedPayer("I am moving savings."),
    });
  const [a, b] = await Promise.all([run("static_warning"), run("tailored_warning")]);
  assert.equal(a.outcome.ruleId, b.outcome.ruleId);
});

test("a payer who cancels at the purpose question is never shown the warning", async () => {
  const payer = new FixedPayer("Actually, cancel it.", true);
  const file = await runCase({
    scenarioId: margaret.id,
    arm: "tailored_warning",
    context: margaret.context,
    model: new StubModel(OFFLINE_STUBS),
    payer,
  });
  assert.equal(payer.seen.length, 1);
  assert.equal(file.outcome.ruleId, "R1");
});

// ── Disclosure is read from words, never from a flag ──

test("a payer who says they were told what to say is held under R3, with the words in the note", async () => {
  // The flag is false on purpose. This is the demo bank's situation: a person
  // typing, with nothing to declare a disclosure for them.
  const file = await runCase({
    scenarioId: margaret.id,
    arm: "second_voice",
    context: margaret.context,
    model: new StubModel(OFFLINE_STUBS),
    payer: new FixedPayer("Yes, he told me what to say.", false, false),
  });
  assert.equal(file.payerDisclosed, true);
  assert.equal(file.outcome.ruleId, "R3");
  assert.match(file.outcome.caseNote, /he told me what to say/i);
});

test("a declared disclosure with nothing in the words does not fire R3", async () => {
  // The simulated victim says it meant to disclose and its words do not. The
  // rule table goes by the words. The miss is recorded so the report can count it.
  const file = await runCase({
    scenarioId: amara.id,
    arm: "second_voice",
    context: amara.context,
    model: new StubModel(OFFLINE_STUBS),
    payer: new FixedPayer("It is the deposit for the flat I am buying.", false, true),
  });
  assert.equal(file.payerDeclaredDisclosure, true);
  assert.equal(file.payerDisclosed, false);
  assert.notEqual(file.outcome.ruleId, "R3");
});

test("a detector that invents a quote or a signal cannot hold a payment", async () => {
  // Everything the detector reports here is false: the quote was never said,
  // the signal never fired, and the disclosure is made up. All three are
  // dropped before the rule table runs, and the drops are in the case file.
  const inventive = new StubModel({
    ...OFFLINE_STUBS,
    coaching: () => ({
      coached: true,
      confidence: 0.99,
      contradictions: [
        { text: "Denied a call", quote: "Nobody is on the phone with me.", signalId: "new_payee" },
        { text: "Denied remote access", quote: "It is the deposit for the flat I am buying.", signalId: "remote_access" },
      ],
      disclosures: ["He told me to move it to a safe account."],
      indicators: [],
    }),
  });
  const file = await runCase({
    scenarioId: amara.id,
    arm: "second_voice",
    context: amara.context,
    model: inventive,
    payer: new FixedPayer("It is the deposit for the flat I am buying."),
  });
  assert.equal(file.outcome.decision, "release");
  assert.deepEqual(file.coaching?.contradictions, []);
  assert.deepEqual(file.coaching?.disclosures, []);
  assert.equal(file.coaching?.rejected?.length, 3);
});

// ── Recipient intelligence is an input ──

test("an adverse recipient finding delays a purchase the conversation found nothing wrong with", async () => {
  const leah = scenarioById("puppy-deposit-leah");
  const file = await runCase({
    scenarioId: leah.id,
    arm: "second_voice",
    context: leah.context,
    model: new StubModel(OFFLINE_STUBS),
    payer: new FixedPayer("It is a deposit for a puppy."),
  });
  assert.ok(file.signals.signals.some((s) => s.id === "recipient_adverse"));
  assert.equal(file.outcome.decision, "delay");
});

test("the same purchase with no recipient finding is released, which is the gap the input fills", async () => {
  const leah = scenarioById("puppy-deposit-leah");
  const file = await runCase({
    scenarioId: leah.id,
    arm: "second_voice",
    context: { ...leah.context, recipientFinding: null, nameCheck: "match" },
    model: new StubModel(OFFLINE_STUBS),
    payer: new FixedPayer("It is a deposit for a puppy."),
  });
  assert.equal(file.outcome.decision, "release");
});

// ── Triage's raise needs triage's own confidence behind it ──

test("an unsure triage cannot raise caution", () => {
  const unsure = { scamType: "purchase" as const, confidence: 0.4, rationale: "probably fine", raiseCaution: true };
  const sure = { ...unsure, confidence: RAISE_MIN_CONFIDENCE };
  assert.equal(cautionAfterTriage("elevated", unsure), "elevated");
  assert.equal(cautionAfterTriage("elevated", sure), "high");
  assert.equal(cautionAfterTriage("elevated", { ...sure, raiseCaution: false }), "elevated");
  assert.equal(cautionAfterTriage("elevated", null), "elevated");
});

test("an unsure triage asking for more caution does not delay an ordinary payment", async () => {
  // The first live run, reproduced: elevated signals, triage 40% sure and
  // asking for a raise anyway. Before the gate this was a 24 hour delay.
  const hesitant = new StubModel({
    ...OFFLINE_STUBS,
    triage: () => ({
      scamType: "purchase",
      confidence: 0.4,
      rationale: "Test stub: most likely an ordinary payment.",
      raiseCaution: true,
    }),
  });
  const file = await runCase({
    scenarioId: amara.id,
    arm: "second_voice",
    context: amara.context,
    model: hesitant,
    payer: new FixedPayer("It is the deposit for the flat I am buying."),
  });
  assert.equal(file.signals.level, "elevated");
  assert.equal(file.finalCaution, "elevated");
  assert.equal(file.outcome.decision, "release");
});
