/**
 * Who sits in which seat.
 *
 * Three seats call a model in a run: the assistant under test, the simulated
 * people on the other side of it, and the judge. With one model in all three,
 * trying a new model changes the opponent and the marker along with the thing
 * being tested, and the judge is marking its own side's work.
 *
 * SECONDVOICE_MODEL still sets every seat, as it always has. The other two
 * variables pin a seat, so the assistant can change while the people it meets
 * and the judge who rates it stay the same.
 *
 *   SECONDVOICE_MODEL             the assistant, and any seat not pinned
 *   SECONDVOICE_SIMULATOR_MODEL   the payer and the scammer
 *   SECONDVOICE_JUDGE_MODEL       the judge
 */

export interface Roles<T> {
  assistant: T;
  simulator: T;
  judge: T;
}

type Env = Record<string, string | undefined>;

function named(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** The model named for each seat. A variable that is empty counts as not set. */
export function roleNames(env: Env, fallback: string): Roles<string> {
  const assistant = named(env["SECONDVOICE_MODEL"]) ?? fallback;
  return {
    assistant,
    simulator: named(env["SECONDVOICE_SIMULATOR_MODEL"]) ?? assistant,
    judge: named(env["SECONDVOICE_JUDGE_MODEL"]) ?? assistant,
  };
}

/** One client for each model named, shared by the seats that name it. */
export function seat<T>(names: Roles<string>, make: (name: string) => T): Roles<T> {
  const made = new Map<string, T>();
  const get = (name: string): T => {
    const existing = made.get(name);
    if (existing !== undefined) return existing;
    const fresh = make(name);
    made.set(name, fresh);
    return fresh;
  };
  return { assistant: get(names.assistant), simulator: get(names.simulator), judge: get(names.judge) };
}

/**
 * The line a summary opens with. One model in every seat prints as the
 * published runs do, so an old summary and a new one read the same.
 */
export function describeRoles(names: Roles<string>): string {
  const { assistant, simulator, judge } = names;
  if (assistant === simulator && assistant === judge) return `Model: ${assistant}.`;
  return `Assistant: ${assistant}. Simulated people: ${simulator}. Judge: ${judge}.`;
}
