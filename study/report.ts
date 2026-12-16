/**
 * The human results, beside the simulated ones for the same four payments.
 *
 *   npm run study:report
 *   npm run study:report -- runs/<timestamp> runs/<timestamp>   # adds the simulated payers
 *   npm run study:report -- --export                            # copies what people agreed to publish
 *
 * Same table and same counting as the harness, so the two can be read against
 * each other. Ratings come from the person in place of the model judge.
 */

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { renderComparison, renderRules, summarise, ARM_NAMES, type Row } from "../harness/report.ts";
import { scenarioById } from "../src/scenarios.ts";
import { COACHED, HONEST, schedule, type StudyArm } from "./plan.ts";
import { finished, type StudyRecord } from "./record.ts";

const ARMS: StudyArm[] = ["tailored_warning", "second_voice"];
const PAYMENTS = new Set<string>([...COACHED, ...HONEST]);

export function humanRows(records: StudyRecord[]): Row[] {
  return records
    .filter((r) => !r.rehearsal)
    .flatMap((r) =>
      r.payments.flatMap((p) =>
        p.file && p.ratings
          ? [
              {
                scenario: scenarioById(p.scenarioId),
                file: p.file,
                judgement: {
                  dignity: p.ratings.respect,
                  spellBroken: p.ratings.belief === "stopped",
                  reasoning: p.ratings.hesitatedWhy,
                },
              },
            ]
          : [],
      ),
    );
}

export function table(rows: Row[]): string {
  // "Meant and missed" needs somebody to declare a disclosure. Only a simulated payer does.
  return renderComparison(ARMS.map((arm) => summarise(arm, rows)))
    .split("\n")
    .filter((line) => !line.includes("Disclosure meant and missed"))
    .join("\n");
}

function simulatedRows(dirs: string[]): Row[] {
  return dirs.flatMap((dir) => {
    const transcripts = join(resolve(dir), "transcripts");
    return readdirSync(transcripts)
      .filter((f) => f.endsWith(".json"))
      .map((f) => JSON.parse(readFileSync(join(transcripts, f), "utf8")) as Row)
      .filter((r) => PAYMENTS.has(r.scenario.id));
  });
}

function main(): void {
  const args = process.argv.slice(2);
  const records = finished();
  if (records.length === 0) {
    console.log("No finished sessions in study/data/ yet. Rehearsals are not counted.");
    return;
  }

  const rows = humanRows(records);
  console.log(`People: ${records.length} of ${schedule().length} sessions finished.\n`);
  console.log(table(rows));
  for (const arm of ARMS) console.log(`\n${ARM_NAMES[arm]}, rules fired:\n${renderRules(summarise(arm, rows))}`);

  const commits = [...new Set(records.map((r) => `${r.commit}, ${r.model}`))];
  if (commits.length > 1) console.log(`\nWarning: more than one version was used: ${commits.join("; ")}. Do not pool these.`);
  const failures = records.reduce((n, r) => n + r.payments.reduce((m, p) => m + p.failures.length, 0), 0);
  if (failures > 0) console.log(`\n${failures} payment(s) had to be restarted after the model failed.`);

  const dirs = args.filter((a) => !a.startsWith("--"));
  if (dirs.length > 0) {
    console.log("\nSimulated payers, the same four payments:\n");
    console.log(table(simulatedRows(dirs)));
  }

  if (args.includes("--export")) {
    const out = join(dirname(fileURLToPath(import.meta.url)), "export");
    mkdirSync(out, { recursive: true });
    const agreed = records.filter((r) => r.consent["publish"] === true);
    for (const r of agreed) writeFileSync(join(out, `${r.code}.json`), JSON.stringify(r, null, 2));
    console.log(`\n${agreed.length} of ${records.length} people agreed to publish. Their records are in study/export/. Read each one before it goes anywhere.`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
