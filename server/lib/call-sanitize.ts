/**
 * Call input hygiene. The transcript is the evidence ledger for the SNAP claim,
 * so anything a client submits is cleaned here before it reaches the database:
 * control characters stripped, whitespace collapsed, length capped.
 */

const CONTROL = /[\u0000-\u0008\u000e-\u001f\u007f]/g;

/** One spoken or written line, safe to store and to read aloud. */
export function cleanLine(text: string, max: number): string {
  return text
    .replace(/[\t\n\r]/g, " ")
    .replace(CONTROL, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}

export const MAX_TURNS = 60;
export const MAX_TURN_TEXT = 1000;

/** The client's version of the conversation so far, made safe to persist. */
export function sanitizeTurns(turns: readonly { who: "agent" | "shelter"; text: string }[]): { who: "agent" | "shelter"; text: string }[] {
  return turns
    .slice(-MAX_TURNS)
    .map((t) => ({ who: t.who, text: cleanLine(t.text, MAX_TURN_TEXT) }))
    .filter((t) => t.text.length > 0);
}

export const MAX_SCRIPT_LINES = 12;
export const MAX_SCRIPT_LINE = 600;

/** The parent's edited call script, made safe to store and to speak. */
export function sanitizeScript(lines: readonly string[]): string[] {
  return lines
    .slice(0, MAX_SCRIPT_LINES)
    .map((l) => cleanLine(l, MAX_SCRIPT_LINE))
    .filter((l) => l.length > 0);
}
