import { isScripted } from "../call-mode.js";
import { placeCall, type TwilioConfig } from "./twilio.js";
import { openingTwiML } from "./twiml.js";

/**
 * Real telephony, over the phone network. Configured only when live mode is on
 * and all three Twilio variables plus a public URL are set; otherwise calls
 * fall back to the staff line, and the UI keeps saying calls are rehearsed.
 */

export interface Telephony {
  config: TwilioConfig;
  publicUrl: string;
  dial: (input: { to: string; script: readonly string[]; callId: string }) => Promise<string>;
}

export function telephonyConfig(): { config: TwilioConfig; publicUrl: string } | null {
  if (isScripted()) return null;
  const accountSid = process.env.TWILIO_ACCOUNT_SID; // guard:allow-env-credential — the service's own Twilio account, deploy-level; webhooks have no user session to resolve per-user credentials
  const authToken = process.env.TWILIO_AUTH_TOKEN; // guard:allow-env-credential — deploy-level, see above
  const fromNumber = process.env.TWILIO_PHONE_NUMBER; // guard:allow-env-credential — deploy-level, see above
  const publicUrl = (process.env.THRESHOLD_PUBLIC_URL ?? process.env.BETTER_AUTH_URL ?? "").replace(/\/+$/, ""); // guard:allow-env-credential — deploy URL, not a user credential
  if (!accountSid || !authToken || !fromNumber || !publicUrl) return null;
  return { config: { accountSid, authToken, fromNumber }, publicUrl };
}

export function makeTelephony(config: TwilioConfig, publicUrl: string): Telephony {
  return {
    config,
    publicUrl,
    dial: async ({ to, script, callId }) => {
      const twiml = openingTwiML(script, `${publicUrl}/telephony/voice?call=${encodeURIComponent(callId)}`);
      return placeCall(config, to, twiml, `${publicUrl}/telephony/status?call=${encodeURIComponent(callId)}`);
    },
  };
}

/** The configured provider, or null when calls should use the staff line. */
export function getTelephony(): Telephony | null {
  const configured = telephonyConfig();
  return configured ? makeTelephony(configured.config, configured.publicUrl) : null;
}
