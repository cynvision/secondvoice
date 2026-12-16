/**
 * One participant's record. No name goes in it, only the code.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { CaseFile } from "../src/types.ts";
import type { PaymentKind, Ratings, StudyArm } from "./plan.ts";

export interface PaymentRecord {
  scenarioId: string;
  kind: PaymentKind;
  startedAt: string | null;
  endedAt: string | null;
  /** Engine failures before this payment finished. Reported, because a retry is a second chance. */
  failures: string[];
  file: CaseFile | null;
  ratings: Ratings | null;
}

export interface StudyRecord {
  code: string;
  arm: StudyArm;
  /** Rehearsals and pilots. They are stored apart and never counted. */
  rehearsal: boolean;
  model: string;
  /** The commit the engine was at, with "+changes" if the checkout was not clean. */
  commit: string;
  openedAt: string;
  finishedAt: string | null;
  consent: Record<string, boolean>;
  consentAt: string | null;
  payments: [PaymentRecord, PaymentRecord];
}

const HERE = dirname(fileURLToPath(import.meta.url));
export const DATA = join(HERE, "data");

export function folder(rehearsal: boolean): string {
  return rehearsal ? join(DATA, "rehearsal") : DATA;
}

export function save(record: StudyRecord): void {
  const dir = folder(record.rehearsal);
  mkdirSync(dir, { recursive: true });
  // Written beside and moved into place, so a crash never leaves half a file.
  const path = join(dir, `${record.code}.json`);
  writeFileSync(`${path}.tmp`, JSON.stringify(record, null, 2));
  renameSync(`${path}.tmp`, path);
}

export function read(code: string, rehearsal: boolean): StudyRecord | null {
  const path = join(folder(rehearsal), `${code}.json`);
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as StudyRecord) : null;
}

/** A session that stopped part-way is kept under another name. It is never overwritten. */
export function setAside(code: string, rehearsal: boolean): void {
  const dir = folder(rehearsal);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  renameSync(join(dir, `${code}.json`), join(dir, `${code}.stopped-${stamp}.json`));
}

/** Finished sessions only. */
export function finished(rehearsal = false): StudyRecord[] {
  const dir = folder(rehearsal);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /^P\d+\.json$/.test(f))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as StudyRecord)
    .filter((r) => r.finishedAt !== null);
}
