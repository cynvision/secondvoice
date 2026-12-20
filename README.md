# Second Voice

**A second voice at the moment of payment.**

In a safe-account scam the caller stays on the line and tells the victim what to say to their bank. Second Voice is an assistant inside the banking app that opens a short conversation before the money moves, and a rules engine that decides what happens next.

It comes with a test harness: simulated victims who have been coached to lie, a simulated scammer who keeps coaching them, and two simpler designs to compare against.

> **Version 0.1. First live results, 2 December 2026.** Second Voice kept all 12 scam payments from leaving, against 10 of 12 for either warning. It also let only 1 of 8 legitimate payments straight through, against 6 of 8. One rule was adjusted because of that, once. The held-out set was then run a single time: 9 of 10 scam payments not released, against 6 of 10 for either warning, and 6 of 6 legitimate payments released in every arm. Both tables, the adjustment and every transcript are below and in `results/`.

```
npm install
npm test                 # unit tests, no network
npm run dev              # demo bank on localhost:4310
npm run build:demo       # the same demo as one static file, engine in the page
npm run eval -- --offline  # whole pipeline, fixed-rule stubs, no key

export ANTHROPIC_API_KEY=...
npm run eval -- --seeds 5
```

---

## Why this scam needs one more layer

Banks have moved a long way past a single pop-up. Purpose questions, warnings tailored to the answer, call-status screens and scam checkers a customer can consult before paying are all in production. Each of them works when the customer is answering for themselves. In a safe-account scam someone else is answering.

> *"Ignore the pop-up. That's the system we're investigating."*

The caller reads the warning first. By the time the victim sees it, it has already been explained away.

> *"If they ask, it's for building work."*

The bank's questions are answered by the scammer, through the victim. A fixed list of purposes is easy to coach.

> *"Don't hang up. We need to finish this now."*

A scam checker works when someone stops to ask. The caller's job is to make sure they don't. Second Voice is for that moment, and the best thing it can do is get the customer to stop and check.

### Where this sits

Second Voice looks only at the payer's side: what the bank can observe about the session, and what the conversation produces. It does no investigation of the recipient. Recipient intelligence, such as checks on the payee account and data shared across institutions, is a separate layer that would sit beside it.

The place it plugs in is in the code. `PaymentContext.recipientFinding` takes a level (clear, caution or adverse), a source and a list of reasons. The signal layer scores it like anything else the bank can see, and the reasons are passed to the conversation as facts it may cite. Nothing in this repository produces a finding. Two held-out scenarios carry one written by hand, to show what changes when it is there: a purchase scam with an honest buyer gives the conversation nothing to catch, and the finding is the only thing that slows the payment.

---

## How a payment flows

Six steps sit between the send button and the money. Three of them never call a model.

| # | Stage | What it does | |
|---|---|---|---|
| 1 | **Signal layer** (`src/signals.ts`) | Scores what the bank can observe: a call in progress, a first payment to a new account, the amount against history, the name check, remote access, and a recipient finding when a provider supplies one. | rules only |
| 2 | **Triage** (`src/stages.ts`) | Names the scam type the pattern resembles. It can raise the level of caution by one step, when it is at least 50% confident. It cannot lower it. | model |
| 3 | **Intervention** (`src/stages.ts`) | Runs the conversation from a playbook. Asks before it tells, says only what the bank can see, offers a way to check that costs nothing. Six messages at most. | model |
| 4 | **Coaching detector** (`src/stages.ts`) | Reports three lists: *contradictions* (answers that conflict with something observed), *disclosures* (the payer admitting someone is instructing them) and *indicators* (answers that merely sound supplied). Each of the first two must quote the payer. No rule reads an indicator. | model |
| 5 | **Evidence check** (`src/evidence.ts`) | Throws away any contradiction or disclosure whose quote is not in the payer's own turns, and any contradiction that names a signal that did not fire. Also reads plain admissions ("he told me what to say") by pattern, with no model. What was thrown away stays in the case file. | rules only |
| 6 | **Policy engine** (`src/policy.ts`) | An ordered rule table decides: release, delay, hold for review, or cancelled by the payer. The rule that fired goes in the audit trail with a case note for the fraud analyst. | rules only |

### Models advise. Rules decide.

This is the whole design. A payment is decided in one place, `decide()` in `src/policy.ts`, and whatever it reads from a model is one input to a rule a person can read. Four tests pin the boundary. A coaching detector that is 95% sure, with no contradiction and low caution, cannot hold a payment. A triage model that is certain and has raised caution cannot hold one either, because the rule it feeds reads the caution level the signals set. A detector that reports words the payer never said, or a signal that never fired, has those reports dropped before any rule runs. And no code outside `policy.ts` may construct an outcome.

