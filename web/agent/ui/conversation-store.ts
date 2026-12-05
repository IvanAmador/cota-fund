import type { UIMessage } from "ai";

type Entry = { address: string; messages: UIMessage[] };
type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function isMessage(value: unknown): value is UIMessage {
  if (!value || typeof value !== "object") return false;
  const message = value as Record<string, unknown>;
  return typeof message.id === "string" && (message.role === "system" || message.role === "user" || message.role === "assistant") &&
    Array.isArray(message.parts) && message.parts.length > 0 && message.parts.every((part: unknown) => {
      if (!part || typeof part !== "object") return false;
      const item = part as Record<string, unknown>;
      if (item.type === "text") return typeof item.text === "string";
      return typeof item.type === "string" && item.type.startsWith("tool-") && typeof item.toolCallId === "string" &&
        ((item.state === "output-available" && "output" in item) ||
          (item.state === "output-error" && typeof item.errorText === "string"));
    });
}

export function createConversationStore(storage: StorageLike | null, opts?: { key?: string; maxBytes?: number }) {
  const key = opts?.key ?? "d9-agent-chats";
  const maxBytes = opts?.maxBytes ?? 200_000;
  let memory: Entry[] = [];

  function read(): Entry[] {
    if (!storage) return memory;
    try {
      const raw = storage.getItem(key);
      if (raw === null) return [];
      const data: unknown = JSON.parse(raw);
      if (!Array.isArray(data) || !data.every((entry: unknown) => {
        if (!entry || typeof entry !== "object") return false;
        const item = entry as Record<string, unknown>;
        return typeof item.address === "string" && Array.isArray(item.messages) && item.messages.every(isMessage);
      })) return [];
      return data as Entry[];
    } catch {
      return [];
    }
  }

  function write(entries: Entry[]): void {
    try {
      let serialized = JSON.stringify(entries);
      while (entries.length > 0 && new TextEncoder().encode(serialized).length > maxBytes) {
        entries.shift();
        serialized = JSON.stringify(entries);
      }
      if (storage) storage.setItem(key, serialized);
      else memory = JSON.parse(serialized) as Entry[];
    } catch {
      // O armazenamento pode estar indisponível ou cheio.
    }
  }

  return {
    get(address: string): UIMessage[] {
      try {
        return read().find((entry) => entry.address === address.toLowerCase())?.messages ?? [];
      } catch {
        return [];
      }
    },
    set(address: string, messages: UIMessage[]): void {
      try {
        const normalized = address.toLowerCase();
        const completed = messages.map((message) => ({
          ...message,
          parts: message.parts.filter((part) => part.type === "text" ||
            (part.type.startsWith("tool-") && "state" in part && (part.state === "output-available" || part.state === "output-error"))),
        })).filter((message) => message.parts.length > 0);
        write([...read().filter((entry) => entry.address !== normalized), { address: normalized, messages: completed }]);
      } catch {
        // Não interrompe a conversa caso o armazenamento falhe.
      }
    },
    clear(address: string): void {
      try {
        write(read().filter((entry) => entry.address !== address.toLowerCase()));
      } catch {
        // Não interrompe a conversa caso o armazenamento falhe.
      }
    },
  };
}
