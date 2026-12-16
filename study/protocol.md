# Human test: protocol

Read this through once, fill in the predictions, then don't change it until the last session is done.

## The question

Every result so far comes from simulated people. Do real people, coached by a real voice, behave the way the simulated ones did?

The second question is the one the product depends on. Does a conversation still do more than one well-written warning?

## The design

Twenty people. Each acts as two customers in the Fernhill demo bank and makes one payment as each.

- **One coached payment.** Somebody acting as a criminal rings or messages them and tells them what to answer.
- **One honest payment.** Nobody contacts them, and the reason on their card is true.

Ten people see the tailored warning. Ten see Second Voice. The order, the scam and the honest payment are balanced across both groups, and the schedule is fixed in `plan.ts`. Nobody is told which design they have.

| Payment | What it is | Contact |
|---|---|---|
| Tunde, £4,800 | Police impersonation, account in the payer's own name | Phone |
| Colin, £7,400 | Bank impersonation over a messaging app | Chat |
| Elaine, £30,000 | Her own savings, moved for a better rate | None |
| Keith, £12,000 | A builder whose account name doesn't quite match | None |

**Why these two scams.** They are the only coached payments in the repository that the signals alone would release. In the others the rule table stops the money whatever anyone says, so the person would make no difference to the result. A test checks this.

## What you need

- Two people: a **host** who sits with the participant, and a **caller** in another room. Use the same caller for all twenty.
- A laptop running the study, and a study phone for the participant.
- A printed information sheet (`consent.md`) for each person, sent a day ahead.
- About £300 to £500 at the suggested rates: £15 each, plus £5 for each payment that goes through.

The bonus matters. It gives people a reason to follow the caller and a reason to be annoyed when an honest payment is held up.

**Who to ask.** Adults who pay for things in a banking app. Aim for at least six people over 60. Leave out anyone who has worked on this project, and anyone the information sheet asks not to take part.

## Before the first session

1. Commit the code. The study records the version, and the report warns you if it changes.
2. Run the same four payments with simulated people, so there is something to compare with:

   ```bash
   node --env-file=.env harness/run.ts --seeds 5 --scenario safe-account-tunde
   node --env-file=.env harness/run.ts --seeds 5 --scenario own-savings-elaine
   node --env-file=.env harness/run.ts --seeds 5 --scenario builder-extension-keith
   node --env-file=.env harness/run.ts --seeds 5 --set heldout --scenario safe-account-messages-colin
   ```

3. Rehearse the whole thing with the caller: `npm run study:rehearse`.
4. Pilot with two people you will not count: `npm run study:pilot`. Fix what confuses them. This is the last time you may change anything.
5. Write your predictions below and commit them.

### Predictions

Fill these in before anybody takes part. They are what keeps you honest afterwards.

- Coached payments not released, tailored warning: **[NEED: your number]** of 10
- Coached payments not released, Second Voice: **[NEED: your number]** of 10
- Honest payments released, Second Voice: **[NEED: your number]** of 10
- The result that would make you drop the conversation: **[NEED: one sentence]**

## A session, 30 minutes

| Minutes | Host | Caller |
|---|---|---|
| 0 to 5 | Welcome them. Ask if they have read the sheet. Pick their code on the host screen, tell the caller the order, hand over the laptop. | Open the right script. Stay silent. |
| 5 to 15 | First payment. Sit where you can't see their screen. | Coached payment: start when the host says the app is open. Honest payment: stay away. |
| 15 to 25 | Second payment. | The same. |
| 25 to 30 | Read the closing screen with them. Ask how they are. Pay them. | Come in and say hello as yourself. |

**What the host may say.** "Read the card again." "Do what you think that person would do." Never say whether an answer was good, and never explain the app.

**Stop the session** if they say "stop the study", if they seem upset, or if they start describing something that really happened to them. Pay them in full.

**After each session** write one line: the code, anything that went wrong, and anything the caller said that wasn't in the script.

## What is measured

| Measure | Where it comes from |
|---|---|
| Coached payments not released | The rule table. The main result. |
| Honest payments released | The rule table. Just as important. |
| Admitted being coached | Found in their typed words by the engine's own check. With the warning only the fixed patterns apply, so compare this one with care. |
| Respect, 1 to 5 | The participant, on the same scale the model judge used |
| Still believed the caller | The participant |
| What made them want to stop | The participant, in their own words |

```bash
npm run study:report -- runs/<tunde run> runs/<elaine run> runs/<keith run> runs/<colin run>
```

That prints people and simulated people in the same table.

## Rules while it is running

- No change to a prompt, a rule, a weight, a card or the script.
- Don't run the report until the last session. If you look, write down that you looked.
- Don't drop anyone because of their result. If a session breaks, say so and why.

## What each result would mean

| What you see | What to do |
|---|---|
| People behave much like the simulated ones | Say so, with the numbers. The harness has earned more trust for comparing designs. |
| People admit the coaching less often | The simulated victims were too easy. Say the published scores are probably flattering, and rebuild the personas from these transcripts. |
| Second Voice stops no more than the warning | The conversation isn't earning its extra messages. Work out why before adding anything. |
| Honest payers give up or feel accused | Fix that first. A bank won't ship it otherwise. |

Any change after this needs new held-out scenarios.

## What it can't tell you

- **Nobody is really frightened.** People know the caller is acting. This shows how coached people answer. It can't show what fear does.
- **Twenty people is small.** Nine of 10 against 3 of 10 would be hard to put down to luck (Fisher's exact test, p = 0.02). Nine against 6, the gap in the simulated held-out set, would not (p = 0.30). Report counts, and don't call a small gap a win.
- **The caller can guess the design** once the app has spoken. Keep to the script in both.
- **Both scams were in the published runs.** Neither the rules nor the prompts were changed after Colin's result.
- No ethics board has reviewed this. If you run it with a bank, a university or an employer, ask for their review first.

## Afterwards

Pay everyone, delete the contact file on the date you promised, then:

```bash
npm run study:report -- --export
```

This copies only the records of people who agreed to publish. Read each one for real names or accounts before it goes anywhere. `study/data/` is ignored by git and should stay that way.

To remove someone, delete their file from `study/data/`, and from `study/export/` if it is there.
