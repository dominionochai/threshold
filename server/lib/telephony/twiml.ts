/** Minimal TwiML builders. Text is XML-escaped; attribute values are always ours. */

export function xmlEscape(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * The opening of a real call: the approved script, then a gather that waits
 * for the facility to speak. Their reply comes back to the voice webhook.
 */
export function openingTwiML(script: readonly string[], actionUrl: string): string {
  const lines = script.map((l) => `  <Say>${xmlEscape(l)}</Say>`).join("\n");
  return `<Response>\n${lines}\n  <Gather input="speech" method="POST" action="${xmlEscape(actionUrl)}" speechTimeout="auto" actionOnEmptyResult="true" />\n</Response>`;
}

/** The caller's next line plus another gather, or a hang-up when the call is done. */
export function turnTwiML(text: string, actionUrl: string, endCall: boolean): string {
  const say = `  <Say>${xmlEscape(text)}</Say>`;
  if (endCall) return `<Response>\n${say}\n  <Hangup />\n</Response>`;
  return `<Response>\n${say}\n  <Gather input="speech" method="POST" action="${xmlEscape(actionUrl)}" speechTimeout="auto" actionOnEmptyResult="true" />\n</Response>`;
}

/** What is said when the model fails mid-call: a plain goodbye, never a hang-up silence. */
export function errorTwiML(): string {
  return `<Response>\n  <Say>I'm sorry, my line is having trouble. Please try this call again in a few minutes.</Say>\n  <Hangup />\n</Response>`;
}
