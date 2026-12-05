import type { UIMessage } from "ai";
import { proposalIdsOf } from "./messages";

export function decideConversationSwitch(previousAddress: string, nextAddress: string, currentMessages: UIMessage[], nextMessages: UIMessage[]) {
  const previous = previousAddress.toLowerCase();
  const next = nextAddress.toLowerCase();
  const changed = previous !== next;
  return { changed, previousAddress: previous, nextAddress: next, messagesToSave: currentMessages, messagesToLoad: changed ? nextMessages : currentMessages, proposalIdsToExpire: changed ? proposalIdsOf(currentMessages) : [] };
}
