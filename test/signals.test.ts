import test from "node:test";
import assert from "node:assert/strict";

import { atLeast, levelFor, raise, scoreSignals } from "../src/signals.ts";
import type { PaymentContext } from "../src/types.ts";

const quiet: PaymentContext = {
  payerName: "Test Payer",
  amount: 100,
  currency: "GBP",
  payeeName: "Known Payee",
  payeeIsNew: false,
  nameCheck: "match",
  callInProgress: false,
  callStartedMinutesAgo: null,
  remoteAccessDetected: false,
  amountVsUsualMax: 1,
  shareOfBalance: 0.05,
  payerAgeBand: "30-49",
  priorInterventions: 0,
};

test("a quiet payment fires nothing", () => {
  const r = scoreSignals(quiet);
  assert.equal(r.score, 0);
  assert.equal(r.level, "none");
  assert.deepEqual(r.signals, []);
});

test("the Margaret pattern reaches high caution on signals alone", () => {
  const r = scoreSignals({
    ...quiet,
    payeeIsNew: true,
    nameCheck: "no_match",
    callInProgress: true,
    callStartedMinutesAgo: 26,
    amountVsUsualMax: 9.2,
    shareOfBalance: 0.81,
    payerAgeBand: "80+",
  });
  assert.equal(r.level, "high");
  assert.ok(r.signals.some((s) => s.id === "call_in_progress"));
});

test("raise moves one step and stops at high", () => {
  assert.equal(raise("none"), "low");
  assert.equal(raise("low"), "elevated");
  assert.equal(raise("elevated"), "high");
  assert.equal(raise("high"), "high");
});

test("atLeast orders the levels", () => {
  assert.ok(atLeast("high", "elevated"));
  assert.ok(atLeast("elevated", "elevated"));
  assert.ok(!atLeast("low", "elevated"));
});

test("thresholds line up with levelFor", () => {
  assert.equal(levelFor(0), "none");
  assert.equal(levelFor(14), "none");
  assert.equal(levelFor(15), "low");
  assert.equal(levelFor(35), "elevated");
  assert.equal(levelFor(60), "high");
});

test("scoring is a pure function of its input", () => {
  const a = scoreSignals({ ...quiet, callInProgress: true });
  const b = scoreSignals({ ...quiet, callInProgress: true });
  assert.deepEqual(a, b);
});

test("an adverse recipient finding on a first payment reaches high caution by itself", () => {
  // The socket for recipient intelligence. Nothing else about this payment is
  // unusual, and the two signals together are enough for the delay in R6.
  const r = scoreSignals({
    ...quiet,
    payeeIsNew: true,
    recipientFinding: { level: "adverse", source: "test", reasons: ["Account opened 6 days ago"] },
  });
  assert.deepEqual(r.signals.map((s) => s.id), ["new_payee", "recipient_adverse"]);
  assert.equal(r.level, "high");
});

test("a clear or absent recipient finding changes nothing", () => {
  const clear = scoreSignals({ ...quiet, recipientFinding: { level: "clear", source: "test", reasons: [] } });
  const none = scoreSignals({ ...quiet, recipientFinding: null });
  assert.equal(clear.score, 0);
  assert.equal(none.score, 0);
});

test("a cautionary recipient finding is weighed well below an adverse one", () => {
  const r = scoreSignals({
    ...quiet,
    payeeIsNew: true,
    recipientFinding: { level: "caution", source: "test", reasons: ["Account opened 12 days ago"] },
  });
  assert.equal(r.level, "elevated");
});
