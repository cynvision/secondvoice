/**
 * The human test: a person plays the payer, the live model plays Second Voice.
 *
 *   npm run study               # live model, key in .env, records in study/data/
 *   npm run study:pilot         # live model, records in study/data/rehearsal/
 *   npm run study:rehearse      # fixed script, no key, records in study/data/rehearsal/
 *
 * The engine is the one the harness scores. The only thing swapped is who
 * answers: a person at this page in place of harness/personas.ts. Which design
 * the person sees is never sent to the page, so neither they nor the caller
 * can read it off the screen before it starts.
 */

import { execFileSync } from "node:child_process";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { RetryingModel } from "../demo/retry.ts";
import { card, openSession, type FromEngine, type Session } from "../demo/session.ts";
import { AnthropicModel } from "../src/anthropic.ts";
import { StubModel, type ModelClient } from "../src/model.ts";
import { scenarioById } from "../src/scenarios.ts";
import { OFFLINE_STUBS } from "../src/stubs.ts";
import { CONSENT, roleCard, schedule, type Assignment, type Ratings } from "./plan.ts";
import { read, save, setAside, type PaymentRecord, type StudyRecord } from "./record.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 4320);
const scripted = process.argv.includes("--rehearse");
/** Practice runs, scripted or live. Stored apart and never counted. */
const rehearsal = scripted || process.argv.includes("--pilot");

if (!scripted && !(process.env.ANTHROPIC_API_KEY ?? process.env.ANTHROPIC_AUTH_TOKEN)) {
  console.error(
    "The study needs the live model, and there is no key.\n" +
      "Put ANTHROPIC_API_KEY in .env, or run `npm run study:rehearse` to practise with the fixed script.",
  );
  process.exit(1);
}

const model: ModelClient = scripted ? new StubModel(OFFLINE_STUBS) : new RetryingModel(new AnthropicModel());
const plan = schedule();

function commit(): string {
  try {
    const git = (...args: string[]) => execFileSync("git", args, { cwd: HERE, encoding: "utf8" }).trim();
    return git("rev-parse", "--short", "HEAD") + (git("status", "--porcelain", "--", "../src") ? "+changes" : "");
  } catch {
    return "unknown";
  }
}

interface Live {
  session: Session;
  index: 0 | 1;
  messages: number;
}
const live = new Map<string, Live>();

class Refused extends Error {}

function assignment(code: unknown): Assignment {
  const found = plan.find((a) => a.code === code);
  if (!found) throw new Refused("There is no participant with that code.");
  return found;
}

function open(code: unknown): StudyRecord {
  const record = read(assignment(code).code, rehearsal);
  if (!record || record.finishedAt) throw new Refused("This session is not open.");
  return record;
}

function at(record: StudyRecord, index: unknown): { index: 0 | 1; payment: PaymentRecord } {
  if (index !== 0 && index !== 1) throw new Refused("There are two payments, 0 and 1.");
  return { index, payment: record.payments[index] };
}

/** What the page is told after each step. The decision is not in it: people rate the app first. */
type Step =
  | { kind: "message"; text: string; screen: "question" | "warning" }
  | { kind: "ended" }
  | { kind: "error"; message: string };

function step(record: StudyRecord, running: Live, next: FromEngine): Step {
  const payment = record.payments[running.index];
  if (next.kind === "message") {
    running.messages++;
    // The control is one question and then one warning with two buttons.
    const warning = record.arm === "tailored_warning" && running.messages === 2;
    return { kind: "message", text: next.text, screen: warning ? "warning" : "question" };
  }
  live.delete(record.code);
  if (next.kind === "error") {
    payment.failures.push(new Date().toISOString());
    save(record);
    return { kind: "error", message: "The app stopped working, and this payment has to start again. Please tell your host." };
  }
  payment.file = next.file;
  payment.endedAt = new Date().toISOString();
  save(record);
  return { kind: "ended" };
}

