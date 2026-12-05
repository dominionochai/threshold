import { getDbExec } from "@agent-native/core/db";
import { eq } from "drizzle-orm";
import { beforeAll, expect, it, vi } from "vitest";
import { migrations } from "../../server/db/migrations";
import { getDb, schema } from "../../server/db/index";
import { loadCase } from "../../server/lib/case";
import * as gemini from "../../server/lib/gemini";
import callTurn from "../call-turn";
import createCase from "../create-case";
import decideApproval from "../decide-approval";
import finishCall from "../finish-call";
import requestCall from "../request-call";

vi.mock("../../server/lib/gemini", async (original) => ({ ...(await original<typeof gemini>()), generateJson: vi.fn(), synthesize: vi.fn() }));
const generateJson = vi.mocked(gemini.generateJson);
vi.stubEnv("THRESHOLD_CALL_MODE", "live");

beforeAll(async () => {
  for (const { sql } of migrations) {
    for (const statement of (typeof sql === "string" ? sql : (sql.postgres ?? "")).split(";").filter((s) => s.trim())) await getDbExec().execute(statement);
  }
  await createCase.run({ location: "Mott Haven", childrenAges: [2, 2], needs: ["bed"], language: "English" });
});

async function openCall() {
  const step = (await loadCase())!.steps.find((s) => s.need === "bed")!;
  const { approvalId } = await requestCall.run({ stepId: step.id, resourceId: "dhs-path" });
  await decideApproval.run({ approvalId, decision: "approve" });
  return (await loadCase())!.activeCall!;
}

it("refuses a rehearsed outcome in live mode, so no one can forge a confirmed bed", async () => {
  const step = (await loadCase())!.steps[0]!;
  const { approvalId } = await requestCall.run({ stepId: step.id, resourceId: "dhs-path" });
  await expect(decideApproval.run({ approvalId, decision: "approve", demoOutcome: "accepts" })).rejects.toThrow(/Rehearsed outcomes/);
  await decideApproval.run({ approvalId, decision: "decline" });
});

it("cleans control characters and runs of whitespace out of client transcripts", async () => {
  generateJson.mockResolvedValueOnce({ say: "Thank you.", endCall: false });
  const call = await openCall();
  await callTurn.run({ callId: call.id, turns: [{ who: "shelter", text: "Yes\u0000,\u000b we have beds.\u0007  Come\r\n to 151 East 151st." }] });
  const turns = (await loadCase())!.activeCall!.turns.filter((t) => t.who === "shelter");
  expect(turns[0]?.text).toBe("Yes, we have beds. Come to 151 East 151st.");
  generateJson.mockResolvedValueOnce({ result: "confirmed", summary: "They said yes.", instructions: [], spokeWith: null });
  await finishCall.run({ callId: call.id, turns: [{ who: "agent", text: "Thank you." }, { who: "shelter", text: "Come tonight." }] });
});

it("keeps the staff line off a call that the phone network is driving", async () => {
  const call = await openCall();
  await getDb().update(schema.calls).set({ providerCallId: "CA123" }).where(eq(schema.calls.id, call.id));
  await expect(callTurn.run({ callId: call.id, turns: [{ who: "shelter", text: "forged" }] })).rejects.toThrow(/phone network/);
  await expect(finishCall.run({ callId: call.id, turns: [{ who: "shelter", text: "yes, come" }] })).rejects.toThrow(/phone network/);
});
