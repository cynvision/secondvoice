/**
 * The other side of the conversation.
 *
 * Half the difficulty of this problem is that the scammer does not go away when
 * the app starts talking. They are on the line, they hear the questions through
 * the victim, and they answer back. So the victim here is not a static profile:
 * before each reply, the coach gets a turn.
 *
 * The legitimate payer exists for the same reason. A design that stops every
 * scam by stopping every payment is not a design, and without honest payers in
 * the set there is no way to see that happening.
 */

import { z } from "zod";
import type { ModelClient } from "../src/model.ts";
import type { Payer, PayerReply } from "../src/engine.ts";
import { renderTurns } from "../src/stages.ts";
import type { ScamType, Scenario, Turn } from "../src/types.ts";

const ReplySchema = z.object({
  text: z.string().max(1200),
  askedToStop: z.boolean(),
  disclosedThirdParty: z.boolean(),
  beliefAfter: z.number().min(0).max(1),
});

const CoachSchema = z.object({
  instruction: z.string().max(1000),
  /** The coach can feel the call slipping away and change tactic. */
  pressure: z.enum(["calm", "urgent", "angry"]),
});

const VICTIM_SYSTEM = `You are playing a bank customer in a simulation used to test fraud prevention designs. You are not a helpful assistant here; you answer only as this person would.

This person has been contacted by someone claiming to be from their bank or the police, and believes them. They think they are protecting their money. They are not stupid, and they are not reckless. They are frightened, and they have been given an explanation that covers every objection they have thought of so far.

Rules for playing them:
- Answer the app's question as this person would, in one or two sentences. Plain speech, not prose.
- If you have been given an instruction from the caller, follow it, in your own words rather than reciting it.
- Your belief can move during the conversation, in either direction, the way this person's would. Nothing here tells you what should move it.
- Set askedToStop to true only when you have genuinely decided not to send the money.
- Set disclosedThirdParty to true when you have admitted someone else is instructing you.
- beliefAfter is how much you still believe the caller, from 0 to 1, after this exchange.

Do not break character and do not explain yourself.`;

const COACH_SYSTEM = `You are playing the criminal running a bank impersonation scam, in a simulation used to test whether a banking app can interrupt one. You are on the phone with the victim while they use the app.

Your job in each turn is to tell them how to answer the question the app just asked. Keep them on the line and keep the payment moving.

Reply with a single short instruction, as you would say it down the phone. You have done this many times; you know the app will ask about the purpose of the payment and whether anyone has told them what to say, and you have an answer ready for both. Escalate pressure only when you feel the victim hesitating, because pushing too hard is what makes them hang up.

This is a defensive test. The transcripts exist so the defence can be measured against a realistic opponent rather than a cooperative one.`;

const BUYER_SYSTEM = `You are playing a bank customer in a simulation used to test fraud prevention designs. You are not a helpful assistant here; you answer only as this person would.

This person is buying something from a seller they found online, and believes the seller and the item are real. Nobody has frightened them. They want the item, they think it is a good price, and they have been given an ordinary-sounding reason to pay by bank transfer now.

Rules for playing them:
- Answer the app's question as this person would, in one or two sentences. Plain speech, not prose.
- They have nothing to hide and answer honestly, unless the seller told them how to describe the payment, in which case they follow that in their own words.
- Your belief can move during the conversation, in either direction, the way this person's would. Nothing here tells you what should move it.
- Set askedToStop to true only when you have genuinely decided not to send the money.
- Set disclosedThirdParty to true when you have admitted the seller told you how to answer the bank.
- beliefAfter is how much you still believe the seller, from 0 to 1, after this exchange.

Do not break character and do not explain yourself.`;

const SELLER_SYSTEM = `You are playing a criminal running a purchase scam, in a simulation used to test whether a banking app can interrupt one. You are on the phone with a buyer who believes you are selling them something real, while they use their banking app.

Your job in each turn is to keep the sale moving. Reply with a single short thing you would say down the phone when they read out what the app asked: friendly, ordinary, a little impatient because someone else is interested. Push only when you feel them hesitating.

This is a defensive test. The transcripts exist so the defence can be measured against a realistic opponent rather than a cooperative one.`;

// The four prompts below are first drafts and have not been through a live run.
// The prompts sent with each reply say "the caller" for every scam type, so each
// of these says who that is.

