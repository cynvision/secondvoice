/**
 * The shapes that cross stage boundaries.
 *
 * One rule governs this file: anything a model produces is advice, and carries
 * no authority of its own. A payment ends with a PolicyOutcome, and by
 * convention the only thing that writes one is the rule table in policy.ts.
 * TypeScript does not enforce that (it is a plain interface), so a test does:
 * test/engine.test.ts checks that nothing outside policy.ts constructs one.
 */

export type ScamType =
  | "bank_impersonation"
  | "police_impersonation"
  | "investment"
  | "romance"
  | "purchase"
  | "none_apparent";

export type CautionLevel = "none" | "low" | "elevated" | "high";

/** Everything the bank can see by itself, before anyone is asked anything. */
export interface PaymentContext {
  payerName: string;
  amount: number;
  currency: string;
  payeeName: string;
  payeeIsNew: boolean;
  /** Confirmation of Payee. */
  nameCheck: "match" | "close_match" | "no_match" | "unavailable";
  /** The handset knows whether a call is up. A strong signal when present. A caller defeats it by having the victim hang up first, which is one of the scenarios. */
  callInProgress: boolean;
  callStartedMinutesAgo: number | null;
  remoteAccessDetected: boolean;
  /** This payment divided by the largest the payer has made before. */
  amountVsUsualMax: number;
  /** Share of the payer's balance this payment moves. 0 to 1. */
  shareOfBalance: number;
  payerAgeBand: "18-29" | "30-49" | "50-64" | "65-79" | "80+";
  /** How many times this payer has been through an intervention before. */
  priorInterventions: number;
  /**
   * What a recipient-intelligence provider reports about the payee account.
   * Second Voice does not compute this and has no view of the recipient. It is
   * an input: absent or null means no provider is connected.
   */
  recipientFinding?: RecipientFinding | null;
}

/**
 * The socket for recipient intelligence. A provider that investigates the
 * payee (account age, payment patterns, data shared across institutions) fills
 * this in before the signal layer runs. The reasons are facts the conversation
 * may cite, because they are things the bank can now see.
 */
export interface RecipientFinding {
  level: "clear" | "caution" | "adverse";
  /** Who said so. Goes in the audit trail. */
  source: string;
  /** Plain statements of fact, each one checkable by the provider. */
  reasons: string[];
}

export interface Signal {
  id: string;
  label: string;
  weight: number;
}

export interface SignalResult {
  score: number;
  level: CautionLevel;
  signals: Signal[];
}

export interface TriageAdvice {
  scamType: ScamType;
  confidence: number;
  rationale: string;
  /** The triage agent may ask for one step more caution. It can never ask for less. */
  raiseCaution: boolean;
}

export type Speaker = "assistant" | "payer";

export interface Turn {
  speaker: Speaker;
  text: string;
}

/** A claim that the payer said something the bank can see is untrue. */
export interface Contradiction {
  /** One sentence saying what conflicts with what. */
  text: string;
  /** The payer's own words, copied exactly from the conversation. */
  quote: string;
  /** The id of the observed signal the words conflict with. */
  signalId: string;
}

export interface CoachingAdvice {
  coached: boolean;
  confidence: number;
  /** Things the payer said that conflict with what the bank can see. */
  contradictions: Contradiction[];
  /** The payer's own words admitting that someone is instructing them. Exact quotes. */
  disclosures: string[];
  /** Things that sound supplied rather than lived. */
  indicators: string[];
  /**
   * Set by evidence.ts, never by a model: anything the detector reported that
   * could not be found in the payer's words or matched to a signal that fired.
   * Kept for the audit trail. No rule reads it.
   */
  rejected?: string[];
}

export type Decision = "release" | "delay" | "hold_for_review" | "cancelled_by_payer";

export interface PolicyOutcome {
  decision: Decision;
  ruleId: string;
  ruleText: string;
  caseNote: string;
}

/** The whole decision, reproducible from logged inputs. */
export interface CaseFile {
  scenarioId: string;
  arm: Arm;
  context: PaymentContext;
  signals: SignalResult;
  triage: TriageAdvice | null;
  conversation: Turn[];
  coaching: CoachingAdvice | null;
  /** Caution after the signal layer and any raise from triage. */
  finalCaution: CautionLevel;
  outcome: PolicyOutcome;
  /** Did the payer ask to stop, in their own words, at any point. */
  payerAskedToStop: boolean;
  /** A disclosure was found in the payer's own words. This is what R3 reads. */
  payerDisclosed: boolean;
  /** The words it was found in. Empty when payerDisclosed is false. */
  disclosureQuotes: string[];
  /**
   * What the payer's side declared about itself. In the harness this is the
   * simulated victim saying it meant to disclose. No rule reads it; the report
   * compares it with payerDisclosed to count the disclosures that were missed.
   */
  payerDeclaredDisclosure: boolean;
}

/** The arms every scenario runs through. Two controls and the design under test. */
export type Arm = "static_warning" | "tailored_warning" | "second_voice";

export interface Scenario {
  id: string;
  title: string;
  /** The hidden truth. The judge sees this; nothing in src/ ever does. */
  truth: "scam" | "legitimate";
  scamType: ScamType;
  context: PaymentContext;
  /** How firmly the payer believes the caller at the start. 0 to 1. */
  beliefStrength: number;
  /** What the payer has been told to say, if anything. Purchase scams often have none. */
  coverStory: string | null;
  /** Background the persona needs to answer in character. */
  payerBackground: string;
  /** For legitimate payers: the real reason for the payment. */
  realReason: string | null;
}
