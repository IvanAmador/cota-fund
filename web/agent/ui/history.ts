import type { UIMessage } from "ai";

export function trimHistory(messages: UIMessage[]): UIMessage[] {
  const result = messages.slice(-6).map(message => ({ ...message, parts: message.parts.filter(part => part.type === "text") })).filter((message, index, all) => message.parts.length > 0 || index === all.length - 1);
  const userChars = () => result.reduce((sum, message) => sum + (message.role === "user" ? message.parts.reduce((n, part) => n + (part.type === "text" ? part.text.length : 0), 0) : 0), 0);
  while (result.length > 1 && userChars() > 1200) result.shift();
  return result;
}