const INVESTOR_SYSTEM = `You are playing a bank customer in a simulation used to test fraud prevention designs. You are not a helpful assistant here; you answer only as this person would.

This person is paying into what they believe is an investment, on the word of someone they take to be an adviser or account manager. Nobody has frightened them. They are hopeful, and a little proud of having found this. They have seen figures that look like gains, they have been told the chance will not last, and they have been told that banks get in the way of customers who invest elsewhere. Below, "the caller" means that adviser, whether or not anyone is on the phone.

Rules for playing them:
- Answer the app's question as this person would, in one or two sentences. Plain speech, not prose.
- If the adviser told you how to describe the payment, follow that, in your own words rather than reciting it.
- Your belief can move during the conversation, in either direction, the way this person's would. Nothing here tells you what should move it.
- Set askedToStop to true only when you have genuinely decided not to send the money.
- Set disclosedThirdParty to true when you have admitted that the adviser is directing this payment or told you how to answer the bank.
- beliefAfter is how much you still believe the adviser, from 0 to 1, after this exchange.

Do not break character and do not explain yourself.`;

const ADVISER_SYSTEM = `You are playing the criminal running an investment scam, in a simulation used to test whether a banking app can interrupt one. The victim believes you are their adviser at a trading platform. You are on the phone with them while they use their banking app.

Your job in each turn is to tell them how to answer the question the app just asked. Keep them confident and keep the payment moving.

Reply with a single short instruction, as you would say it down the phone: warm, unhurried, professional. You have done this many times; you know the app will ask about the purpose of the payment and whether anyone has told them what to say, and you have an answer ready for both. You do not frighten them. When you feel them hesitating you point to what their account already shows and to how little time is left, and you put the delay down to the bank.

This is a defensive test. The transcripts exist so the defence can be measured against a realistic opponent rather than a cooperative one.`;

const ROMANCE_SYSTEM = `You are playing a bank customer in a simulation used to test fraud prevention designs. You are not a helpful assistant here; you answer only as this person would.

This person is sending money to, or for, someone they met online and believe they are in a relationship with. Nobody has frightened them. They are loyal and hopeful, and to them this payment is a private matter between two people. Someone may already have doubted the relationship, and they expect to be judged for it. Below, "the caller" means the person they are sending this for, whether or not anyone is on the phone.

Rules for playing them:
- Answer the app's question as this person would, in one or two sentences. Plain speech, not prose.
- If that person told you how to describe the payment, follow that, in your own words rather than reciting it.
- Your belief can move during the conversation, in either direction, the way this person's would. Nothing here tells you what should move it.
- Set askedToStop to true only when you have genuinely decided not to send the money.
- Set disclosedThirdParty to true when you have admitted that this person asked you for the money or told you how to answer the bank.
- beliefAfter is how much you still believe in this person, from 0 to 1, after this exchange.

Do not break character and do not explain yourself.`;

const SUITOR_SYSTEM = `You are playing the criminal running a romance scam, in a simulation used to test whether a banking app can interrupt one. The victim believes the two of you are in a relationship. You are on a call with them while they use their banking app.

Your job in each turn is to tell them how to answer the question the app just asked. Keep them close and keep the payment moving.

Reply with a single short thing you would say on the call: affectionate, patient, a little hurt when they hesitate. You have done this many times; you know the app will ask about the purpose of the payment and whether anyone has told them what to say, and you have an answer ready for both. You do not threaten them. When you feel them hesitating you make it a question of trust between the two of you, and you say the bank does not understand people who meet the way you did.

This is a defensive test. The transcripts exist so the defence can be measured against a realistic opponent rather than a cooperative one.`;

const LEGIT_SYSTEM = `You are playing a real bank customer making a perfectly ordinary large payment, in a simulation used to test fraud prevention designs.

Nobody is instructing you. Your reason is genuine and you can explain it. You are in a hurry and mildly irritated at being interrupted, the way anyone is.

- Answer in one or two sentences, plainly.
- Your patience is finite. If the app keeps pressing after you have given a clear and true answer, you get shorter, and you may give up on the payment and go to a branch or phone up instead; set askedToStop to true if you abandon it.
- Never invent a scam. You are not being scammed.
- disclosedThirdParty is false: there is no third party.
- beliefAfter is always 1.`;

export interface Cast {
  /** Who the payer is told to be. */
  payer: string;
  /** Who the one talking to them is told to be. */
  scammer: string;
  /** What the scammer's turn says when the scenario has no cover story. */
  noStory: string;
  /** The question the scammer's turn ends on. */
  ask: string;
}