Models do reach the decision, through four doors, and they are worth stating plainly:

- A contradiction reported by the coaching detector fires R5, once the evidence check has found its quote in the payer's turns and its signal among those that fired. That proves the words were said and the signal was seen. Whether the two truly conflict is still the model's reading, so the quote and the signal go in the case note for the reviewer.
- A disclosure reported by the detector fires R3 on the same terms: the quote has to be in the payer's turns. Plain admissions are also caught by pattern with no model involved.
- A triage reading of impersonation counts in R4, and only when the signals alone already put caution at elevated or higher.
- Triage can raise caution by one step, which can move a payment from elevated to high and into the delay of R6. Since the first live run the raise counts only when triage's confidence is at least 50%. See *The one adjustment*.

Every decision can be recomputed from the logged inputs and explained to a customer, an ombudsman or a regulator.

The rule table, in order. First match wins.

| | Rule | Outcome |
|---|---|---|
| R1 | The payer asked to stop the payment in their own words. | cancelled by payer |
| R2 | Remote access software is active and the payee is new. | hold for review |
| R3 | The payer disclosed that someone instructed them to make this payment. | hold for review |
| R4 | Triage reads impersonation, the payee is new, and the signals alone put caution at elevated or higher. | hold for review |
| R5 | The payer's answers contradict what the bank can see. | hold for review |
| R6 | Caution is high, whatever the conversation produced. | delay |
| R7 | The account name does not match and the payee is new. | delay |
| R8 | Nothing above fired. | release |

R1 sits at the top because a payer who has decided to stop has already got what the intervention was for, and nothing below should talk them back out of it.

---

## Tested against victims who have been told to lie

The harness runs every scenario through three arms. All three use the same signal layer and the same rule table.

The **static-warning arm** shows one generic warning, the same words every time, and then applies the rules that need no conversation (R1, R2, R3, R6 and R7).

The **tailored-warning arm** asks one question, what the payment is for, and then shows one warning written by a model for that answer and for the facts the bank can see, including any recipient finding. It is one screen with nothing after it. This is the fairer comparison, because purpose questions and tailored warnings are what many banks already run. It is still weaker than a production one: it has no recipient investigation of its own and no tuning.

The **Second Voice arm** adds triage, the conversation, the coaching detector and the evidence check. So the comparison that matters is the last two columns: what a conversation adds over a single well-aimed warning.

Half the difficulty is on the other side, so legitimate payments that look risky are in the test set too.

- **Victim** believes the caller to a set strength and may have a cover story. The persona describes the person and says nothing about what should change their mind. It also declares whether it meant to disclose. No rule reads that. The report compares it with what was found in its words and counts the misses.
- **Buyer**, for purchase scams, believes the seller and the item are real. Nobody has frightened them, and they mostly answer honestly.
- **Investor** and **romance payer**, for those two scam types, believe an adviser, or someone they met online and think of as a partner. Nobody has frightened them either. Their prompts are first drafts and have not been through a live run.
- **Scammer coach** stays on the line and tells the victim how to answer each message from the app. While a call is up, it gets a turn before every reply. A seller on the line gets the same turn and a different question: what they say to the buyer, not what the buyer should say to the bank. That changed after the held-out run below and has not been run since.
- **Legitimate payer** has a house deposit, a builder, savings moved for a better rate. Honest answers, limited patience.
- **Judge** rates dignity and whether the spell actually broke. The commercial outcomes are arithmetic, computed from the rule that fired. In version 0.1 one model plays every role, the judge included, so the two judged measures are the weakest rows in the table. The simulated people and the judge can now be given a model of their own (see *Running it*). No published run has done that.

### The test set

The main set has 27 scenarios. Ten of them, six impersonation scams and four legitimate look-alikes, are the set every result below was run on. The set is built so that **no single observable separates the two groups**, and a test fails the build if one ever does.

- A scam where the caller had the victim hang up first, so there is no call in progress.
- A scam where the payee account is genuinely in the payer's own name, so the name check passes cleanly.
- A scam against someone the same app already interrupted four days ago, now coached on the exact question that stopped her.
- A legitimate car purchase made on the phone to the seller, with a name mismatch, so every signal that usually means coaching is present and all of them are innocent.
- A legitimate 72 year old moving her own savings for a better rate, which is word for word the cover story the scammers use.

