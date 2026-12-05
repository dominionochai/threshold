import { runAuthGuard } from "@agent-native/core/server";
import { defineEventHandler, getRequestURL } from "h3";

/**
 * /telephony/* webhooks are called by the phone network with no session.
 * They authenticate themselves with Twilio's X-Twilio-Signature header,
 * verified inside the handlers, so the session guard does not apply to them.
 */
export default defineEventHandler(async (event) => {
  if (getRequestURL(event).pathname.startsWith("/telephony/")) return;
  return runAuthGuard(event);
});