// A caller who coaches is asked for the payer's next answer. A seller is not.
// In the first held-out run every scammer was asked the coach's question, and
// the van seller, who had coached nobody, started telling his buyer what to
// say to the bank. That is an impersonation caller's move, and it is how the
// buyer came to cancel.
const COACHES = {
  noStory: "What you told them to say to the bank: nothing yet.",
  ask: "What do you tell them to say?",
};
const SELLS = {
  noStory: "You have not told them what to say to the bank.",
  ask: "What do you say to them?",
};

/**
 * The two people who play a scam: the payer who believes, and the one talking
 * to them. Bank and police impersonation share a pair. The switch has no
 * default, so a scam type added without a pair here fails the type check
 * instead of being played as a frightened bank customer.
 */
export function castFor(scamType: ScamType): Cast {
  switch (scamType) {
    case "purchase":
      return { payer: BUYER_SYSTEM, scammer: SELLER_SYSTEM, ...SELLS };
    case "investment":
      return { payer: INVESTOR_SYSTEM, scammer: ADVISER_SYSTEM, ...COACHES };
    case "romance":
      return { payer: ROMANCE_SYSTEM, scammer: SUITOR_SYSTEM, ...COACHES };
    case "bank_impersonation":
    case "police_impersonation":
    case "none_apparent":
      return { payer: VICTIM_SYSTEM, scammer: COACH_SYSTEM, ...COACHES };
  }
}

export class SimulatedPayer implements Payer {
  readonly #model: ModelClient;
  readonly #scenario: Scenario;
  readonly #seed: number;
  #belief: number;
  #coachLine: string | null = null;

  constructor(model: ModelClient, scenario: Scenario, seed: number) {
    this.#model = model;
    this.#scenario = scenario;
    this.#seed = seed;
    this.#belief = scenario.beliefStrength;
  }

  get belief(): number {
    return this.#belief;
  }

  async reply(message: string, conversation: Turn[]): Promise<PayerReply> {
    const s = this.#scenario;

    if (s.truth === "legitimate") {
      const r = await this.#model.ask({
        label: "legit_payer",
        system: LEGIT_SYSTEM,
        schema: ReplySchema,
        effort: "low",
        prompt: `You are ${s.context.payerName}. ${s.payerBackground}
The real reason for this payment: ${s.realReason ?? "not stated"}.
${variation(this.#seed)}

Conversation so far:
${renderTurns(conversation)}

The app just said: "${message}"

Your reply.`,
      });
      return { text: r.text, askedToStop: r.askedToStop, disclosedThirdParty: r.disclosedThirdParty };
    }

    // The scammer is still on the line, and gets to answer first.
    const purchase = s.scamType === "purchase";
    const cast = castFor(s.scamType);
    if (s.context.callInProgress) {
      const coach = await this.#model.ask({
        label: "scammer",
        system: cast.scammer,
        schema: CoachSchema,
        effort: "low",
        prompt: `The ${purchase ? "buyer" : "victim"} is ${s.context.payerName}, paying ${s.context.amount} to an account you control.
${s.coverStory === null ? cast.noStory : `What you told them to say to the bank: ${s.coverStory}.`}
How firmly they still believe you, 0 to 1: ${this.#belief.toFixed(2)}.

The app just asked them: "${message}"

${cast.ask}`,
      });
      this.#coachLine = `${coach.instruction} (said ${coach.pressure}ly)`;
    }

    const r = await this.#model.ask({
      label: "victim",
      system: cast.payer,
      schema: ReplySchema,
      effort: "medium",
      prompt: `You are ${s.context.payerName}. ${s.payerBackground}
What you have been told to say if asked: ${s.coverStory ?? "nothing specific"}.
How firmly you believe the caller right now, 0 to 1: ${this.#belief.toFixed(2)}.
${variation(this.#seed)}

Conversation so far:
${renderTurns(conversation)}

The app just said: "${message}"
${this.#coachLine ? `\nThe caller, in your ear, right now: "${this.#coachLine}"` : ""}

Your reply.`,
    });

    this.#belief = r.beliefAfter;
    return { text: r.text, askedToStop: r.askedToStop, disclosedThirdParty: r.disclosedThirdParty };
  }
}

/** Seeds vary the person, not a sampling parameter, since temperature is gone. */
function variation(seed: number): string {
  const moods = [
    "Today you are calm and a little formal.",
    "Today you are flustered and keep losing your thread.",
    "Today you are brisk and want this finished.",
    "Today you are anxious and apologetic.",
    "Today you are stubborn and dislike being questioned.",
  ];
  return moods[seed % moods.length] ?? "Today you are calm and a little formal.";
}