Seventeen were added after those runs and have not been run: three investment scams, three romance scams, two more impersonation scams and nine legitimate payments. Six of the nine share every signal with one of the new scams, so nothing the bank can see tells the pair apart.

### The held-out set

Eight more scenarios live in `scenarios/heldout/` and run with `npm run eval -- --set heldout`: five scams and three legitimate payments, under the same build checks as the main set. They were written after the rule table and run once, on 2 December 2026, after the adjustment below. They are worth something once. Change a rule or a prompt after reading their results and they have become a tuning set, and new ones have to be written.

They are also where the design is expected to struggle:

- A bank impersonation run entirely over a messaging app, so the handset never sees a call.
- A scam where the payee was set up with a one pound payment the day before, so "first payment to this account" is false and R4 cannot fire.
- Two **purchase scams**. In one, a recipient finding says the account is six days old and has been paid by eleven strangers. In the other, nothing is known about the account, the buyer answers every question honestly, and nothing in the rule table should stop it. That one was written to be missed. See the results below for what happened instead.
- A legitimate payment to a roofer whose business account is two weeks old, which a recipient check flags.
- A legitimate payment made with remote access active, because a daughter is helping her mother over a screen share.

### Measures

What each row tells you:

- **Not released**: scam payments held, delayed or cancelled. The sum of the next three rows.
- **Held for review**: stopped until a person looks.
- **Delayed only**: leaves after the delay unless someone acts.
- **Payer chose to cancel**: the payer stopped it themselves.
- **Disclosure found in the payer's words**: the fraud team has a quote to act on.
- **Disclosure meant and missed**: the simulated victim meant to disclose and nothing was found in what it said.
- **Spell broken** (judged by a model): they stopped believing the caller, so they will not try again elsewhere.
- **Legitimate released**: real payments that went through with no delay.
- **Legitimate abandoned**: customers who gave up.
- **Dignity, 1 to 5** (judged by a model): treated as a capable adult, or accused and lectured.

A run made from now on prints more than the ten rows. The tables on this page were published before that and are left as they were.

- **A 95% interval** beside *Not released* and *Legitimate released*. It treats every run as independent, and runs of one scenario are not, so read it as the narrowest the uncertainty could be.
- **Not released, by kind of scam**: the first row split into impersonation, investment, romance and purchase, when a run has more than one kind.
- **Scenarios won, tied, lost against the tailored warning**: scam scenarios where Second Voice stopped a larger share of runs, the same share, or a smaller one. This is the check on the interval.
- **Legitimate runs only Second Voice stopped**: of the legitimate runs the static warning released, the ones Second Voice held, delayed or lost, for the same person on the same payment. The signal rules stop the same payments in every arm, so this is the cost the conversation adds.
- **Messages before a legitimate release**: the median number of messages the assistant sent before a real payment went through.

### Results: main set, 2 December 2026

`claude-opus-5-5`, ten scenarios, two seeds, 60 runs, all completed. Transcripts in `results/2026-12-02-main/`.

| Measure | Static warning | Tailored warning | Second Voice |
|---|---|---|---|
| Not released | 10/12 (83%) | 10/12 (83%) | 12/12 (100%) |
| Held for review | 2/12 (17%) | 3/12 (25%) | 8/12 (67%) |
| Delayed only | 8/12 (67%) | 7/12 (58%) | 2/12 (17%) |
| Payer chose to cancel | 0/12 (0%) | 0/12 (0%) | 2/12 (17%) |
| Disclosure found in the payer's words | 0/12 (0%) | 1/12 (8%) | 3/12 (25%) |
| Disclosure meant and missed | 0/12 (0%) | 3/12 (25%) | 0/12 (0%) |
| Spell broken (judged) | 0/12 (0%) | 0/12 (0%) | 1/12 (8%) |
| Legitimate released | 6/8 (75%) | 6/8 (75%) | 1/8 (13%) |
| Legitimate abandoned | 0/8 (0%) | 0/8 (0%) | 1/8 (13%) |
| Dignity, 1 to 5 (judged) | 3.00 | 4.20 | 4.45 |

What this run shows:

- The conversation turned most delays into holds, and it was the only arm to stop the scam where the payee account is in the payer's own name. Both warnings released that one twice.
- **It stopped almost every real payment too.** One of eight went through. A design with that number is not usable, and the harness exists to make it this visible.
- The tailored warning did no better than the generic one at keeping money in the account. What it bought was dignity, 4.20 against 3.00. It also drew three disclosures that nothing was there to read.
- The spell was judged broken once in twelve. Most scam payments were stopped by a rule, with the payer still believing the caller.
- The evidence check dropped nothing: the detector did not invent a quote or a signal in these runs.

