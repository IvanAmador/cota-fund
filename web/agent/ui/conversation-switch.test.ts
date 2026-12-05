import { expect, it } from "vitest";
import type { UIMessage } from "ai";
import { createConversationStore } from "./conversation-store";
import { createProposalStore } from "./proposal-store";
import { proposalIdOf } from "./messages";
import { decideConversationSwitch } from "./conversation-switch";

it("decide A → B → A e preserva a proposta pendente", () => {
  const a = [{ id: "a", role: "assistant", parts: ["livre", "pendente"].map(toolCallId => ({ type: "tool-proposeTransfer", toolCallId, state: "output-available", output: { status: "proposal", intent: {} } })) }] as unknown as UIMessage[];
  const b = [{ id: "b", role: "user", parts: [{ type: "text", text: "Oi" }] }] as UIMessage[];
  const conversations = createConversationStore(null); const proposals = createProposalStore();
  const free = proposalIdOf("a", "livre"); const pending = proposalIdOf("a", "pendente");
  for (const id of [free, pending]) { proposals.dispatch(id, { type: "SIMULATE", key: "k" }); proposals.dispatch(id, { type: "SIMULATE_OK", key: "k", at: 1 }); }
  proposals.acquire(pending); proposals.consume(pending, "k", 1); proposals.dispatch(pending, { type: "HASH", hash: "0x12" });
  conversations.set("b", b);
  const toB = decideConversationSwitch("A", "B", a, conversations.get("b"));
  expect(toB).toEqual({ changed: true, previousAddress: "a", nextAddress: "b", messagesToSave: a, messagesToLoad: b, proposalIdsToExpire: [free, pending] });
  conversations.set(toB.previousAddress, toB.messagesToSave); proposals.expireAll(toB.proposalIdsToExpire, "Proposta expirada, peça de novo.");
  const toA = decideConversationSwitch("b", "a", b, conversations.get("a"));
  expect(toA.messagesToLoad).toEqual(a);
  expect(proposals.get(free).state.phase).toBe("stale");
  expect(proposals.get(pending).state.phase).toBe("pending");
  expect(decideConversationSwitch("A", "a", a, b).changed).toBe(false);
});
