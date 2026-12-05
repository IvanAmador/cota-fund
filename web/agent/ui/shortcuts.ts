type Shortcut = { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean; open: boolean; busy: boolean; maximized: boolean; outsideInput: boolean };
export function shortcutAction(e: Shortcut): "toggle" | "stop" | "restore" | "close" | "clear" | "maximize" | null {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") return "toggle";
  if (!e.open || e.outsideInput || e.altKey) return null;
  if (e.key === "Escape" && !mod && !e.shiftKey) return e.busy ? "stop" : e.maximized ? "restore" : "close";
  if (mod && e.shiftKey && e.key.toLowerCase() === "l") return "clear";
  if (mod && e.shiftKey && e.key.toLowerCase() === "m") return "maximize";
  return null;
}
