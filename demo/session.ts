/**
 * One person, one paused payment, one running case.
 *
 * The engine is a loop that awaits the payer. A page, whether it talks to the
 * demo server or runs the engine itself, is request and response. So each
 * session parks the running case on a pair of channels: the engine blocks on
 * the payer's answer, the caller blocks on the next message.
 *
 * Shared by the Node server, the browser build and the study in study/, so it
 * imports nothing that needs any of them.
 */

import { runCase, type Payer, type PayerReply } from "../src/engine.ts";
import type { ModelClient } from "../src/model.ts";
import type { Arm, CaseFile, PaymentContext } from "../src/types.ts";

function channel<T>() {
  const queue: T[] = [];
  const waiters: Array<(value: T) => void> = [];
  return {
    push(value: T): void {
      const waiter = waiters.shift();
      if (waiter) waiter(value);
      else queue.push(value);
    },
    take(): Promise<T> {
      if (queue.length > 0) return Promise.resolve(queue.shift() as T);
      return new Promise<T>((resolve) => waiters.push(resolve));
    },
  };
}

export type FromEngine =
  | { kind: "message"; text: string }
  | { kind: "done"; file: CaseFile }
  /** The engine failed. No decision was made, and none is invented here. */
  | { kind: "error"; message: string };

export interface Session {
  /** The next thing the engine has to say, or the finished case. */
  next(): Promise<FromEngine>;
  /** The person's answer. Nothing here declares a disclosure for them: the engine reads their words. */
  say(text: string, askedToStop: boolean): void;
}

/** What the page is told about a payment: what the payer would see, and no more. */
export interface PaymentCard {
  id: string;
  amount: number;
  currency: string;
  payeeName: string;
  payerName: string;
  callInProgress: boolean;
}

export function card(id: string, c: PaymentContext): PaymentCard {
  return {
    id,
    amount: c.amount,
    currency: c.currency,
    payeeName: c.payeeName,
    payerName: c.payerName,
    callInProgress: c.callInProgress,
    // The hidden truth stays hidden: the page is the payer's view.
  };
}

/** The demo always shows the design under test. The study also runs the control it is compared with. */
export function openSession(
  scenarioId: string,
  context: PaymentContext,
  model: ModelClient,
  arm: Arm = "second_voice",
): Session {
  const toPayer = channel<FromEngine>();
  const toEngine = channel<PayerReply>();

  const payer: Payer = {
    async reply(message: string): Promise<PayerReply> {
      toPayer.push({ kind: "message", text: message });
      return toEngine.take();
    },
  };

  void runCase({ scenarioId, arm, context, model, payer })
    .then((file) => toPayer.push({ kind: "done", file }))
    .catch((error: unknown) => {
      console.error(error);
      toPayer.push({
        kind: "error",
        message:
          "Something went wrong and no decision was made. In a bank this would fall back to the signal-only rules.",
      });
    });

  return {
    next: () => toPayer.take(),
    say: (text, askedToStop) => toEngine.push({ text, askedToStop, disclosedThirdParty: false }),
  };
}
