"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Chat, useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useSession } from "@/lib/session";
import { getPersona, personaAddress } from "@/lib/personas";
import { Maximize2, Minimize2, HelpCircle, Trash2, X, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAgentContext } from "./AgentProvider";
import { Composer } from "./Composer";
import { MessageList } from "./MessageList";
import { canRetry, errorCode, errorMessage, proposalIdsOf } from "./messages";
import { trimHistory } from "./history";
import { createConversationStore } from "./conversation-store";
import { decideConversationSwitch } from "./conversation-switch";
import { proposalStore } from "./proposal-store";
import { shortcutAction } from "./shortcuts";

export function AgentWidget() {
  const pathname = usePathname();
  const { fundIndex, available, setAvailable, request, clearRequest } = useAgentContext();
  const { persona } = useSession();
  const address = personaAddress(persona).toLowerCase();
  const addressRef = useRef(address);
  addressRef.current = address;
  const context = useRef({ route: pathname, fundIndex, address: personaAddress(persona) });
  context.current = { route: pathname, fundIndex, address: personaAddress(persona) };
  const [transport] = useState(() => new DefaultChatTransport({ api: "/api/agent", prepareSendMessagesRequest: ({ messages }) => ({ body: { messages: trimHistory(messages), context: context.current } }) }));
  const [enabled, setEnabled] = useState(false);
  const [statusError, setStatusError] = useState(false);
  const [statusAttempt, setStatusAttempt] = useState(0);
  useEffect(() => { const controller = new AbortController(); setStatusError(false); void fetch("/api/agent/status", { cache: "no-store", signal: controller.signal }).then(response => { if (!response.ok) throw new Error(); return response.json(); }).then(data => setEnabled(data?.enabled === true)).catch(() => { if (!controller.signal.aborted) setStatusError(true); }); return () => controller.abort(); }, [statusAttempt]);
  const [open, setOpen] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [help, setHelp] = useState(false);
  useEffect(() => { try { setMaximized(sessionStorage.getItem("cotafund-agent-maximized") === "true"); } catch {} }, []);
  function toggleMaximized() { setMaximized(value => { const next = !value; try { sessionStorage.setItem("cotafund-agent-maximized", String(next)); } catch {} return next; }); }
  const [issue, setIssue] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [mobileTop, setMobileTop] = useState<number>();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const lastPath = useRef(pathname);
  const storeRef = useRef<ReturnType<typeof createConversationStore> | null>(null);
  const activeChatRef = useRef<Chat<UIMessage> | null>(null);
  function createChat(chatAddress: string, initialMessages: UIMessage[]) {
    const chat = new Chat<UIMessage>({ transport, messages: initialMessages, onFinish: ({ message, finishReason, isError, isDisconnect, isAbort }) => {
      if (activeChatRef.current !== chat || addressRef.current !== chatAddress) return;
      if (finishReason === "length") setIssue("A resposta foi interrompida por limite de tamanho.");
      else if (isError || isDisconnect) setIssue("A resposta foi interrompida durante a transmissão.");
      if (!isError && !isDisconnect && !isAbort) setAnnouncement(message.parts.filter(part => part.type === "text").map(part => part.text).join(" ").replace(/\[\[src:[^\]]+\]\]/g, ""));
    } });
    return chat;
  }
  const [session, setChatSession] = useState(() => ({ address, chat: createChat(address, []), restored: new Set<string>() }));
  const [ready, setReady] = useState(false);
  const { messages, setMessages, sendMessage, status, error, stop, regenerate, clearError } = useChat({ chat: session.chat });
  useEffect(() => {
    if (storeRef.current) return;
    let storage: Storage | null = null;
    try { storage = window.sessionStorage; } catch { /* Armazenamento indisponível. */ }
    const store = createConversationStore(storage);
    storeRef.current = store;
    const loaded = store.get(addressRef.current);
    const chat = createChat(addressRef.current, loaded);
    activeChatRef.current = chat;
    setChatSession({ address: addressRef.current, chat, restored: new Set(loaded.map(message => message.id)) });
    setReady(true);
  }, []);
  useEffect(() => {
    const store = storeRef.current;
    if (!ready || !store || session.address === address) return;
    activeChatRef.current = null;
    void session.chat.stop();
    const transition = decideConversationSwitch(session.address, address, session.chat.messages, store.get(address));
    store.set(transition.previousAddress, transition.messagesToSave);
    proposalStore.expireAll(transition.proposalIdsToExpire, "Proposta expirada, peça de novo.");
    const chat = createChat(transition.nextAddress, transition.messagesToLoad);
    activeChatRef.current = chat;
    setChatSession({ address: transition.nextAddress, chat, restored: new Set(transition.messagesToLoad.map(message => message.id)) });
    setIssue("");
    setAnnouncement("");
  }, [address, ready, session]);
  useEffect(() => {
    if (ready && session.address === address && activeChatRef.current === session.chat) storeRef.current?.set(address, messages);
  }, [address, messages, ready, session]);
  const busy = status === "submitted" || status === "streaming";
  const off = errorCode(error) === "AGENT_OFF";
  const previousBusy = useRef(busy);
  function close() { setOpen(false); buttonRef.current?.focus(); }
  useEffect(() => { if (lastPath.current !== pathname) { lastPath.current = pathname; if (open) close(); } }, [pathname, open]);
  useEffect(() => {
    if (!open) return;
    if (off) closeRef.current?.focus(); else inputRef.current?.focus();
    const measure = () => setMobileTop(window.innerWidth < 640 ? Math.max(document.querySelector(".app > header")?.getBoundingClientRect().bottom ?? 0, 0) : undefined);
    measure();
    window.addEventListener("resize", measure);
    return () => { window.removeEventListener("resize", measure); };
  }, [open, off]);
  useEffect(() => { if (open && previousBusy.current && !busy && !off) inputRef.current?.focus(); previousBusy.current = busy; }, [busy, open, off]);
  function send(text: string) { setIssue(""); setAnnouncement(""); clearError(); void sendMessage({ text }); }
  useEffect(() => { setAvailable(enabled && ready && session.address === address); return () => setAvailable(false); }, [enabled, ready, session.address, address, setAvailable]);
  useEffect(() => {
    if (!request || !available) return;
    setOpen(true);
    if (!busy && !off) send(request);
    clearRequest();
  }, [request, available, busy, off, clearRequest]);
  function retry() { setIssue(""); setAnnouncement(""); clearError(); void regenerate(); }
  function newConversation() {
    const before = session.chat.messages;
    activeChatRef.current = null;
    void stop();
    setMessages([]);
    storeRef.current?.clear(address);
    proposalStore.expireAll(proposalIdsOf(before), "Conversa limpa.");
    const chat = createChat(address, []);
    activeChatRef.current = chat;
    setChatSession({ address, chat, restored: new Set() });
    setIssue("");
    setAnnouncement("Conversa limpa.");
    inputRef.current?.focus();
  }
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const panel = panelRef.current;
      if (open && Array.from(document.querySelectorAll('[role="dialog"][data-state="open"]')).some(dialog => dialog !== panel)) return;
      const target = event.target as HTMLElement | null;
      const outsideInput = !!target && !panel?.contains(target) && (target.matches("input, textarea, select") || target.isContentEditable);
      const action = shortcutAction({ ...event, key: event.key, ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey, altKey: event.altKey, open, busy, maximized, outsideInput });
      if (action) { event.preventDefault(); if (action === "toggle") { if (open) close(); else setOpen(true); } else if (action === "stop") void stop(); else if (action === "restore" || action === "maximize") toggleMaximized(); else if (action === "close") close(); else if (action === "clear") newConversation(); return; }
      if (event.key === "Tab" && open && maximized && panel) {
        const focusable = Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled]), textarea:not([disabled]), a[href], summary, [tabindex]:not([tabindex="-1"])')).filter(el => el.getClientRects().length > 0);
        const first = focusable[0], last = focusable[focusable.length - 1];
        if (first && last && (event.shiftKey ? document.activeElement === first || !panel.contains(document.activeElement) : document.activeElement === last || !panel.contains(document.activeElement))) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
      }
    };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  });
  if (statusError) return <div role="alert" className="fixed bottom-4 right-4 z-40 max-w-[calc(100vw-2rem)] rounded border bg-[var(--surface-raised)] p-3 text-sm shadow-lg">Não foi possível consultar o assistente. <Button variant="outline" onClick={() => setStatusAttempt(n => n + 1)}>Tentar novamente</Button></div>;
  if (!enabled || !ready || session.address !== address) return null;
  const lastMessage = [...messages].reverse().find(message => message.role === "user")?.parts.filter(part => part.type === "text").map(part => part.text).join("\n") ?? "";
  return <><Button ref={buttonRef} aria-label={open ? "Fechar assistente" : "Abrir assistente"} aria-expanded={open} title="Assistente (Ctrl+K)" className="fixed bottom-4 right-4 z-40 h-12 w-12 sm:h-14 sm:w-14 rounded-full p-0 shadow-lg motion-safe:animate-in motion-safe:fade-in" onClick={() => open ? close() : setOpen(true)}><Sparkles aria-hidden="true" /></Button>{open && <>{maximized && <div aria-hidden="true" className="fixed inset-0 z-40 bg-[rgb(0_0_0_/_0.3)]" />}<section data-agent-panel ref={panelRef} role="dialog" aria-modal={maximized} aria-label="Assistente CotaFund" style={!maximized ? { top: mobileTop } : undefined} className={maximized ? "fixed left-1/2 top-1/2 z-50 flex h-[min(900px,calc(100vh-2rem))] w-[min(960px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border bg-[var(--surface-raised)] text-[var(--ink)] shadow-xl motion-safe:animate-in motion-safe:fade-in" : "fixed inset-x-0 bottom-0 z-50 flex flex-col border bg-[var(--surface-raised)] text-[var(--ink)] shadow-xl motion-safe:animate-in motion-safe:fade-in sm:inset-auto sm:bottom-20 sm:right-4 sm:h-[min(680px,calc(100vh-7rem))] sm:w-[420px] sm:rounded-xl"}><header className="flex items-center justify-between gap-1 border-b p-3"><div className="min-w-0"><strong>Assistente CotaFund</strong>{getPersona(persona)?.nome && <p className="truncate text-xs">Persona: {getPersona(persona)?.nome}</p>}</div><div className="flex items-center"><Button variant="ghost" className="min-h-11 min-w-11 p-2" onClick={toggleMaximized} aria-label={maximized ? "Restaurar tamanho" : "Maximizar assistente"} aria-pressed={maximized} title="Maximizar ou restaurar (Ctrl+Shift+M)">{maximized ? <Minimize2 /> : <Maximize2 />}</Button><div className="relative"><Button variant="ghost" className="min-h-11 min-w-11 p-2" onClick={() => setHelp(value => !value)} aria-label="Ajuda sobre atalhos" aria-expanded={help} title="Atalhos do assistente"><HelpCircle /></Button>{help && <div className="absolute right-0 top-full z-10 w-72 rounded-lg border bg-[var(--surface-raised)] p-4 text-sm shadow-lg"><strong>Atalhos</strong><p>Ctrl/Cmd+K: abrir ou fechar</p><p>Esc: parar, restaurar ou fechar</p><p>Enter: enviar · Shift+Enter: nova linha</p><p>Seta para cima: recuperar última mensagem</p><p>Ctrl/Cmd+Shift+L: limpar conversa</p><p>Ctrl/Cmd+Shift+M: maximizar ou restaurar</p></div>}</div><Button variant="ghost" className="min-h-11 min-w-11 p-2" disabled={messages.length === 0} onClick={newConversation} aria-label="Limpar conversa" title="Limpar conversa (Ctrl+Shift+L)"><Trash2 /></Button><Button ref={closeRef} variant="ghost" className="min-h-11 min-w-11 p-2" onClick={close} aria-label="Fechar assistente" title="Fechar assistente"><X /></Button></div></header><MessageList messages={messages} busy={busy} onSuggest={send} restoredMessageIds={session.restored} recipient={persona === "B" ? "Helena" : "Rafael"} /><div role="status" aria-live="polite" className="sr-only">{announcement}</div>{(error || issue) && <div role="alert" className="space-y-2 px-3 text-sm"><p>{error ? errorMessage(error) : issue}</p>{!off && <div className="flex gap-2">{(!error || canRetry(error)) && <Button variant="outline" className="min-h-11" onClick={retry}>Tentar de novo</Button>}{errorCode(error) === "TOO_LARGE" && <Button variant="outline" className="min-h-11" onClick={newConversation}>Nova conversa</Button>}<Button variant="ghost" className="min-h-11" onClick={() => { setIssue(""); clearError(); }}>Cancelar</Button></div>}</div>}<Composer inputRef={inputRef} disabled={off} busy={busy} onSend={send} onStop={() => { void stop(); }} lastMessage={lastMessage} /></section></>}</>;
}
