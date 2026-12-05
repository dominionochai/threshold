import { and, eq, inArray } from "drizzle-orm";
import { defineEventHandler, getHeader, getRequestURL, readRawBody, setResponseStatus } from "h3";
import { clerkPrompt, NO_ANSWER, outcomeSchema, transcriptText, type Outcome } from "../../../shared/engine/conversation.js";
import { resources } from "../../../shared/data/resources.js";
import { getDb, schema } from "../../db/index.js";
import { appendEvent, loadCase } from "../../lib/case.js";
import { recordCallResult } from "../../lib/call-loop.js";
import { attempt, generateJson } from "../../lib/gemini.js";
import { getTelephony } from "../../lib/telephony/index.js";
import { verifySignature } from "../../lib/telephony/twilio.js";

const OPEN = ["ringing", "live"];
const ENDED = ["completed", "busy", "failed", "no-answer", "canceled"];

/** Twilio's final report on a network call. Closes the call and reads the outcome from the real transcript. */
export default defineEventHandler(async (event) => {
  const telephony = getTelephony();
  if (!telephony) {
    setResponseStatus(event, 503);
    return "telephony not configured";
  }

  const raw = (await readRawBody(event)) ?? "";
  const params = Object.fromEntries(new URLSearchParams(raw));
  const url = `${telephony.publicUrl}${getRequestURL(event).pathname}${getRequestURL(event).search}`;
  if (!verifySignature(telephony.config, getHeader(event, "x-twilio-signature"), url, params)) {
    setResponseStatus(event, 403);
    return "bad signature";
  }

  const callId = String(getRequestURL(event).searchParams.get("call") ?? "");
  if (!callId || !ENDED.includes(params.CallStatus ?? "")) return "ignored";

  const db = getDb();
  const [call] = await db.select().from(schema.calls).where(and(eq(schema.calls.id, callId), inArray(schema.calls.status, OPEN)));
  if (!call || !call.providerCallId) {
    setResponseStatus(event, 404);
    return "no open network call";
  }

  await db.update(schema.calls).set({ status: "completed" }).where(eq(schema.calls.id, callId));
  const resource = resources.find((r) => r.id === call.resourceId);
  const household = await loadCase();
  const step = household?.steps.find((s) => s.id === call.stepId);
  if (!resource || !household || household.id !== call.householdId || !step) return "no case for call";

  const turns = (call.transcript ?? []) as { who: "agent" | "shelter"; text: string }[];
  const heard = turns.some((t) => t.who === "shelter");
  let read: Outcome | { error: string } = !heard
    ? NO_ANSWER
    : await attempt(() => generateJson(clerkPrompt(resource), [{ who: "shelter", text: transcriptText(turns) }], outcomeSchema));
  if ("error" in read) {
    read = { ...NO_ANSWER, summary: "The call ended before its outcome could be read." };
    await appendEvent(household.id, "CALL_UNCLEAR", `The call to ${resource.name} ended before its outcome could be read. Read the transcript and decide.`);
  }

  await db.update(schema.calls).set({ outcome: read }).where(eq(schema.calls.id, callId));
  await recordCallResult(household, call, resource, step, read, turns);
  return "ok";
});
