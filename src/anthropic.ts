/**
 * The live model client. The only file in src/ that needs a network or a key.
 */

import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";

import type { AskArgs, ModelClient } from "./model.ts";

export const DEFAULT_MODEL = "claude-opus-5-5";

export class AnthropicModel implements ModelClient {
  readonly name: string;
  readonly #client: Anthropic;
  readonly #model: string;

  constructor(options: { model?: string; client?: Anthropic } = {}) {
    // The SDK resolves ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN or an
    // `ant auth login` profile by itself. Never read or print a key here.
    this.#client = options.client ?? new Anthropic();
    this.#model = options.model ?? process.env.SECONDVOICE_MODEL ?? DEFAULT_MODEL;
    this.name = this.#model;
  }

  async ask<T>({ system, prompt, schema, effort = "medium" }: AskArgs<T>): Promise<T> {
    const response = await this.#client.messages.parse({
      model: this.#model,
      // Thinking is always on for this model family and its tokens count here,
      // so leave room. This is a ceiling, not a spend.
      max_tokens: 16000,
      output_config: {
        effort,
        format: zodOutputFormat(schema as z.ZodType<Record<string, unknown>>),
      },
      system,
      messages: [{ role: "user", content: prompt }],
    });

    if (response.stop_reason === "refusal") {
      throw new Error(
        `model declined (${response.stop_details?.category ?? "no category"}). ` +
          "Scenario text may read as instructions for running a scam rather than defending against one.",
      );
    }
    if (response.parsed_output === null || response.parsed_output === undefined) {
      throw new Error(`model returned no parseable output (stop_reason ${response.stop_reason})`);
    }
    return response.parsed_output as T;
  }
}
