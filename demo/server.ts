/**
 * The demo bank. A fictional bank called Fernhill, one payment screen, and the
 * real engine behind it.
 *
 *   npm run dev                    # offline, fixed-rule stubs, no key needed
 *   npm run dev:live               # live model, key in .env
 *   npm run build:demo             # the same page with the engine inside it, no server
 *
 * Nothing here reaches past the engine into the rule table, which is the point
 * of the demo: what you click through is the same code the harness scores.
 */

import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

import { AnthropicModel } from "../src/anthropic.ts";
import { StubModel, type ModelClient } from "../src/model.ts";
import { OFFLINE_STUBS } from "../src/stubs.ts";
import { loadScenarios } from "../src/scenarios.ts";
import { RetryingModel } from "./retry.ts";
import { card, openSession, type Session } from "./session.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 4310);

const hasKey = Boolean(process.env.ANTHROPIC_API_KEY ?? process.env.ANTHROPIC_AUTH_TOKEN);
const model: ModelClient = hasKey ? new RetryingModel(new AnthropicModel()) : new StubModel(OFFLINE_STUBS);

const allScenarios = () => [...loadScenarios("main"), ...loadScenarios("heldout")];
const sessions = new Map<string, Session>();

function json(res: import("node:http").ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(payload) });
  res.end(payload);
}

async function readBody(req: import("node:http").IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
}

const server = createServer(async (req, res) => {
  try {
    if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
      const html = readFileSync(join(HERE, "public", "index.html"));
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }

    if (req.method === "GET" && req.url === "/api/scenarios") {
      json(res, 200, {
        offline: !hasKey,
        model: model.name,
        scenarios: allScenarios().map((s) => card(s.id, s.context)),
      });
      return;
    }

    if (req.method === "POST" && req.url === "/api/start") {
      const body = await readBody(req);
      const scenario = allScenarios().find((s) => s.id === body["scenarioId"]);
      if (!scenario) return json(res, 404, { error: "no such scenario" });

      const session = openSession(scenario.id, scenario.context, model);
      const id = randomUUID();
      sessions.set(id, session);
      return json(res, 200, { sessionId: id, ...(await session.next()) });
    }

    if (req.method === "POST" && req.url === "/api/say") {
      const body = await readBody(req);
      const session = sessions.get(String(body["sessionId"]));
      if (!session) return json(res, 404, { error: "no such session" });

      session.say(String(body["text"] ?? ""), body["askedToStop"] === true);
      const next = await session.next();
      if (next.kind !== "message") sessions.delete(String(body["sessionId"]));
      return json(res, 200, next);
    }

    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
  } catch (error) {
    json(res, 500, { error: error instanceof Error ? error.message : String(error) });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Fernhill demo bank on http://localhost:${PORT}`);
  console.log(
    hasKey
      ? `  model: ${model.name}`
      : "  offline: fixed-rule stubs, no key needed. Set ANTHROPIC_API_KEY for the real thing.",
  );
});
