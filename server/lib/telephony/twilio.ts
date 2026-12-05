import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Twilio REST calls and webhook authentication. Uses fetch only, so no new
 * dependency. The webhook signature check follows Twilio's documented scheme:
 * HMAC-SHA1 over the full request URL plus its sorted form parameters, keyed
 * with the auth token.
 */

const API = "https://api.twilio.com/2010-04-01/Accounts";

export interface TwilioConfig {
  accountSid: string;
  authToken: string;
  fromNumber: string;
}

/** Place an outbound call. Returns the network's id for it. */
export async function placeCall(config: TwilioConfig, to: string, twiml: string, statusUrl: string): Promise<string> {
  const body = new URLSearchParams({ To: to, From: config.fromNumber, Twiml: twiml, StatusCallback: statusUrl, StatusCallbackEvent: "completed" });
  const res = await fetch(`${API}/${config.accountSid}/Calls.json`, {
    method: "POST",
    headers: { authorization: `Basic ${btoa(`${config.accountSid}:${config.authToken}`)}`, "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    console.error(`[threshold] Twilio call failed (${res.status}): ${detail}`);
    throw new Error(`The phone network refused the call (${res.status}). Nothing was dialed.`);
  }
  const json = (await res.json()) as { sid?: string };
  if (!json.sid) throw new Error("The phone network accepted the call but returned no id.");
  return json.sid;
}

/** The expected value of Twilio's X-Twilio-Signature header for a request. */
export function expectedSignature(config: TwilioConfig, url: string, params: Record<string, string>): string {
  const ordered = Object.keys(params)
    .sort()
    .map((k) => `${k}${params[k]}`)
    .join("");
  return createHmac("sha1", config.authToken).update(`${url}${ordered}`, "utf8").digest("base64");
}

/** True when the request really came from Twilio. Constant-time comparison. */
export function verifySignature(config: TwilioConfig, signature: string | undefined, url: string, params: Record<string, string>): boolean {
  if (!signature) return false;
  const expected = expectedSignature(config, url, params);
  const a = Buffer.from(expected, "base64");
  const b = Buffer.from(signature, "base64");
  return a.length === b.length && timingSafeEqual(a, b);
}
