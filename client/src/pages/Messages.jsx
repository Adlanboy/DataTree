import { useLanguage } from "../Locale.jsx";
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { api, request, downloadFile } from "../api.js";
import ChatSearch from "../ChatSearch.jsx";
import { createChatSession } from "../chat-session.js";
import ChatFilePicker from "../ChatFilePicker.jsx";
import ChatAttachments from "../ChatAttachments.jsx";
import ChatOriginal from "../ChatOriginal.jsx";
import ChatOptions from "../ChatOptions.jsx";
import { refreshOnEvents } from "../live.js";
import { StickerImage } from "../ChatSticker.jsx";
import ChatCall from "../ChatCall.jsx";
import { TranscribeSentAudio, CaptureButton, ChatStudio, ChatPlayer, SingleView } from "../ChatMedia.jsx";
import { ChatMore, ChatRequests, ChatText, Activity, MessageMenu, useChatStatus } from "../ChatTools.jsx";
import { fmtSize, fmtDate, browserIsOnline, ProtectedImage, Avatar, PageTitle, Modal } from "./Shared.jsx";

function SealedUnavailable({onClose}) {
  const {t}=useLanguage();
  return <Modal title={t("Texto protegido • OpenPGP")} onClose={onClose}>
    <p role="alert">{t("Não foi possível abrir esta área. Verifique a conexão e salve os rascunhos antes de recarregar.")}</p>
  </Modal>;
}

// Keep key-management code off the login and ordinary chat path. If a new
// deployment removed the chunk, never fall back to composing in cleartext.
const ChatSealed=React.lazy(()=>import("../ChatSealed.jsx").catch(()=>({default:SealedUnavailable})));

function conversationPreview(contact,t) {
  switch (contact.lastKind) {
    case "sealed": return t("Mensagem protegida");
    case "removed": return t("Mensagem removida");
    case "attachment": return t("Enviou um anexo");
    default: return contact.lastText || t("Conversa iniciada");
  }
}

const mergeMessages = (rows) => [...new Map(rows.map((row) => [row.id, row])).values()];

function chatTimeline(rows, locale) {
  const chatDayFormat = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric" });
  const chatClockFormat = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" });
  let previousDay = "";
  return rows.map((message) => {
    const date = new Date(message.created_at ?? "");
    if (!Number.isFinite(date.valueOf())) return { message, day: null, clock: "" };
    const dateKey = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map((value, index) => String(value).padStart(index === 0 ? 4 : 2, "0")).join("-");
    const day = previousDay === dateKey ? null : { key: dateKey, label: chatDayFormat.format(date) };
    previousDay = dateKey;
    return { message, day, clock: chatClockFormat.format(date) };
  });
}

const nearChatEnd = (box) => !box || box.scrollHeight - box.clientHeight - box.scrollTop <= 72;

async function fetchMessagePage(contact, signal, mode, cursor) {
  const params = mode && cursor ? `?${mode}=${encodeURIComponent(cursor)}` : "";
  const response = await request(`/api/messages/${encodeURIComponent(contact)}${params}`, { signal });
  return {
    rows: await response.json(),
    latest: response.headers.get("X-Latest-Cursor"),
    next: response.headers.get("X-Next-Cursor"),
    revision: response.headers.get("X-Chat-Revision"),
    didRead: response.headers.get("X-Messages-Read") === "1",
  };
}

const compactChat = () => window.matchMedia?.("(max-width: 700px)")?.matches ?? false;

const conversationPageVisible = () => document.visibilityState !== "hidden";

function subscribeToChatViewport(notify) {
  const media = window.matchMedia?.("(max-width: 700px)");
  media?.addEventListener?.("change", notify);
  return () => media?.removeEventListener?.("change", notify);
}

function subscribeToPageVisibility(notify) {
  document.addEventListener("visibilitychange", notify);
  return () => document.removeEventListener("visibilitychange", notify);
}

const foldConversationQuery = (value = "") => value
  .normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");

function ChatMediaPreview({ file, onClose }) {
  return ["audio","video"].includes(file.previewKind)
    ? <ChatPlayer file={file} Modal={Modal} onClose={onClose} />
    : <ProtectedImage file={file} onClose={onClose} />;
}

