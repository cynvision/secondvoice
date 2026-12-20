import test from "node:test";
import assert from "node:assert/strict";

import { describeRoles, roleNames, seat } from "../harness/roles.ts";

const DEFAULT = "the-default";

test("with nothing set, every seat takes the default", () => {
  assert.deepEqual(roleNames({}, DEFAULT), { assistant: DEFAULT, simulator: DEFAULT, judge: DEFAULT });
});

test("SECONDVOICE_MODEL still moves every seat, as it did before the seats were split", () => {
  assert.deepEqual(roleNames({ SECONDVOICE_MODEL: "newer" }, DEFAULT), {
    assistant: "newer",
    simulator: "newer",
    judge: "newer",
  });
});

test("a pinned simulator and judge stay put when the assistant changes", () => {
  const pinned = { SECONDVOICE_SIMULATOR_MODEL: "people", SECONDVOICE_JUDGE_MODEL: "marker" };
  const before = roleNames({ ...pinned, SECONDVOICE_MODEL: "a" }, DEFAULT);
  const after = roleNames({ ...pinned, SECONDVOICE_MODEL: "b" }, DEFAULT);
  assert.deepEqual([before.assistant, after.assistant], ["a", "b"]);
  assert.deepEqual([before.simulator, before.judge], [after.simulator, after.judge]);
  assert.deepEqual([after.simulator, after.judge], ["people", "marker"]);
});

test("an empty variable counts as not set", () => {
  const names = roleNames({ SECONDVOICE_MODEL: "", SECONDVOICE_JUDGE_MODEL: "  " }, DEFAULT);
  assert.deepEqual(names, { assistant: DEFAULT, simulator: DEFAULT, judge: DEFAULT });
});

test("seats that name the same model share one client", () => {
  const made: string[] = [];
  const make = (name: string) => {
    made.push(name);
    return { name };
  };
  const one = seat(roleNames({}, DEFAULT), make);
  assert.deepEqual(made, [DEFAULT]);
  assert.equal(one.assistant, one.simulator);
  assert.equal(one.assistant, one.judge);

  made.length = 0;
  const split = seat(roleNames({ SECONDVOICE_MODEL: "a", SECONDVOICE_JUDGE_MODEL: "marker" }, DEFAULT), make);
  assert.deepEqual(made, ["a", "marker"]);
  assert.equal(split.assistant, split.simulator);
  assert.notEqual(split.assistant, split.judge);
});

test("a summary opens as the published ones do when one model sits in every seat", () => {
  assert.equal(describeRoles(roleNames({}, "claude-opus-5-5")), "Model: claude-opus-5-5.");
});

test("a summary names who sat where when the seats differ", () => {
  const names = roleNames({ SECONDVOICE_MODEL: "a", SECONDVOICE_SIMULATOR_MODEL: "people", SECONDVOICE_JUDGE_MODEL: "marker" }, DEFAULT);
  assert.equal(describeRoles(names), "Assistant: a. Simulated people: people. Judge: marker.");
});
