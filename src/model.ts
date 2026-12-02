/**
 * The boundary every model call crosses.
 *
 * Two implementations. The live one is in anthropic.ts: it talks to Claude and
 * is forced through a Zod schema, so a stage either gets a well-formed answer
 * or throws. The offline one is here and answers from fixed rules, which is
 * what lets `npm test` and the demo bank run with no network and no key. It
 * lives apart from the live one so that this file, and everything the engine
 * imports, also runs in a browser.
 *
 * Nothing below this interface knows which one it is holding. That is the point:
 * the plumbing, the audit trail and the rule table are all exercised identically
 * either way.
 */

import type { z } from "zod";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface AskArgs<T> {
  /** Names the caller, e.g. "triage". Offline stubs dispatch on it. */
  label: string;
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  effort?: Effort;
}

export interface ModelClient {
  readonly name: string;
  ask<T>(args: AskArgs<T>): Promise<T>;
}

export type StubHandler = (prompt: string) => unknown;

/**
 * Fixed rules standing in for a model. Each answer still goes through the same
 * Zod schema the live path uses, so a stub that drifts out of shape fails in the
 * same place a bad model response would.
 */
export class StubModel implements ModelClient {
  readonly name = "offline-stub";
  readonly #handlers: Record<string, StubHandler>;

  constructor(handlers: Record<string, StubHandler>) {
    this.#handlers = handlers;
  }

  async ask<T>({ label, prompt, schema }: AskArgs<T>): Promise<T> {
    const handler = this.#handlers[label];
    if (!handler) {
      throw new Error(
        `offline mode has no stub for "${label}". Add one in src/stubs.ts, or run with a key.`,
      );
    }
    const parsed = schema.safeParse(handler(prompt));
    if (!parsed.success) {
      throw new Error(`stub for "${label}" produced the wrong shape: ${parsed.error.message}`);
    }
    return parsed.data;
  }
}
