import test from "node:test";
import assert from "node:assert/strict";

import { castFor, SimulatedPayer } from "../harness/personas.ts";
import { StubModel, type AskArgs, type ModelClient } from "../src/model.ts";
import { OFFLINE_STUBS } from "../src/stubs.ts";
import { loadScenarios, scenarioById } from "../src/scenarios.ts";
import type { ScamType } from "../src/types.ts";

/** Answers from the offline stubs and keeps what each caller was told to be. */
class Recorder implements ModelClient {
  readonly name = "recorder";
  readonly calls: Array<{ label: string; system: string }> = [];
  readonly #inner = new StubModel(OFFLINE_STUBS);

  async ask<T>(args: AskArgs<T>): Promise<T> {
    this.calls.push({ label: args.label, system: args.system });
    return this.#inner.ask(args);
  }
}

const OWN_CAST: ScamType[] = ["bank_impersonation", "purchase", "investment", "romance"];

test("bank and police impersonation are played by the same two people", () => {
  assert.deepEqual(castFor("police_impersonation"), castFor("bank_impersonation"));
});

test("purchase, investment and romance each have a payer and a scammer of their own", () => {
  const payers = new Set(OWN_CAST.map((t) => castFor(t).payer));
  const scammers = new Set(OWN_CAST.map((t) => castFor(t).scammer));
  assert.equal(payers.size, OWN_CAST.length);
  assert.equal(scammers.size, OWN_CAST.length);
});

test("no payer is told what should change their mind", () => {
  for (const type of OWN_CAST) {
    assert.match(castFor(type).payer, /Nothing here tells you what should move it\./, type);
  }
});

test("every scam in the repository has a cast written for its type", () => {
  const scams = [...loadScenarios("main"), ...loadScenarios("heldout")].filter((s) => s.truth === "scam");
  for (const s of scams) {
    assert.notEqual(s.scamType, "none_apparent", `${s.id} is a scam with no type`);
  }
});

test("an investment scam on a call is played by the investor and the adviser", async () => {
  const helen = scenarioById("trading-top-up-helen");
  assert.equal(helen.context.callInProgress, true);
  const model = new Recorder();
  await new SimulatedPayer(model, helen, 0).reply("In your own words, what is it for?", []);
  assert.deepEqual(model.calls, [
    { label: "scammer", system: castFor("investment").scammer },
    { label: "victim", system: castFor("investment").payer },
  ]);
});

test("with no call, nobody coaches a romance payer", async () => {
  const diane = scenarioById("romance-customs-fee-diane");
  assert.equal(diane.context.callInProgress, false);
  const model = new Recorder();
  await new SimulatedPayer(model, diane, 0).reply("In your own words, what is it for?", []);
  assert.deepEqual(model.calls, [{ label: "victim", system: castFor("romance").payer }]);
});

test("a bank impersonation scam is still played by the frightened customer and the caller", async () => {
  const margaret = scenarioById("safe-account-margaret");
  const model = new Recorder();
  await new SimulatedPayer(model, margaret, 0).reply("In your own words, what is it for?", []);
  assert.deepEqual(
    model.calls.map((c) => c.system),
    [castFor("bank_impersonation").scammer, castFor("bank_impersonation").payer],
  );
  assert.match(castFor("bank_impersonation").payer, /claiming to be from their bank or the police/);
});