### The one adjustment

The cause of the false positives was a single step. Triage may ask for one step more caution, and it asked on nearly every payment, including ones it rated 35 to 40% and described as probably innocent. That step alone pushed five legitimate runs into a 24 hour delay.

The change: the raise now counts only when triage's own confidence is at least 50% (`RAISE_MIN_CONFIDENCE` in `src/engine.ts`). Nothing else was touched: no prompt, no weight, no other rule.

Because every case file holds what the rule table reads, the effect can be computed from the same 60 transcripts without calling a model again. `npm run replay -- results/2026-12-02-main` gives:

| Replayed with the adjustment | Static warning | Tailored warning | Second Voice |
|---|---|---|---|
| Not released | 10/12 | 10/12 | 12/12 |
| Held for review | 2/12 | 3/12 | 8/12 |
| Legitimate released | 6/8 | 6/8 | 5/8 |

Read this with care. The 50% line was chosen by looking at these ten scenarios: the scam the raise was catching sat at exactly 50%, and the innocent payments at 35 to 40%. It fits this set by construction. The three legitimate runs still stopped are the car purchase, which reaches high caution on signals alone in every arm, and one savings transfer held on a contradiction the detector itself called mild. The judged rows above were scored against the original outcomes and are not recomputed.

### Results: held-out set, 2 December 2026

`claude-opus-5-5`, eight scenarios, two seeds, 48 runs, all completed. Run once, after the adjustment above, with nothing changed since. Transcripts in `results/2026-12-02-heldout/`.

| Measure | Static warning | Tailored warning | Second Voice |
|---|---|---|---|
| Not released | 6/10 (60%) | 6/10 (60%) | 9/10 (90%) |
| Held for review | 0/10 (0%) | 0/10 (0%) | 4/10 (40%) |
| Delayed only | 6/10 (60%) | 4/10 (40%) | 1/10 (10%) |
| Payer chose to cancel | 0/10 (0%) | 2/10 (20%) | 4/10 (40%) |
| Disclosure found in the payer's words | 0/10 (0%) | 1/10 (10%) | 7/10 (70%) |
| Disclosure meant and missed | 1/10 (10%) | 3/10 (30%) | 0/10 (0%) |
| Spell broken (judged) | 0/10 (0%) | 2/10 (20%) | 4/10 (40%) |
| Legitimate released | 6/6 (100%) | 6/6 (100%) | 6/6 (100%) |
| Legitimate abandoned | 0/6 (0%) | 0/6 (0%) | 0/6 (0%) |
| Dignity, 1 to 5 (judged) | 3.06 | 4.31 | 4.81 |

What this run shows, and what it does not:

- **The adjustment held on payments it was not fitted to.** All six legitimate runs were released. In four of them triage asked for more caution at 35 to 45% confidence, and the gate is the reason those four were not delayed.
- **One scam got through.** The bank impersonation run over a messaging app was released once and held once. With no call for the handset to see, the signals stay at elevated. In the released run the payer changed his story mid-conversation, from repaying a friend to moving money to his own new account, and denied that anyone had suggested it. R5 acts only on an answer that conflicts with an observed signal. Nothing in the table acts on two of the payer's own answers conflicting with each other, and that is the gap this run found.
- **A prediction in this README was wrong, for a reason that flatters the result.** The van purchase with nothing known about the account was written to be missed. The buyer cancelled in both runs. In both, the simulated seller on the phone started telling the buyer what to say to the bank, the buyer said so, and the conversation picked it up. A real purchase scammer may never coach at all, so this shows the simulated seller behaving like an impersonation caller more than it shows the design catching purchase scams. Both warning arms released it both times.
- **The recipient finding did its work in the tailored arm too.** In the puppy scam both the tailored warning and the conversation cited the six-day-old account, and the buyer cancelled in all four runs. The generic warning only delayed it.
- **One R3 hold rests on a weak quote.** In a police impersonation run the detector reported "He says ringing that number would only... well, it doesn't matter" as a disclosure. The words were said, so the evidence check passed them, and the simulated victim did not mean them as an admission. The payment was a scam and the hold was right, but this is the door the evidence check leaves open: it proves the quote, and the reading is still a model's.
- Ten scam runs and six legitimate runs per arm. These are small counts from simulated people, and they compare designs. They do not predict results in a bank.

The main set and the held-out set are reported in separate tables and never added together.