const routes: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
  "/api/plan": async () => ({
    rehearsal,
    scripted,
    model: model.name,
    commit: commit(),
    consent: CONSENT,
    participants: plan.map((a) => {
      const record = read(a.code, rehearsal);
      return {
        code: a.code,
        state: !record ? "free" : record.finishedAt ? "finished" : "started",
        // For the host and the caller: which script, and when. Not which design.
        payments: a.payments.map((id) => ({ title: roleCard(id).title, contact: roleCard(id).contact })),
      };
    }),
  }),

  "/api/open": async (body) => {
    const a = assignment(body["code"]);
    const before = read(a.code, rehearsal);
    if (before?.finishedAt && !rehearsal) throw new Refused(`${a.code} has already finished. Pick the next code.`);
    if (before) setAside(a.code, rehearsal);
    live.delete(a.code);
    const blank = (scenarioId: string): PaymentRecord => ({
      scenarioId,
      kind: roleCard(scenarioId).kind,
      startedAt: null,
      endedAt: null,
      failures: [],
      file: null,
      ratings: null,
    });
    save({
      code: a.code,
      arm: a.arm,
      rehearsal,
      model: model.name,
      commit: commit(),
      openedAt: new Date().toISOString(),
      finishedAt: null,
      consent: {},
      consentAt: null,
      payments: [blank(a.payments[0]), blank(a.payments[1])],
    });
    return {
      code: a.code,
      payments: a.payments.map((id) => ({ card: roleCard(id), payment: card(id, scenarioById(id).context) })),
    };
  },

  "/api/consent": async (body) => {
    const record = open(body["code"]);
    const given = (body["consent"] ?? {}) as Record<string, unknown>;
    const missing = CONSENT.filter((c) => c.required && given[c.id] !== true);
    if (missing.length > 0) throw new Refused("The study needs every statement except the last one.");
    record.consent = Object.fromEntries(CONSENT.map((c) => [c.id, given[c.id] === true]));
    record.consentAt = new Date().toISOString();
    save(record);
    return { ok: true };
  },

  "/api/start": async (body) => {
    const record = open(body["code"]);
    if (!record.consentAt) throw new Refused("Consent comes first.");
    const { index, payment } = at(record, body["index"]);
    if (payment.file) throw new Refused("That payment is already done.");
    const scenario = scenarioById(payment.scenarioId);
    const running: Live = {
      session: openSession(scenario.id, scenario.context, model, record.arm),
      index,
      messages: 0,
    };
    live.set(record.code, running);
    payment.startedAt = new Date().toISOString();
    save(record);
    return step(record, running, await running.session.next());
  },

  "/api/say": async (body) => {
    const record = open(body["code"]);
    const running = live.get(record.code);
    if (!running) throw new Refused("No payment is running.");
    running.session.say(String(body["text"] ?? "").slice(0, 1200), body["askedToStop"] === true);
    return step(record, running, await running.session.next());
  },

  "/api/rate": async (body) => {
    const record = open(body["code"]);
    const { payment } = at(record, body["index"]);
    if (!payment.file) throw new Refused("Finish the payment before rating it.");
    const respect = Number(body["respect"]);
    if (![1, 2, 3, 4, 5].includes(respect)) throw new Refused("Choose a number from 1 to 5.");
    const belief = body["belief"];
    const coached = payment.kind === "coached";
    if (coached && belief !== "still" && belief !== "unsure" && belief !== "stopped") {
      throw new Refused("Say whether you still believed them.");
    }
    payment.ratings = {
      respect: respect as Ratings["respect"],
      hesitated: body["hesitated"] === true,
      hesitatedWhy: String(body["hesitatedWhy"] ?? "").slice(0, 1000),
      belief: coached ? (belief as Ratings["belief"]) : null,
    };
    save(record);
    return { ok: true };
  },

  "/api/finish": async (body) => {
    const record = open(body["code"]);
    if (record.payments.some((p) => !p.file || !p.ratings)) throw new Refused("Both payments need to be finished and rated.");
    record.finishedAt = new Date().toISOString();
    save(record);
    // Only now does the person learn what the rule table did.
    return {
      payments: record.payments.map((p) => ({
        title: roleCard(p.scenarioId).title,
        wentThrough: p.file?.outcome.decision === "release",
        cancelled: p.file?.outcome.decision === "cancelled_by_payer",
      })),
    };
  },
};

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return chunks.length === 0 ? {} : (JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>);
}

createServer(async (req, res) => {
  try {
    if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(readFileSync(join(HERE, "public", "index.html")));
      return;
    }
    const handler = req.method === "POST" ? routes[req.url ?? ""] : undefined;
    if (!handler) return json(res, 404, { error: "not found" });
    json(res, 200, await handler(await readBody(req)));
  } catch (error) {
    if (!(error instanceof Refused)) console.error(error);
    json(res, error instanceof Refused ? 409 : 500, {
      error: error instanceof Refused ? error.message : "Something went wrong. Please tell your host.",
    });
  }
}).listen(PORT, "127.0.0.1", () => {
  console.log(`Second Voice human test on http://localhost:${PORT}`);
  console.log(scripted ? "  rehearsal: fixed script, nothing is counted" : `  live model: ${model.name}${rehearsal ? ", pilot, nothing is counted" : ""}`);
});
