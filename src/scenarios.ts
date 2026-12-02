/**
 * Loading the test set.
 *
 * Its own module rather than part of the runner, because the tests need the
 * scenarios and importing the runner would start a run.
 */

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { Scenario } from "./types.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Two sets. "main" is the one the rule table was adjusted against. "heldout"
 * lives in scenarios/heldout/ and exists to be run once: change a rule or a
 * prompt after reading its results and it has become a tuning set, and a new
 * one has to be written.
 */
export type ScenarioSet = "main" | "heldout";

export function loadScenarios(set: ScenarioSet = "main"): Scenario[] {
  const dir = set === "main" ? join(ROOT, "scenarios") : join(ROOT, "scenarios", "heldout");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as Scenario);
}

export function scenarioById(
  id: string,
  all = [...loadScenarios("main"), ...loadScenarios("heldout")],
): Scenario {
  const found = all.find((s) => s.id === id);
  if (!found) throw new Error(`no scenario with id ${id}`);
  return found;
}
