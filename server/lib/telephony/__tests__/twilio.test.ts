import { createHmac } from "node:crypto";
import { expect, it } from "vitest";
import { expectedSignature, verifySignature } from "../twilio";
import { errorTwiML, openingTwiML, turnTwiML, xmlEscape } from "../twiml";

const config = { accountSid: "ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", authToken: "test-token", fromNumber: "+12125550000" };

it("signs and verifies a Twilio webhook request", () => {
  const params = { CallSid: "CA123", SpeechResult: "Yes, we have beds" };
  const signature = expectedSignature(config, "https://threshold.example/telephony/voice?call=call-1", params);
  expect(verifySignature(config, signature, "https://threshold.example/telephony/voice?call=call-1", params)).toBe(true);
});

it("rejects a forged or missing signature", () => {
  const forged = createHmac("sha1", "wrong-token").update("https://threshold.example/telephony/voice?call=call-1", "utf8").digest("base64");
  expect(verifySignature(config, forged, "https://threshold.example/telephony/voice?call=call-1", { CallSid: "CA123" })).toBe(false);
  expect(verifySignature(config, undefined, "https://threshold.example/telephony/voice?call=call-1", {})).toBe(false);
});

it("escapes XML in spoken lines", () => {
  expect(xmlEscape(`<Say> "a" & 'b' </Say>`)).toBe("&lt;Say&gt; &quot;a&quot; &amp; &apos;b&apos; &lt;/Say&gt;");
  const twiml = openingTwiML([`Ask for "the bed list" & <intake>`], "https://x.example/voice?call=1");
  expect(twiml).toContain(`Ask for &quot;the bed list&quot; &amp; &lt;intake&gt;`);
  expect(turnTwiML(`Come to <the door> & knock`, "https://x.example/voice?call=1", false)).toContain(`Come to &lt;the door&gt; &amp; knock`);
  expect(errorTwiML()).toContain("<Hangup />");
});
