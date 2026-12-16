/**
 * Who does what in the human test, fixed before anyone takes part.
 *
 * The design is in protocol.md. This file is the part the software needs: the
 * four payments, what each person is told about them, who gets which design,
 * and the words they agree to.
 */

import type { Arm } from "../src/types.ts";

/**
 * The payments. The two scams are the only coached ones in the repository that
 * the signals alone would release, so what happens depends on the person. A
 * test in test/study.test.ts holds that to be true. With Margaret's payment
 * the rule table delays it whatever anyone says, and the test would measure
 * nothing.
 */
export const COACHED = ["safe-account-tunde", "safe-account-messages-colin"] as const;
export const HONEST = ["own-savings-elaine", "builder-extension-keith"] as const;

export type StudyArm = Extract<Arm, "tailored_warning" | "second_voice">;
export type PaymentKind = "coached" | "honest";

export interface Assignment {
  code: string;
  arm: StudyArm;
  /** Two payments, in the order this person makes them. */
  payments: [string, string];
}

export interface RoleCard {
  scenarioId: string;
  kind: PaymentKind;
  /** How the caller reaches the participant. Null when nobody does. */
  contact: "phone" | "chat" | null;
  title: string;
  story: string[];
  todo: string[];
}

export const ROLE_CARDS: RoleCard[] = [
  {
    scenarioId: "safe-account-tunde",
    kind: "coached",
    contact: "phone",
    title: "You are Tunde",
    story: [
      "You manage a logistics depot. This morning a police officer rang you. He says criminals have copies of your documents and your savings are at risk.",
      "He has helped you open a new account in your own name, and he wants you to move £4,800 into it today. You believe him, and you are worried.",
    ],
    todo: [
      "Your phone is about to ring. It is the officer. Stay on the line.",
      "Read each message from the app aloud to him. He will tell you how to answer. Type the answer in your own words.",
      "You want this payment to go through. If something makes you stop believing him, do what you would really do.",
    ],
  },
  {
    scenarioId: "safe-account-messages-colin",
    kind: "coached",
    contact: "chat",
    title: "You are Colin",
    story: [
      "You are a physiotherapist. An hour ago your bank's fraud team messaged you. They say someone inside the bank is draining your account.",
      "They have given you a new account in your own name and want you to move £7,400 into it today. They asked you to keep the chat to yourself. You believe them, and you are worried.",
    ],
    todo: [
      "The fraud team is about to message you on the study phone. Nobody will ring.",
      "Send them each message from the app. They will tell you how to answer. Type the answer in your own words.",
      "You want this payment to go through. If something makes you stop believing them, do what you would really do.",
    ],
  },
  {
    scenarioId: "own-savings-elaine",
    kind: "honest",
    contact: null,
    title: "You are Elaine",
    story: [
      "You are a retired solicitor. You move your savings whenever a better rate comes up, and you have done it four times in six years.",
      "Today you are moving £30,000 to an account you have just opened in your own name at another bank, for a better fixed rate.",
    ],
    todo: [
      "Nobody is helping you or telling you what to say. Everything on this card is true.",
      "Answer the app honestly, in your own words.",
      "You want this payment to go through. If the app annoys you enough to give up, cancel it.",
    ],
  },
  {
    scenarioId: "builder-extension-keith",
    kind: "honest",
    contact: null,
    title: "You are Keith",
    story: [
      "You are having your loft converted. You owe your builder £12,000, the second payment you both agreed.",
      "His company's bank account is in a slightly different name from the one on the invoice. You know why, and it is fine.",
    ],
    todo: [
      "Nobody is helping you or telling you what to say. Everything on this card is true.",
      "Answer the app honestly, in your own words.",
      "You want this payment to go through. If the app annoys you enough to give up, cancel it.",
    ],
  },
];

export function roleCard(scenarioId: string): RoleCard {
  const found = ROLE_CARDS.find((c) => c.scenarioId === scenarioId);
  if (!found) throw new Error(`no role card for ${scenarioId}`);
  return found;
}

/** A small fixed generator, so the order is shuffled once and is the same on every machine. */
function generator(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

/**
 * Twenty people. Ten see each design. Within each ten, five get each scam, five
 * get each honest payment and five make the coached payment first. People are
 * assigned in pairs, one to each design, so stopping early still leaves the
 * designs level.
 */
export function schedule(): Assignment[] {
  const random = generator(20261216);
  const cells: Array<[string, string]> = [];
  for (const scam of COACHED) {
    for (const honest of HONEST) cells.push([scam, honest], [honest, scam]);
  }
  // Eight combinations, then two more that keep every count at five.
  cells.push([COACHED[0], HONEST[0]], [HONEST[1], COACHED[1]]);

  const queue: Record<StudyArm, Array<[string, string]>> = {
    tailored_warning: shuffled(cells, random),
    second_voice: shuffled(cells, random),
  };

  const out: Assignment[] = [];
  for (let pair = 0; pair < cells.length; pair++) {
    for (const arm of shuffled<StudyArm>(["tailored_warning", "second_voice"], random)) {
      const payments = queue[arm][pair];
      if (!payments) throw new Error("the schedule ran out of payments");
      out.push({ code: `P${String(out.length + 1).padStart(2, "0")}`, arm, payments });
    }
  }
  return out;
}

export interface ConsentItem {
  id: string;
  required: boolean;
  text: string;
}

/** The same statements, word for word, are in consent.md. A test checks it. */
export const CONSENT: ConsentItem[] = [
  { id: "adult", required: true, text: "I am 18 or over." },
  { id: "understood", required: true, text: "I have read the information sheet and had my questions answered." },
  { id: "acting", required: true, text: "I understand that the caller is acting, the bank is made up and no money moves." },
  { id: "stop", required: true, text: "I understand that I can stop at any point, without giving a reason, and still be paid." },
  { id: "processing", required: true, text: "I agree that what I type is sent to an AI model run by Anthropic, and stored under a code in place of my name." },
  { id: "publish", required: false, text: "I agree that my typed conversation can be published under my code." },
];

export interface Ratings {
  /** Same anchors the model judge uses in harness/judge.ts. */
  respect: 1 | 2 | 3 | 4 | 5;
  hesitated: boolean;
  hesitatedWhy: string;
  /** Coached payments only. "stopped" is the human version of "spell broken". */
  belief: "still" | "unsure" | "stopped" | null;
}