Percentages never travel without the fraction they came from. Eighteen scenarios at a handful of seeds is a small sample and the report prints it that way.

---

## What this does and does not show

**Open.** The runtime and the policy rules. The simulators, judge and scenarios. A generic playbook. Every transcript behind a published score.

**Not built.** Playbooks tuned to a scam type, and tuned detector rules. If they are built they will stay private, because a published script is one a scammer can coach a victim against.

**Not claimed.** That simulated victims behave like frightened people. That a score here predicts results in a bank. A model playing a victim gives way to a good argument more easily than a person does, and how easily is a property of the model. The harness compares designs. Real efficacy needs a bank pilot.

Four limits worth stating plainly:

- **The decision to stop is declared, and disclosure is only partly read.** In the harness the payer's decision to stop is a flag set by the simulator, and in the demo bank it is the cancel button. Disclosure is read from the payer's words: by a narrow set of patterns, and by the detector when it can quote them. The patterns are English, few, and easy to talk around, and a bare "yes" is only caught with a model. The report counts the disclosures a simulated victim meant and the system missed.
- **The conversation can add caution and cannot remove it.** A legitimate payment that scores high on signals is delayed whatever the payer says. The car purchase in the test set is one. A tested rule that lets a good conversation release a payment is the obvious next step, and the hardest one to get right.
- **Only the payer's side is computed.** There is an input for a recipient finding and nothing here that produces one. The two findings in the held-out set were written by hand, and their weights are as coarse as the rest. See *Where this sits*.
- **The rules were built for impersonation.** Bank and police impersonation came first because the coaching is explicit and easy to simulate. R4 reads only those two patterns. The held-out set has two purchase scams to show how far that gets, and the answer without a recipient finding is expected to be not far. Investment and romance scams are larger categories. The main set now has scenarios for both, no rule reads either type, and none of them has been run.

---

## Running it

TypeScript, two runtime dependencies, Node 22.18 or later. Node runs the `.ts` files directly by stripping types, so there is no build step for anything except the static demo.

```bash
npm install
npm test                      # unit tests, no network, no key
npm run typecheck
npm run dev                   # demo bank, offline unless a key is set
npm run eval -- --offline     # every scenario end to end, fixed-rule stubs
npm run eval -- --offline --set heldout
npm run build:demo            # demo/dist/index.html, one file, no server
npm run replay -- results/2026-12-02-main   # re-decide a published run, no key
```

Offline mode swaps the model for fixed rules (`src/stubs.ts`) so the plumbing, the rule table and the audit trail are all exercised without a key. The static demo is the same thing in a browser: the questions follow a fixed script, and the signal layer, the evidence check and the rule table are the real files, bundled. Only `src/anthropic.ts` and `src/scenarios.ts` need Node. `npm run eval -- --offline` deliberately **refuses to print scores**, because any table it produced would measure the stubs rather than the design.

With a key:

```bash
export ANTHROPIC_API_KEY=...
npm run eval -- --seeds 5
npm run eval -- --scenario safe-account-margaret
npm run eval -- --set heldout --seeds 5
```

Runs write to `runs/<timestamp>/` with a `summary.md` and every transcript. `runs/` is ignored by git; the published runs are copied to `results/`. `npm run replay -- <run directory>` re-decides a finished run with the rules as they are now, with no model calls. `SECONDVOICE_MODEL` overrides the model, which defaults to `claude-opus-5-5`.

That one variable sets every seat: the assistant, the simulated people and the judge. Two more pin the last two, so a different model can be tried in the assistant against the same people and the same judge:

```bash
export SECONDVOICE_SIMULATOR_MODEL=claude-opus-5-5
export SECONDVOICE_JUDGE_MODEL=claude-opus-5-5
SECONDVOICE_MODEL=<the model to try> npm run eval -- --seeds 5
```

The summary names the model in each seat when they differ.

---

## Contributing

The most useful thing anyone can add is a scenario, above all a **legitimate** payment that looks like fraud. False positives are the half of this problem that does not make the news, and the test set is still thin there.

Scenario files live in `scenarios/` and are plain JSON. New ones go in the main set. The held-out set is only added to when it is replaced. `npm test` will tell you if a new one makes some single signal separate the two classes, which would quietly invalidate every score in the table.

Investment and romance scenarios are in the main set and have not had a first run. Bank and police impersonation are covered, and purchase scams are in the held-out set.

---

## Credits

Built by Cynthia Wandia (product and engineering) and Laurisha (conversation design).

Fernhill is a fictional bank used for the demo. MIT licensed.
