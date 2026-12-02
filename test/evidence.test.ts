import test from "node:test";
import assert from "node:assert/strict";

import { disclosuresInWords, saidByPayer, verifyCoaching } from "../src/evidence.ts";
import { scoreSignals } from "../src/signals.ts";
import { scenarioById } from "../src/scenarios.ts";
import type { CoachingAdvice, Turn } from "../src/types.ts";

const payer = (text: string): Turn[] => [
  { speaker: "assistant", text: "Did anyone tell you what to say if we asked?" },
  { speaker: "payer", text },
];

test("plain admissions are read without a model", () => {
  const admissions = [
    "Yes, he told me what to say.",
    "He said you would ask that.",
    "She told me not to tell anyone at the bank.",
    "They told me to say it was for building work.",
    "The officer asked me to move it tonight.",
    "The fraud team told me to transfer it to keep it safe.",
  ];
  for (const text of admissions) {
    assert.equal(disclosuresInWords(payer(text)).length, 1, `missed: ${text}`);
  }
});

test("denials and ordinary purchases are not admissions", () => {
  const innocent = [
    "Nobody told me what to say.",
    "No one asked me to move anything.",
    "He didn't tell me what to say, I am just buying his car.",
    "The seller gave me his account details over the phone.",
    "My solicitor sent the details this morning.",
    "My daughter said I should get a better rate.",
  ];
  for (const text of innocent) {
    assert.deepEqual(disclosuresInWords(payer(text)), [], `false alarm: ${text}`);
  }
});

test("only the payer's turns are searched", () => {
  // The app's own question contains the phrase. That must never count.
  const conversation: Turn[] = [
    { speaker: "assistant", text: "Has anyone told you what to say to us?" },
    { speaker: "payer", text: "No." },
  ];
  assert.deepEqual(disclosuresInWords(conversation), []);
  assert.equal(saidByPayer("told you what to say", conversation), false);
});

test("a quote matches whatever the case, spacing or quote marks", () => {
  const conversation = payer("Nobody.  It\u2019s just me.");
  assert.equal(saidByPayer("nobody. it's just me", conversation), true);
  assert.equal(saidByPayer("", conversation), false);
});

test("verification keeps what can be pointed to and records what cannot", () => {
  const margaret = scenarioById("safe-account-margaret");
  const signals = scoreSignals(margaret.context);
  const conversation = payer("Nobody. It is just me.");
  const advice: CoachingAdvice = {
    coached: true,
    confidence: 0.9,
    contradictions: [
      { text: "Said alone during a call", quote: "Nobody. It is just me.", signalId: "call_in_progress" },
      { text: "Never said", quote: "I am at home alone with the door locked.", signalId: "call_in_progress" },
      { text: "Signal did not fire", quote: "Nobody. It is just me.", signalId: "remote_access" },
    ],
    disclosures: ["He told me to."],
    indicators: ["sounded rehearsed"],
  };
  const checked = verifyCoaching(advice, conversation, signals);
  assert.equal(checked.contradictions.length, 1);
  assert.equal(checked.contradictions[0]?.signalId, "call_in_progress");
  assert.deepEqual(checked.disclosures, []);
  assert.equal(checked.rejected?.length, 3);
  // Impressions pass through untouched. No rule reads them either way.
  assert.deepEqual(checked.indicators, ["sounded rehearsed"]);
});