function Messages({ user, initialContact, onContactHandled, onFlash, live, chatSession, online = true }) {
  const { t, locale } = useLanguage();
  const [convs, setConvs] = useState([]),
    [selected, setSelected] = useState(null),
    [msgs, setMsgs] = useState([]);
  const [archived, setArchived] = useState(false);
  const [invite,setInvite] = useState(null);
  const [sealed,setSealed] = useState(null);
  useLayoutEffect(() => {
    const opened = sealed?.message;
    if (!opened) return;
    const current = msgs.find(row => row.id === opened.id);
    if (!current?.sealed || current.removed || current.sealed.nonce !== opened.sealed.nonce ||
        current.sealed.ciphertext !== opened.sealed.ciphertext || current.expires_at !== opened.expires_at)
      setSealed(null);
  },[msgs,sealed]);
  const [studio,setStudio] = useState(null), [recording,setRecording] = useState(false);
  const [selectedMessage,setSelectedMessage] = useState(null), [viewOnce,setViewOnce] = useState(null);
  const [ttl,setTtl] = useState(0);
  const revision = useRef(null);
  const rendered = useRef([]);
  rendered.current = msgs;
  const updateMessage = (message) => setMsgs((rows) => rows.map((row) => row.id === message.id ? message : row));
  const selectedConversation = convs.find((row) => row.id === selected?.id);
  const [chatOptionBusy, setChatOptionBusy] = useState(false);
  const chatOptionRequest = useRef(null);
  const timeline = useMemo(() => chatTimeline(msgs, locale), [msgs, locale]);
  const [conversationQuery, setConversationQuery] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const conversationSearch = useRef(null);
  const query = foldConversationQuery(conversationQuery);
  const visibleConversations = useMemo(() => {
    const byHandle = query.startsWith("@");
    const handle = byHandle ? query.slice(1).trim() : query;
    return convs.filter((contact) => (!!contact.archived === archived) && (!unreadOnly || contact.unreadCount > 0) &&
      (!query || foldConversationQuery(contact.username).includes(handle)
        || (!byHandle && foldConversationQuery(contact.name).includes(query))));
  }, [convs, query, unreadOnly, archived]);
  function clearConversationQuery() {
    setConversationQuery("");
    conversationSearch.current?.focus();
  }
  const [olderCursor, setOlderCursor] = useState(null);
  const [olderBusy, setOlderBusy] = useState(false);
  const [olderError, setOlderError] = useState("");
  const chatScroll = useRef(null);
  const oldestRequest = useRef(null);
  const latestCursor = useRef(null);
  const historyLoaded = useRef(false);
  const [arrival, setArrival] = useState(null);
  const viewAnchor = useRef(null);
  const followLatest = useRef(false);
  const [awayFromLatest, setAwayFromLatest] = useState(false);
  const [newBelow, setNewBelow] = useState(false);
  function syncHistoryPosition() {
    const away = !nearChatEnd(chatScroll.current);
    setAwayFromLatest(away);
    if (!away) setNewBelow(false);
  }
  function jumpToLatest() {
    const history = chatScroll.current;
    if (!history) return;
    history.scrollTop = history.scrollHeight;
    history.focus({ preventScroll: true });
    syncHistoryPosition();
  }
  const localSession = useMemo(createChatSession, []);
  const session = chatSession || localSession;
  const { text: draft, reply, file: attachedFile } = useSyncExternalStore(
    session.subscribe, () => session.read(selected?.id),
  );
  const busy = useSyncExternalStore(session.subscribe, session.isSending);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [previewMessageId, setPreviewMessageId] = useState(null);
  const [quotedMessageId, setQuotedMessageId] = useState(null);
  const previewAttachment = previewMessageId && msgs.find((row) => row.id === previewMessageId)?.attachment;
  const [attachmentWorking, setAttachmentWorking] = useState(null);
  const [copyFallback, setCopyFallback] = useState(null);
  const copyRequest = useRef(0);
  const copyField = useRef(null);
  async function copyMessage(message) {
    const body = message.text;
    if (!body?.trim()) return;
    const contact = selectedId.current;
    const attempt = ++copyRequest.current;
    const active = () => alive.current && threadShowing.current &&
      selectedId.current === contact && copyRequest.current === attempt;
    try {
      await navigator.clipboard.writeText(body);
      if (active()) onFlash(t("Texto da mensagem copiado."));
    } catch {
      if (active()) setCopyFallback(body);
    }
  }
  function chooseFile(file) {
    session.update(selectedId.current, { file });
  }
  async function revokeAttachment(message) {
    if (attachmentWorking) return;
    setAttachmentWorking(message.id);
    try {
      await api(`/messages/attachments/${encodeURIComponent(message.id)}`, { method: "DELETE" });
      setMsgs((rows) => rows.map((row) => row.id === message.id
        ? { ...row, attachment: { unavailable: true } } : row));
      onFlash(t("Acesso ao anexo retirado desta conversa."));
    } catch (error) {
      onFlash(error.message);
    } finally {
      setAttachmentWorking(null);
    }
  }
  async function getAttachment(message) {
    try {
      await downloadFile(message.attachment, { cache: "no-store" });
    } catch (error) {
      if (error.status === 404) setMsgs((rows) => rows.map((row) => row.id === message.id
        ? { ...row, attachment: { unavailable: true } } : row));
      onFlash(error.message);
    }
  }
  const [searchOpen, setSearchOpen] = useState(false);
  const searchReplyFocus = useRef(false);
  useEffect(() => {
    if (!searchOpen && searchReplyFocus.current) {
      searchReplyFocus.current = false;
      composerInput.current?.focus({ preventScroll: true });
    }
  }, [searchOpen]);
  const composerInput = useRef(null);
  const setReplyTarget = (replyTarget) => session.update(selectedId.current, { reply: replyTarget });
  const replyToMessage = (message) => {
    const letters = Array.from((message.text || "Anexo").replace(/\s+/g, " ").trim());
    setReplyTarget({
      id: message.id,
      senderId: message.sender_id,
      excerpt: letters.slice(0, 160).join("") + (letters.length > 160 ? "…" : ""),
    });
    composerInput.current?.focus({ preventScroll: true });
  };
  const replyAuthor = (sender) => sender === user.id ? t("Você") : selected?.name;
  const [loading, setLoading] = useState(false);
  const [mobileThread, setMobileThread] = useState(false);
  const compact = useSyncExternalStore(subscribeToChatViewport, compactChat);
  const pageVisible = useSyncExternalStore(subscribeToPageVisibility, conversationPageVisible);
  const threadVisible = pageVisible && (!compact || mobileThread);
  useEffect(() => {
    if (!arrival) return;
    if (!threadVisible || selectedConversation?.muted) {
      setArrival(null);
      return;
    }
    const timer = setTimeout(() => setArrival(null), 4000);
    return () => clearTimeout(timer);
  }, [arrival, threadVisible, selectedConversation?.muted]);
  const threadShowing = useRef(threadVisible);
  useLayoutEffect(() => { threadShowing.current = threadVisible; }, [threadVisible]);
  const [access, setAccess] = useState({ canSend: true, blockedByMe: false });
  const typing = useChatStatus(selected?.id,threadVisible && online,recording,access);
  const [blockBusy, setBlockBusy] = useState(false);
  const permissionRequest = useRef(0);
  const messagesRequest = useRef(0),
    conversationsRequest = useRef(0),
    selectedId = useRef(null),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      messagesRequest.current++;
      conversationsRequest.current++;
      permissionRequest.current++;
      oldestRequest.current?.abort();
    };
  }, []);
  const selectContact = (contact) => {
    setMobileThread(true);
    if (selectedId.current === contact.id) return;
    selectedId.current = contact.id;
    oldestRequest.current?.abort();
    oldestRequest.current = null;
    revision.current = null;
    latestCursor.current = null;
    historyLoaded.current = false;
    setArrival(null);
    setStudio(null);
    setSelectedMessage(null);
    setSealed(null);
    setViewOnce(null);
    setTtl(0);
    viewAnchor.current = null;
    followLatest.current = false;
    setAwayFromLatest(false);
    setNewBelow(false);
    setOlderCursor(null);
    setOlderBusy(false);
    setOlderError("");
    permissionRequest.current++;
    setAccess({ canSend: true, blockedByMe: false });
    messagesRequest.current++;
    setSearchOpen(false);
    setPickerOpen(false);
    setGalleryOpen(false);
    setOptionsOpen(false);
    setPreviewMessageId(null);
    setQuotedMessageId(null);
    copyRequest.current++;
    setCopyFallback(null);
    searchReplyFocus.current = false;
    setMsgs([]);
    setLoading(true);
    setSelected({
      ...contact,
      avatarUrl: contact.avatarUrl || contact.avatar_url,
    });
  };
  const loadConversations = async (signal) => {
    const requestId = ++conversationsRequest.current;
    try {
      const rows = await api("/conversations", { signal });
      if (alive.current && !signal?.aborted && requestId === conversationsRequest.current)
        setConvs(rows);
    } catch (error) {
      if (alive.current && !signal?.aborted && requestId === conversationsRequest.current)
        onFlash(error.message);
    }
  };
  async function toggleConversationOption(option) {
    if (!selectedConversation || chatOptionRequest.current || !online) return;
    const controller = new AbortController();
    chatOptionRequest.current = controller;
    setChatOptionBusy(true);
    const { id, pinned, muted } = selectedConversation;
    const enabled = option === "pin" ? pinned : muted;
    try {
      await api(`/conversations/${encodeURIComponent(id)}/${option}`, {
        method: enabled ? "DELETE" : "PUT", signal: controller.signal,
      });
      if (!controller.signal.aborted) await loadConversations(controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) onFlash(error.message);
    } finally {
      chatOptionRequest.current = null;
      if (!controller.signal.aborted) setChatOptionBusy(false);
    }
  }
  useEffect(() => () => chatOptionRequest.current?.abort(), []);
  useEffect(() => refreshOnEvents({
    target: live, type: ["messages", "inbox"], interval: 10000, load: loadConversations,
  }), [live]);
  useEffect(() => {
    if (initialContact) {
      selectContact(initialContact);
      onContactHandled?.();
    }
  }, [initialContact?.id]);
  const loadMessages = async (contact, signal, forceBottom = false) => {
    const requestId = ++messagesRequest.current;
    const matches = () => alive.current && !signal?.aborted && selectedId.current === contact
      && requestId === messagesRequest.current;
    try {
      const initial = latestCursor.current;
      let cursor = initial;
      // Catch up in bounded pages after reconnecting without skipping a burst.
      for (let batch = 0; batch < 5; batch++) {
        const page = await fetchMessagePage(contact, signal, "after", cursor);
        if (!matches()) return;
        if (page.didRead) void loadConversations();
        if (page.revision && revision.current !== null && page.revision !== revision.current) {
          const ids = rendered.current.map((row) => row.id);
          const updates = new Map();
          for (let from = 0; from < ids.length; from += 100) {
            const fresh = await api("/messages/" + encodeURIComponent(contact) + "/refresh", {
              method:"POST",signal,body:JSON.stringify({ids:ids.slice(from,from+100)}),
            });
            if (!matches()) return;
            for (const row of fresh) updates.set(row.id,row);
          }
          setMsgs((rows) => rows.map((row) => updates.get(row.id) || row));
        }
        // Only announce incoming deltas. Replaying history or reading a private
        // message aloud without the reader navigating to it would be intrusive.
        if (historyLoaded.current && threadShowing.current) {
          const incoming = page.rows.find(row => row.sender_id !== user.id &&
            (cursor || !rendered.current.some(previous => previous.id === row.id)));
          if (incoming) setArrival(incoming.id);
        }
        historyLoaded.current = true;
        revision.current = page.revision;
        if (!cursor) setOlderCursor(page.next);
        const box = chatScroll.current;
        if (page.rows.length) {
          followLatest.current ||= forceBottom || !cursor || nearChatEnd(box);
          if (!followLatest.current) setNewBelow(true);
          setMsgs((rows) => mergeMessages([...rows, ...page.rows]));
        }
        if (page.latest) latestCursor.current = page.latest;
        if (!cursor || !page.next || !page.latest) break;
        cursor = page.latest;
      }
    } catch (error) {
      if (matches() && error.name !== "AbortError") onFlash(error.message);
    } finally {
      if (matches()) setLoading(false);
    }
  };
  useEffect(() => {
    if (!selected?.id || !threadVisible) return;
    const stop = refreshOnEvents({
      target: live, type: "messages", interval: 4000,
      load: (signal) => loadMessages(selected.id, signal),
    });
    return () => {
      stop();
      messagesRequest.current++;
    };
  }, [selected?.id, live, threadVisible]);

  async function loadOlder() {
    const contact = selectedId.current;
    if (!contact || !olderCursor || oldestRequest.current) return;
    const controller = new AbortController();
    oldestRequest.current = controller;
    setOlderBusy(true);
    setOlderError("");
    try {
      const page = await fetchMessagePage(contact, controller.signal, "before", olderCursor);
      if (!alive.current || controller.signal.aborted || selectedId.current !== contact) return;
      const box = chatScroll.current;
      const first = box?.querySelector(".bubble");
      if (first && page.rows.length) viewAnchor.current = { first, top: first.getBoundingClientRect().top };
      setMsgs((rows) => mergeMessages([...page.rows, ...rows]));
      setOlderCursor(page.next);
    } catch (error) {
      if (alive.current && !controller.signal.aborted) setOlderError(error.message);
    } finally {
      if (oldestRequest.current === controller) {
        oldestRequest.current = null;
        if (alive.current) setOlderBusy(false);
      }
    }
  }

  useLayoutEffect(() => {
    const box = chatScroll.current;
    const anchor = viewAnchor.current;
    if (box && anchor?.first.isConnected) box.scrollTop += anchor.first.getBoundingClientRect().top - anchor.top;
    else if (box && followLatest.current) box.scrollTop = box.scrollHeight;
    viewAnchor.current = null;
    followLatest.current = false;
    if (threadVisible) syncHistoryPosition();
  }, [msgs, threadVisible]);
  useEffect(() => {
    if (!selected?.id) return;
    const contact = selected.id;
    return refreshOnEvents({
      target: live, type: "messages", interval: 12000,
      load: async (signal) => {
        const generation = ++permissionRequest.current;
        try {
          const rules = await api(`/messages/permissions/${encodeURIComponent(contact)}`, { signal });
          if (!signal.aborted && alive.current && selectedId.current === contact &&
              generation === permissionRequest.current && typeof rules?.canSend === "boolean") {
            setAccess(rules);
          }
        } catch { /* The server still checks every send. */ }
      },
    });
  }, [selected?.id, live]);
  async function toggleChatBlock() {
    const contact = selectedId.current;
    if (!contact || blockBusy || session.isSending()) return;
    setBlockBusy(true);
    try {
      const rules = await api(`/messages/blocks/${encodeURIComponent(contact)}`, {
        method: access.blockedByMe ? "DELETE" : "PUT",
      });
      if (alive.current && selectedId.current === contact) {
        permissionRequest.current++;
        setAccess(rules);
        onFlash(rules.blockedByMe ? t("Mensagens desta conta bloqueadas. O histórico foi mantido.") : t("Conta desbloqueada no chat."));
      }
    } catch (e) {
      if (alive.current) onFlash(e.message);
    } finally {
      if (alive.current) setBlockBusy(false);
    }
  }
  const send = async () => {
    const recipientId = selectedId.current;
    const original = session.read(recipientId);
    const messageText = original.text.trim();
    const { reply: originalReply, file: originalFile } = original;
    if (!online || !browserIsOnline() || (!messageText && !originalFile) ||
      !recipientId || !access.canSend || blockBusy) return;
    const token = session.begin();
    if (!token) return;
    try {
      const payload = {
        to: recipientId,
        text: messageText,
        ...(originalReply ? { replyToId: originalReply.id } : {}),
      };
      if (originalFile?.deviceFile) {
        const form = new FormData();
        for (const [key, value] of Object.entries(payload)) form.set(key, value);
        if (originalFile.once) form.set("once","1");
        form.set("file", originalFile.deviceFile);
        await api("/messages/upload", { method: "POST", headers: { "X-Upload-Key": originalFile.key }, body: form });
      } else await api("/messages", {
        method: "POST",
        headers: { "X-Message-Key": session.keyFor(original) },
        body: JSON.stringify({ ...payload, ...(ttl ? {ttl} : {}), ...(originalFile ? { attachmentFileId: originalFile.id } : {}) }),
      });
      session.confirm(recipientId, original);
      if (recipientId === selectedId.current) setTtl(0);
      if (!alive.current) return;
      if (threadShowing.current && selectedId.current === recipientId) await loadMessages(recipientId, undefined, true);
      await loadConversations();
    } catch (error) {
      if (alive.current) {
        if (error.code === "MESSAGE_UNAVAILABLE" && selectedId.current === recipientId) {
          permissionRequest.current++;
          setAccess((current) => ({ ...current, canSend: false }));
        }
        onFlash(error instanceof TypeError
          ? t("Não deu para confirmar o envio. Tente de novo quando a conexão voltar.")
          : error.message);
      }
    } finally {
      session.finish(token);
    }
  };
  return (
    <>
      <PageTitle kicker="CONEXÕES" title="Mensagens" />
      <ChatCall Modal={Modal} live={live} invite={invite} onFlash={onFlash} onClose={() => setInvite(null)}/>
      <ChatRequests live={live} onFlash={onFlash} onSelect={selectContact}/>
      <div className="chat-shortcuts">
        <button className="secondary" type="button" onClick={() => selectContact(user)}>{t("Minhas notas")}</button>
        <a className="secondary" href="/?space=new">{t("Criar grupo")}</a>
        {(archived || convs.some((row) => row.archived)) && <button className="secondary" type="button"
          onClick={() => { setArchived(!archived); setMobileThread(false); }}>{t(archived ? "Voltar à entrada" : "Arquivadas")}</button>}
      </div>
      <div className="messages" data-mobile-pane={selected && mobileThread ? "thread" : "list"}>
        <section className="conversation-list" aria-label={t("Conversas")}>
          {convs.length > 0 && (
            <div className="conversation-filter">
              <input ref={conversationSearch} type="search" aria-label={t("Buscar conversas")}
                placeholder={t("Buscar por nome ou @")}
                value={conversationQuery} maxLength={100}
                onChange={(event) => setConversationQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && conversationQuery) {
                    event.preventDefault();
                    clearConversationQuery();
                  }
                }}
              />
              {conversationQuery && <button type="button" aria-label={t("Limpar busca de conversas")}
                onClick={clearConversationQuery}>×</button>}
            </div>
          )}
          {convs.length > 0 && (
            <label className="conversation-unread-filter">
              <input type="checkbox" checked={unreadOnly} onChange={(event) => setUnreadOnly(event.target.checked)} />
              {t("Só não lidas")}
            </label>
          )}
          {visibleConversations.map((c) => (
            <button
              key={c.id}
              className={selected?.id === c.id ? "selected" : ""}
              aria-pressed={selected?.id === c.id}
              onClick={() => selectContact(c)}
            >
              <Avatar
                user={{
                  name: c.name,
                  avatarUrl: c.avatar_url,
                }}
              />
              <div>
                <b>{c.name}{c.pinned && <small className="conversation-flag">{t("Fixada")}</small>}
                  {c.muted && <small className="conversation-flag">{t("Silenciada")}</small>}</b>
                <span>{session.hasDraft(c.id) ? t("Rascunho") : conversationPreview(c,t)}</span>
              </div>
              {c.unreadCount > 0 && <strong className="conversation-badge">
                <span aria-hidden="true">{c.unreadCount > 99 ? "99+" : c.unreadCount}</span>
                <span className="conversation-badge-description">
                  {c.unreadCount === 1 ? t("1 mensagem não lida") : `${c.unreadCount} ${t("mensagens não lidas")}`}
                </span>
              </strong>}
            </button>
          ))}
          {convs.length > 0 && visibleConversations.length === 0 && (
            <div className="empty" role="status">
              {unreadOnly ? t("Nenhuma conversa não lida encontrada.") : t("Nenhuma conversa encontrada.")}
            </div>
          )}
          {!convs.length && (
            <div className="empty">
              {online ? t("Suas conversas aparecerão aqui. Abra um perfil em Explorar e toque em “Enviar mensagem”.")
                : t("Reconecte-se para carregar suas conversas.")}
            </div>
          )}
        </section>
        <div className="chat-window">
          {selected ? (
            <>
              <div className="chat-head">
                <button className="chat-back" type="button" aria-label={t("Voltar para conversas")}
                  onClick={() => {
                    copyRequest.current++;
                    setCopyFallback(null);
                    setPreviewMessageId(null);
                    setQuotedMessageId(null);
                    setOptionsOpen(false);
                    setMobileThread(false);
                  }}><span aria-hidden="true">‹</span></button>
                <Avatar user={selected} />
                <div className="chat-contact-heading">
                  <b title={selected.name}>{selected.name}</b>
                  <Activity username={selected.username} status={access.activity} />
                </div>
                <button type="button" className="secondary chat-gallery-open" onClick={() => setGalleryOpen(true)}>{t("Anexos")}</button>
                <button type="button" className="secondary chat-search-open" aria-label={t("Buscar na conversa")}
                  onClick={() => setSearchOpen(true)}><span aria-hidden="true">⌕</span></button>
                {(selectedConversation || selected.id !== user.id) && <button className="secondary chat-options-open" type="button"
                  aria-label={t("Opções da conversa")} aria-haspopup="dialog" onClick={() => setOptionsOpen(true)}>⋯</button>}
              </div>
              {optionsOpen && <ChatOptions Modal={Modal} name={selected.name} conversation={selectedConversation}
                self={selected.id === user.id} blocked={access.blockedByMe} optionsBusy={chatOptionBusy}
                blockBusy={blockBusy || busy} online={online} onOption={toggleConversationOption}
                onBlock={toggleChatBlock} onClose={() => setOptionsOpen(false)}>
                {access.canSend && <button className="secondary" type="button" onClick={() => {
                  setOptionsOpen(false);setSealed({message:null});
                }}>{t("Escrever texto protegido")}</button>}
                <ChatMore conversation={selectedConversation} contact={selected}
                  onCall={selectedConversation && access.canSend && selected.id !== user.id ? (kind) => {
                    setOptionsOpen(false);
                    setInvite({peer:selected,kind});
                  } : null}
                  onClose={() => setOptionsOpen(false)}
                  onFlash={onFlash} onRefresh={loadConversations} ttl={ttl} setTtl={setTtl}
                  onOpen={(id) => { setOptionsOpen(false); setQuotedMessageId(id); }}
                  onLocation={!access.canSend || user.identity?.location?.age === "minor" ? null : (link) => {
                    if (selectedId.current === selected.id) session.update(selected.id,{text:[session.read(selected.id).text,link].filter(Boolean).join(" ")});
                  }}/>
              </ChatOptions>}
              {sealed && <React.Suspense fallback={
                <Modal title={t("Texto protegido • OpenPGP")} onClose={()=>setSealed(null)}>
                  <p role="status">{t("Carregando…")}</p>
                </Modal>
              }>
                <ChatSealed key={selected.id} Modal={Modal} user={user} peer={selected} message={sealed.message}
                onClose={() => setSealed(null)} onSent={() => {
                  setSealed(null);
                  void loadMessages(selected.id,undefined,true);
                  void loadConversations();
                }}/>
              </React.Suspense>}
              {studio && <ChatStudio ModeModal={Modal} mode={studio} text={draft} onClose={() => setStudio(null)}
                onRecord={setRecording} onSend={(file,text) => {
                  session.update(selected.id,{file,text});
                  setStudio(null);
                  send();
                }}/>}
              {viewOnce && <SingleView Modal={Modal} message={viewOnce} onClose={() => setViewOnce(null)}
                onConsumed={(row) => updateMessage({...row,once:{...row.once,consumed:true}})}/>}
              {selectedMessage && <MessageMenu Modal={Modal} message={selectedMessage} contacts={convs}
                canSend={access.canSend} own={selectedMessage.sender_id === user.id} onFlash={onFlash}
                onUpdate={updateMessage} onClose={() => setSelectedMessage(null)}/>}
              {galleryOpen && <ChatAttachments Modal={Modal} Preview={ChatMediaPreview} key={selected.id} contact={selected}
                onClose={() => setGalleryOpen(false)} formatDate={fmtDate} formatSize={fmtSize} />}
              {previewAttachment?.previewUrl && <ChatMediaPreview key={previewMessageId} file={previewAttachment}
                onClose={() => setPreviewMessageId(null)} />}
              {quotedMessageId && <ChatOriginal Modal={Modal} key={quotedMessageId} contact={selected.id}
                messageId={quotedMessageId} authorName={replyAuthor} formatDate={fmtDate}
                onClose={() => setQuotedMessageId(null)} />}
              {pickerOpen && <ChatFilePicker Modal={Modal} formatSize={fmtSize} onClose={() => setPickerOpen(false)}
                onPick={(file) => { chooseFile(file); setPickerOpen(false); }}
                onDeviceFile={(file) => {
                  const key = Array.from(crypto.getRandomValues(new Uint8Array(16)), (value) => value.toString(16).padStart(2, "0")).join("");
                  chooseFile({ name: file.name, size: file.size, deviceFile: file, key });
                  setPickerOpen(false);
                }} />}
              {searchOpen && <ChatSearch Modal={Modal} key={selected.id} contact={selected} user={user}
                onClose={() => setSearchOpen(false)} formatDate={fmtDate}
                onReply={access.canSend ? (row) => {
                  replyToMessage(row);
                  searchReplyFocus.current = true;
                  setSearchOpen(false);
                } : undefined} />}
              {copyFallback !== null && <Modal title={t("Copiar texto da mensagem")} onClose={() => setCopyFallback(null)}>
                <p>{t("O navegador não liberou a cópia automática. Selecione o texto e use a opção de copiar do aparelho.")}</p>
                <label>{t("Texto da mensagem")}
                  <textarea ref={copyField} readOnly value={copyFallback} onFocus={(event) => event.target.select()} />
                </label>
                <button className="secondary" type="button" onClick={() => {
                  copyField.current?.focus();
                  copyField.current?.select();
                }}>{t("Selecionar texto")}</button>
              </Modal>}
              <div className="chat-history">
                <div className="screen-reader-only" role="status" aria-atomic="true" data-chat-arrival="">
                  {threadVisible && !selectedConversation?.muted && arrival &&
                    <span key={arrival}>{t("Nova mensagem nesta conversa.")}</span>}
                </div>
                <div className="chat-messages" data-wallpaper={selectedConversation?.wallpaper} ref={chatScroll} onScroll={syncHistoryPosition}
                  role="region" aria-busy={loading || olderBusy} aria-label={t("Histórico da conversa")} tabIndex={0}>
                  {olderCursor && <div className="chat-history-controls">
                    <button type="button" className="secondary" disabled={olderBusy} aria-busy={olderBusy} onClick={loadOlder}>
                      {t("Carregar mensagens anteriores")}
                    </button>
                    {olderError && <p className="error" role="alert">{olderError}</p>}
                  </div>}
                  {loading && !msgs.length ? (
                    <div className="empty">{online ? t("Carregando mensagens…") : t("Reconecte-se para carregar o histórico.")}</div>
                  ) : msgs.length ? (
                    timeline.map(({ message: m, day, clock }) => (
                      <React.Fragment key={m.id}>
                        {day && <div className="chat-day" role="separator" aria-label={day.label}>
                          <time dateTime={day.key}>{day.label}</time>
                        </div>}
                        <div role="group" aria-label={replyAuthor(m.sender_id)} className={`bubble ${m.sender_id === user.id ? "mine" : ""}`}>
                          {m.replyTo && <button type="button" className="chat-quote chat-open-quote"
                            aria-label={`${t("Abrir mensagem original de")} ${replyAuthor(m.replyTo.senderId)}: ${m.replyTo.excerpt}`}
                            onClick={() => setQuotedMessageId(m.replyTo.id)}>
                            <b>{replyAuthor(m.replyTo.senderId)}</b>
                            <span>{m.replyTo.excerpt}</span>
                          </button>}
                          {m.removed && <small>{t("Mensagem removida")}</small>}
                          {m.text && <ChatText text={m.text}/>}
                          {m.sealed && <button className="chat-attachment-download" type="button"
                            onClick={() => setSealed({message:m})}>{t("Abrir texto protegido")}</button>}
                          {m.once && <div className="chat-attachment">
                            {m.once.consumed ? <small>{t("Mídia aberta")}</small> : m.once.expires<=Date.now() ? <small>{t("Mídia expirada")}</small>
                              : m.receiver_id === user.id ? <button type="button" className="chat-attachment-download"
                                onClick={() => setViewOnce(m)}>{t(({image:"① Abrir foto uma vez",audio:"① Abrir áudio uma vez",video:"① Abrir vídeo uma vez"})[m.once.kind])}</button>
                                : <small>{t("① Visualização única")}</small>}
                          </div>}
                          {m.reactions && <span>{m.reactions.join(" ")}</span>}
                          {m.attachment && <div className="chat-attachment">
                            {m.attachment.unavailable ? <span>{t("Anexo indisponível")}</span> : <>
                              {m.attachment.previewUrl && m.attachment.size < 500000 && /^figurinha-[a-f0-9]{8}\.png$/.test(m.attachment.name) &&
                                <StickerImage file={m.attachment}/>}
                              <button type="button" className="chat-attachment-download" onClick={() => getAttachment(m)}>
                                {t("Baixar")} {m.attachment.name} <span>({fmtSize(m.attachment.size)})</span>
                              </button>
                              {m.attachment.previewUrl && <button type="button" className="chat-attachment-download"
                                aria-label={`${m.attachment.previewKind === "audio" ? t("Ouvir") : t("Visualizar")} ${m.attachment.name}`}
                                onClick={() => setPreviewMessageId(m.id)}>
                                {m.attachment.previewKind === "audio" ? t("Ouvir áudio") : m.attachment.previewKind === "video" ? t("Assistir vídeo") : t("Visualizar foto")}
                              </button>}
                              {m.sender_id===user.id && !m.expires_at && !m.once && !m.sealed &&
                                m.attachment.previewKind==="audio" && m.attachment.size<=8*1024*1024 &&
                                <TranscribeSentAudio key={m.id} messageId={m.id}/>}
                              {m.sender_id === user.id && <button type="button" className="chat-reply-button"
                                disabled={attachmentWorking !== null} onClick={() => revokeAttachment(m)}>{t("Retirar acesso ao anexo")}</button>}
                            </>}
                          </div>}
                          <div className="chat-bubble-footer">
                            {clock && <small><time dateTime={m.created_at} aria-label={fmtDate(m.created_at,locale)}>{clock}</time></small>}
                            {!m.removed && <small>
                              {m.edited_at && (t("Editada ·") + " ")}{m.pinned && (t("Fixada ·") + " ")}{m.favorite && "★ "}
                              {m.expires_at && (t("Expira") + " ") + fmtDate(m.expires_at,locale)}
                              {m.sender_id===user.id && (m.read_at ? (" " + t("Lida")) : m.delivered_at ? (" " + t("Entregue")) : (" " + t("Enviada")))}
                            </small>}
                            {!m.removed && <div className="chat-message-actions">
                              <button type="button" className="chat-reply-button" aria-label={t("Opções da mensagem")}
                                onClick={() => setSelectedMessage(m)}>•••</button>
                              {m.text?.trim() && <button type="button" className="chat-reply-button"
                                aria-label={`${t("Copiar texto da mensagem de")} ${replyAuthor(m.sender_id)}`}
                                onClick={() => copyMessage(m)}>{t("Copiar")}</button>}
                              {access.canSend && <button type="button" className="chat-reply-button"
                                aria-label={`${t("Responder mensagem de")} ${replyAuthor(m.sender_id)}`}
                                onClick={() => replyToMessage(m)}>{t("↪ Responder")}</button>}
                            </div>}
                          </div>
                        </div>
                      </React.Fragment>
                    ))
                  ) : (
                    <div className="empty">
                      {t("Comece a conversa enviando uma mensagem.")}
                    </div>
                  )}
                </div>
                {awayFromLatest && msgs.length > 0 && <button type="button" className="secondary chat-jump-latest"
                  onClick={jumpToLatest}>{newBelow ? t("↓ Ver novas mensagens") : t("↓ Ir para as mais recentes")}</button>}
              </div>
              {access.request==="available" && <button type="button" className="secondary" disabled={!online}
                onClick={async () => {
                  const contact=selected.id;
                  try {
                    const result=await api("/messages/requests/"+encodeURIComponent(contact),{method:"PUT"});
                    if (contact===selectedId.current) setAccess(result);
                  } catch (error) { onFlash(error.message); }
                }}>{t("Solicitar conversa")}</button>}
              {access.request==="pending" && <p className="chat-privacy-notice">{t("Solicitação enviada")}</p>}
              {!access.request && !access.canSend && <p className="chat-privacy-notice" role="status">{access.blockedByMe
                ? t("Você bloqueou novas mensagens nesta conversa. O histórico foi mantido.")
                : t("Esta conversa não está aceitando novas mensagens.")}</p>}
              {reply && <div className="chat-reply-preview" role="group" aria-label={t("Resposta selecionada")}>
                <div className="chat-quote" role="status">
                  <b>{t("Respondendo a")} {replyAuthor(reply.senderId)}</b>
                  <span>{reply.excerpt}</span>
                </div>
                <button type="button" className="secondary" onClick={() => {
                  setReplyTarget(null);
                  composerInput.current?.focus({ preventScroll: true });
                }}>{t("Cancelar resposta")}</button>
              </div>}
              {attachedFile && <div className="chat-reply-preview" role="group" aria-label={t("Anexo selecionado")}>
                <div className="chat-quote">
                  <b>{attachedFile.once ? t("Visualização única") : t("Arquivo para enviar")}</b><span>{attachedFile.name}</span>
                </div>
                <button type="button" className="secondary" onClick={() => chooseFile(null)}>{t("Remover da mensagem")}</button>
              </div>}
              {ttl>0 && <div className="chat-reply-preview">{t("Texto temporário ·")} {ttl/60} min
                <button type="button" className="secondary" onClick={() => setTtl(0)}>{t("Cancelar temporizador")}</button></div>}
              <div className="chat-compose">
                {access.canSend && <button type="button" className="chat-attach-button" aria-label={t("Anexar arquivo")}
                  onClick={() => setPickerOpen(true)} disabled={blockBusy}><span aria-hidden="true">＋</span></button>}
                {access.canSend && !attachedFile && !ttl && <>
                  <CaptureButton camera disabled={busy || blockBusy || !online} onClick={() => setStudio("camera")}/>
                  <CaptureButton disabled={busy || blockBusy || !online} onClick={() => setStudio("voice")}/>
                </>}
                <input ref={composerInput} disabled={!access.canSend || blockBusy}
                  maxLength={5000}
                  value={draft}
                  onChange={(e) => { typing(); session.update(selectedId.current, { text: e.target.value }); }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) send();
                  }}
                  aria-label={t("Escreva uma mensagem")}
                  placeholder={t("Escreva uma mensagem…")}
                />
                <button disabled={!online || busy || (!draft.trim() && !attachedFile) || !access.canSend || blockBusy} onClick={send}>
                  {t(busy ? "Enviando…" : "Enviar")}
                </button>
              </div>
            </>
          ) : (
            <div className="empty">
              {t("Escolha uma conversa ou inicie uma pelo perfil de alguém.")}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

export { Messages };
