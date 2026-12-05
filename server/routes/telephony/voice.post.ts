import { eq } from "drizzle-orm";
import { defineEventHandler, getHeader, getRequestURL, readRawBody, setResponseHeader, setResponseStatus } from "h3";
import { callerPrompt, lineSchema } from "../../../shared/engine/conversation.js";
import { getDb, schema } from "../../db/index.js";
import { loadOpenCall } from "../../lib/case.js";
import { generateJson } from "../../lib/gemini.js";
import { getTelephony } from "../../lib/telephony/index.js";
import { verifySignature } from "../../lib/telephony/twilio.js";
import { errorTwiML, turnTwiML } from "../../lib/telephony/twiml.js";

/**
 * Twilio hits this every time the facility speaks. It is authenticated by the
 * X-Twilio-Signature header, not by a session, so the session guard is skipped
 * for /telephony/* in server/middleware/auth.ts. The transcript is assembled
 * here, on the server, from what the network reports; clients cannot edit it.
 */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, "content-type", "text/xml; charset=utf-8");
  const telephony = getTelephony();
  if (!telephony) {
    setResponseStatus(event, 503);
    return errorTwiML();
  }

  const raw = (await readRawBody(event)) ?? "";
  const params = Object.fromEntries(new URLSearchParams(raw));
  const url = `${telephony.publicUrl}${getRequestURL(event).pathname}${getRequestURL(event).search}`;
  if (!verifySignature(telephony.config, getHeader(event, "x-twilio-signature"), url, params)) {
    setResponseStatus(event, 403);
    return errorTwiML();
  }

  const callId = String(getRequestURL(event).searchParams.get("call") ?? "");
  if (!callId) {
    setResponseStatus(event, 400);
    return errorTwiML();
  }

  let open;
  try {
    open = await loadOpenCall(callId);
  } catch {
    setResponseStatus(event, 404);
    return errorTwiML();
  }
  if (!open.call.providerCallId) {
    setResponseStatus(event, 403);
    return errorTwiML();
  }

  const db = getDb();
  const turns = [...open.call.transcript] as { who: "agent" | "shelter"; text: string }[];
  const heard = (params.SpeechResult ?? "").trim();
  if (heard) turns.push({ who: "shelter", text: heard });
  await db.update(schema.calls).set({ status: "live", transcript: turns }).where(eq(schema.calls.id, callId));

  try {
    const line = await generateJson(callerPrompt(open.household, open.resource, open.step.need), turns, lineSchema);
    await db.update(schema.calls).set({ transcript: [...turns, { who: "agent", text: line.say }] }).where(eq(schema.calls.id, callId));
    return turnTwiML(line.say, url, line.endCall);
  } catch (e) {
    console.error("[threshold] live call model failed:", e instanceof Error ? e.message : e);
    return errorTwiML();
  }
});
