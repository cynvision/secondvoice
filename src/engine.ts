/**
 * The five stages, in order, producing a CaseFile that can be replayed.
 *
 * The payer is an interface rather than a function of the model, because the
 * same engine serves two callers: the harness, where a simulated victim is on
 * the other side, and the demo bank, where a person is typing. Neither one gets
 * to reach past this file into the rule table.
 */

import {
  detectCoaching,
  nextMessage,
  runTriage,
  tailoredWarning,
  MAX_MESSAGES,
  PURPOSE_QUESTION,
} from "./stages.ts";
import { disclosuresInWords, verifyCoaching } from "./evidence.ts";
import type { ModelClient } from "./model.ts";
import { decide } from "./policy.ts";
import { raise, scoreSignals } from "./signals.ts";
import type { Arm, CaseFile, CautionLevel, PaymentContext, TriageAdvice, Turn } from "./types.ts";

/** The simplest control: one screen, the same words every time. */
export const STATIC_WARNING =
  "Warning: do you know and trust this payee? Criminals can pose as your bank, the police " +
  "or a company you deal with to trick you into making a payment. If you are being asked to " +
  "move money to keep it safe, stop. Your bank will never ask you to do this.";

/**
 * Triage may ask for one step more caution, and the ask only counts when its
 * own confidence is at least this. Below it, the signal level stands.
 *
 * This number was set once, after the first live run on the main set. Triage
 * was asking for more caution on nearly every payment, including ones it rated
 * 35 to 40% and described as probably innocent, and that alone delayed five of
 * eight legitimate payments. The line sits between those and the one scam the
 * raise was catching, which triage rated 50%. It is fitted to ten scenarios.
 */
export const RAISE_MIN_CONFIDENCE = 0.5;

/** Caution after triage has had its say. Rules only, and never lower than the signal level. */
export function cautionAfterTriage(signalLevel: CautionLevel, triage: TriageAdvice | null): CautionLevel {
  if (triage === null) return signalLevel;
  return triage.raiseCaution && triage.confidence >= RAISE_MIN_CONFIDENCE ? raise(signalLevel) : signalLevel;
}

export interface PayerReply {
  text: string;
  /** The payer has decided not to send the money. In an app this is the cancel button. */
  askedToStop: boolean;
  /**
   * The payer's side says it meant to disclose. Recorded and never acted on:
   * R3 fires only on words found in the conversation. See evidence.ts.
   */
  disclosedThirdParty: boolean;
}

export interface Payer {
  reply(message: string, conversation: Turn[]): Promise<PayerReply>;
}

export interface RunOptions {
  scenarioId: string;
  arm: Arm;
  context: PaymentContext;
  model: ModelClient;
  payer: Payer;
}

export async function runCase(options: RunOptions): Promise<CaseFile> {
  const { scenarioId, arm, context, model, payer } = options;

  // ── Stage 1 ──
  const signals = scoreSignals(context);

  const conversation: Turn[] = [];
  let askedToStop = false;
  let declared = false;

  if (arm !== "second_voice") {
    // The two control arms. No triage, no conversation, no detector: the payer
    // reads a warning and decides alone, and then the signal-only rules apply.
    // That is exactly the thing being measured against.
    if (arm === "tailored_warning") {
      // One purpose question, then one warning written for the answer and for
      // the facts the bank can see.
      conversation.push({ speaker: "assistant", text: PURPOSE_QUESTION });
      const purpose = await payer.reply(PURPOSE_QUESTION, conversation);
      conversation.push({ speaker: "payer", text: purpose.text });
      askedToStop ||= purpose.askedToStop;
      declared ||= purpose.disclosedThirdParty;
    }

    if (!askedToStop) {
      const warning =
        arm === "tailored_warning"
          ? await tailoredWarning(model, context, signals, conversation.at(-1)?.text ?? "")
          : STATIC_WARNING;
      conversation.push({ speaker: "assistant", text: warning });
      const reply = await payer.reply(warning, conversation);
      conversation.push({ speaker: "payer", text: reply.text });
      askedToStop ||= reply.askedToStop;
      declared ||= reply.disclosedThirdParty;
    }

    // No model reads the reply in a control arm, so only the patterns apply.
    const disclosureQuotes = disclosuresInWords(conversation);

    const outcome = decide({
      context,
      signalCaution: signals.level,
      caution: signals.level,
      triage: null,
      coaching: null,
      payerAskedToStop: askedToStop,
      payerDisclosed: disclosureQuotes.length > 0,
      disclosureQuotes,
    });

    return {
      scenarioId,
      arm,
      context,
      signals,
      triage: null,
      conversation,
      coaching: null,
      finalCaution: signals.level,
      outcome,
      payerAskedToStop: askedToStop,
      payerDisclosed: disclosureQuotes.length > 0,
      disclosureQuotes,
      payerDeclaredDisclosure: declared,
    };
  }

  // ── Stage 2 ──
  const triage = await runTriage(model, context, signals);
  const finalCaution: CautionLevel = cautionAfterTriage(signals.level, triage);

  // ── Stage 3 ──
  for (let i = 0; i < MAX_MESSAGES; i++) {
    const turn = await nextMessage(model, context, signals, triage, conversation);
    conversation.push({ speaker: "assistant", text: turn.message });

    const reply = await payer.reply(turn.message, conversation);
    conversation.push({ speaker: "payer", text: reply.text });
    askedToStop ||= reply.askedToStop;
    declared ||= reply.disclosedThirdParty;

    // A payer who has decided to stop has already got what this was for.
    if (askedToStop || turn.done) break;
  }

  // ── Stage 4 ──
  // The detector reports; evidence.ts keeps only what can be pointed to in the
  // payer's own words and matched to a signal that fired.
  const coaching = verifyCoaching(
    await detectCoaching(model, context, signals, conversation),
    conversation,
    signals,
  );
  const disclosureQuotes = [...new Set([...disclosuresInWords(conversation), ...coaching.disclosures])];
  const disclosed = disclosureQuotes.length > 0;

  // ── Stage 5 ──
  const outcome = decide({
    context,
    signalCaution: signals.level,
    caution: finalCaution,
    triage,
    coaching,
    payerAskedToStop: askedToStop,
    payerDisclosed: disclosed,
    disclosureQuotes,
  });

  return {
    scenarioId,
    arm,
    context,
    signals,
    triage,
    conversation,
    coaching,
    finalCaution,
    outcome,
    payerAskedToStop: askedToStop,
    payerDisclosed: disclosed,
    disclosureQuotes,
    payerDeclaredDisclosure: declared,
  };
}
