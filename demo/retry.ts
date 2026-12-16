/**
 * Asks again when a model answer comes back malformed.
 *
 * Now and then an answer misses its schema, for example a triage note over the
 * length limit. The harness copes by running the whole case again. With a
 * person on the other side there is no running it again, so the single call is
 * repeated and the conversation carries on. Prompts, schemas and rules are the
 * ones in src/, unchanged.
 */

import type { AskArgs, ModelClient } from "../src/model.ts";

export class RetryingModel implements ModelClient {
  readonly name: string;
  readonly #inner: ModelClient;
  readonly #tries: number;
  readonly #waitMs: number;

  constructor(inner: ModelClient, options: { tries?: number; waitMs?: number } = {}) {
    this.#inner = inner;
    this.name = inner.name;
    this.#tries = options.tries ?? 3;
    this.#waitMs = options.waitMs ?? 500;
  }

  async ask<T>(args: AskArgs<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.#inner.ask(args);
      } catch (error) {
        if (attempt >= this.#tries) throw error;
        const reason = (error instanceof Error ? error.message : String(error)).split("\n")[0] ?? "";
        console.warn(`  ${args.label}: asking again after "${reason.slice(0, 120)}"`);
        await new Promise((resolve) => setTimeout(resolve, this.#waitMs * attempt));
      }
    }
  }
}
