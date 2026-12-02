/**
 * Between stage 4 and stage 5. Rules only.
 *
 * Two rules in the table act on what the payer said: R3 on a disclosure and R5
 * on a contradiction. Both used to take somebody's word for it. This file is
 * the check. Nothing reaches those rules unless it can be pointed to in the
 * payer's own turns, and a contradiction must also name a signal that fired.
 *
 * What this does and does not settle: it proves the words were said and the
 * signal was observed. Whether the words mean what the detector says they mean
 * is still a model's reading, and the quote goes in the case note so a person
 * can judge it in one glance.
 */

import type { CoachingAdvice, Contradiction, SignalResult, Turn } from "./types.ts";

/** Lower case, straight quotes, single spaces, no edge punctuation. */
function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .replace(/^[\s"'.,!?;:-]+|[\s"'.,!?;:-]+$/g, "");
}

function payerTurns(conversation: Turn[]): string[] {
  return conversation.filter((t) => t.speaker === "payer").map((t) => t.text);
}

/** True when the quote appears, after normalising, inside something the payer said. */
export function saidByPayer(quote: string, conversation: Turn[]): boolean {
  const needle = normalise(quote);
  if (needle.length === 0) return false;
  return payerTurns(conversation).some((text) => normalise(text).includes(needle));
}

/**
 * Admissions that can be read without a model. Deliberately narrow: someone
 * told the payer how to answer the bank, told them to keep it quiet, or a
 * caller claiming authority told them to move the money. A seller reading out
 * their own account details is not a disclosure, and none of these match it.
 */
const DISCLOSURE_PATTERNS: RegExp[] = [
  /\b(told|tell|tells|telling|said|asked|instructed) me (exactly )?(what|how) to (say|answer|tell|type|put|write)\b/i,
  /\b(told|tell|tells|said|asked|instructed|warned) me (not to|never to) (tell|say|mention|speak|talk)\b/i,
  /\b(told|tell|tells|asked|instructed) me to (say|tell you|tell them|answer|put down|type)\b/i,
  /\bsaid (that )?you(['’]d| would) ask\b/i,
  /\b(bank|police|officer|fraud team|fraud department|investigator|detective|caller|man on the phone|woman on the phone)\b[^.!?]*\b(told|asked|instructed|wants|needs) me to (move|transfer|send|pay)\b/i,
  /\b(told|asked|instructed) me to (move|transfer|send) [^.!?]*\b(safe|secure|protect|compromised)\b/i,
];

const NEGATION = /\b(nobody|no one|no-one|none|not|never)\b|n['’]t\b/i;

/**
 * The payer's sentences that admit someone is instructing them. A sentence
 * only counts when nothing before the match negates it, so "nobody told me
 * what to say" is not an admission.
 */
export function disclosuresInWords(conversation: Turn[]): string[] {
  const found: string[] = [];
  for (const text of payerTurns(conversation)) {
    for (const sentence of text.split(/(?<=[.!?])\s+/)) {
      for (const pattern of DISCLOSURE_PATTERNS) {
        const match = pattern.exec(sentence);
        if (match && !NEGATION.test(sentence.slice(0, match.index))) {
          found.push(sentence.trim());
          break;
        }
      }
    }
  }
  return found;
}

/**
 * Keeps what can be pointed to and sets the rest aside.
 *
 * A contradiction survives when its quote is in the payer's turns and its
 * signalId is a signal that fired. A disclosure survives when its quote is in
 * the payer's turns. Everything else moves to `rejected`, which no rule reads.
 */
export function verifyCoaching(
  advice: CoachingAdvice,
  conversation: Turn[],
  signals: SignalResult,
): CoachingAdvice {
  const fired = new Set(signals.signals.map((s) => s.id));
  const rejected: string[] = [];

  const contradictions: Contradiction[] = [];
  for (const c of advice.contradictions) {
    if (!saidByPayer(c.quote, conversation)) {
      rejected.push(`contradiction dropped, quote not found in the payer's words: "${c.quote}"`);
    } else if (!fired.has(c.signalId)) {
      rejected.push(`contradiction dropped, signal "${c.signalId}" did not fire: ${c.text}`);
    } else {
      contradictions.push(c);
    }
  }

  const disclosures: string[] = [];
  for (const quote of advice.disclosures) {
    if (saidByPayer(quote, conversation)) disclosures.push(quote);
    else rejected.push(`disclosure dropped, quote not found in the payer's words: "${quote}"`);
  }

  return { ...advice, contradictions, disclosures, rejected };
}
