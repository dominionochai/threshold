import { defineAction } from "@agent-native/core/action";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { callerPrompt, lineSchema, scriptedStep, turnSchema } from "../shared/engine/conversation.js";
import { DEMO_CALL } from "../shared/demo/call-script.js";
import { getDb, schema } from "../server/db/index.js";
import { sanitizeTurns } from "../server/lib/call-sanitize.js";
import { isScripted } from "../server/lib/call-mode.js";
import { loadOpenCall } from "../server/lib/case.js";
import { attempt, generateJson } from "../server/lib/gemini.js";

export default defineAction({
  description: "The caller's next words in an open call, given what the other end has said so far. Saves the conversation as it happens so every screen can follow it. Used by the staff line.",
  schema: z.object({ callId: z.string(), turns: z.array(turnSchema).max(60) }),
  agentTool: false,
  run: async ({ callId, turns }) => {
    const { call, resource, household, step } = await loadOpenCall(callId);
    if (call.providerCallId) throw new Error("This call is on the phone network. The network reports what is said; the staff line cannot type over it.");
    const clean = sanitizeTurns(turns);
    const db = getDb();
    await db.update(schema.calls).set({ status: "live", transcript: clean }).where(eq(schema.calls.id, callId));

    const line = isScripted()
      ? scriptedStep(DEMO_CALL.agent.map((l) => l.text), clean)
      : await attempt(() => generateJson(callerPrompt(household, resource, step.need), clean, lineSchema));
    if ("error" in line) return line;

    await db.update(schema.calls).set({ transcript: [...clean, { who: "agent", text: line.say }] }).where(eq(schema.calls.id, callId));
    return line;
  },
});
