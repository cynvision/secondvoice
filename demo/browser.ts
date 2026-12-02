/**
 * The demo bank with no server: the engine runs in the page.
 *
 * Everything the engine imports is plain TypeScript with no Node in it, so the
 * signal layer, the evidence check and the rule table here are the same files
 * the harness runs. The one thing missing is a model. The questions come from
 * the fixed script in src/stubs.ts, and the page says so.
 *
 * build.ts bundles this file and hands it the scenarios.
 */

import { StubModel } from "../src/model.ts";
import { OFFLINE_STUBS } from "../src/stubs.ts";
import type { PaymentContext } from "../src/types.ts";
import { card, openSession, type Session } from "./session.ts";

export function mount(scenarios: Array<{ id: string; context: PaymentContext }>): void {
  const model = new StubModel(OFFLINE_STUBS);
  const sessions = new Map<string, Session>();
  let counter = 0;

  const api = {
    async scenarios() {
      return { offline: true, model: model.name, scenarios: scenarios.map((s) => card(s.id, s.context)) };
    },
    async start(scenarioId: string) {
      const scenario = scenarios.find((s) => s.id === scenarioId);
      if (!scenario) throw new Error("no such scenario");
      const session = openSession(scenario.id, scenario.context, model);
      const sessionId = `local-${++counter}`;
      sessions.set(sessionId, session);
      return { sessionId, ...(await session.next()) };
    },
    async say(sessionId: string, text: string, askedToStop: boolean) {
      const session = sessions.get(sessionId);
      if (!session) throw new Error("no such session");
      session.say(text, askedToStop);
      const next = await session.next();
      if (next.kind !== "message") sessions.delete(sessionId);
      return next;
    },
  };

  (globalThis as { SecondVoiceLocal?: typeof api }).SecondVoiceLocal = api;
}
