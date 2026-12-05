import { defineAction } from "@agent-native/core/action";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { clerkPrompt, NO_ANSWER, outcomeFromStaff, outcomeSchema, transcriptText, turnSchema } from "../shared/engine/conversation.js";
import { getDb, schema } from "../server/db/index.js";
import { sanitizeTurns } from "../server/lib/call-sanitize.js";
import { recordCallResult } from "../server/lib/call-loop.js";
import { isScripted } from "../server/lib/call-mode.js";
import { loadOpenCall } from "../server/lib/case.js";
import { attempt, generateJson } from "../server/lib/gemini.js";

export default defineAction({
  description: "Close an open call from its transcript: read the outcome, then update the approval, the step and the activity trail. Used by the staff line.",
  schema: z.object({ callId: z.string(), turns: z.array(turnSchema).max(60) }),
  agentTool: false,
  run: async ({ callId, turns }) => {
    const { call, resource, household, step } = await loadOpenCall(callId);
    if (call.providerCallId) throw new Error("This call is on the phone network. The network closes it and reports the outcome; the staff line cannot finish it early.");
    const clean = sanitizeTurns(turns);
    const db = getDb();
    // Save the transcript and close the call first, so a failed read of the outcome never loses the call.
    await db.update(schema.calls).set({ status: "completed", transcript: clean }).where(eq(schema.calls.id, callId));

    const heard = clean.some((t) => t.who === "shelter");
    const read = !heard ? NO_ANSWER : isScripted() ? outcomeFromStaff(clean, resource.name) : await attempt(() => generateJson(clerkPrompt(resource), [{ who: "shelter", text: transcriptText(clean) }], outcomeSchema));
    if ("error" in read) return read;

    await db.update(schema.calls).set({ outcome: read }).where(eq(schema.calls.id, callId));
    await recordCallResult(household, call, resource, step, read, clean);
    return { outcome: read };
  },
});
