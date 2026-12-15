import { Heart, MessageCircle } from "lucide-react";
import { LanguagePicker, LocaleProvider, useLanguage } from "./Locale.jsx";
import { PullRefresh, PostActions, usePostActions } from "./Gestures.jsx";
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createRoot } from "react-dom/client";
import { createPortal } from "react-dom";
import "./style.css";
import logo from "./logo.jpeg";
import { api, request, token, downloadFile } from "./api.js";
import Moderation, { TitleBadge } from "./Moderation.jsx";
import Videos, { ProtectedVideo } from "./Videos.jsx";
import { croppedAvatar, isUploadedAvatar } from "./avatar-image.js";
import { CardEditor, PublicCard } from "./Cards.jsx";
import SavedPosts from "./SavedPosts.jsx";
import Search from "./Search.jsx";
import { ReportDialog } from "./Reports.jsx";
import ChatSettings from "./ChatSettings.jsx";
import ChatSearch from "./ChatSearch.jsx";
import { createChatSession } from "./chat-session.js";
import { createCommentSession } from "./comment-session.js";
import ChatFilePicker from "./ChatFilePicker.jsx";
import ChatAttachments from "./ChatAttachments.jsx";
import AccountExport from "./AccountExport.jsx";
import ConnectionCheck from "./ConnectionCheck.jsx";
import ProfileShare, { sharedProfileUsername } from "./ProfileShare.jsx";
import NetworkStats from "./ProfileNetwork.jsx";
import NotificationPreferences from "./NotificationPreferences.jsx";
import FeedMutes, { feedMutePath } from "./FeedMutes.jsx";
import FirstSteps, { showFirstSteps, hideFirstSteps } from "./FirstSteps.jsx";
import FileShare from "./FileShare.jsx";
import FileTextPreview from "./FileTextPreview.jsx";
import FileAudioPreview from "./FileAudioPreview.jsx";
import ChatOriginal from "./ChatOriginal.jsx";
import ChatOptions from "./ChatOptions.jsx";
import MoveFiles from "./MoveFiles.jsx";
import RenameFolder from "./RenameFolder.jsx";
import PostEdit from "./PostEdit.jsx";
import CommentThreads from "./CommentThreads.jsx";
import { sharedCommentId } from "./CommentShare.jsx";
import ImageAltField from "./ImageAltField.jsx";
import { ComposerOptions, FeedControls, Caption, useVisit } from "./FeedOptions.jsx";
import { Poll, Gallery, Byline, PostTools, CommentAttachment } from "./PostExtras.jsx";
import { DraftControls, useFeedComposer } from "./PostDraft.jsx";
import { Cover, Resume, ResumeFields, VisibilityFields, FollowRequests, Proof, prepareProfilePhoto } from "./ProfileIdentity.jsx";
import MapView, { browserArea } from "./Nearby.jsx";
import { UploadBatch, allFolders, unfiled, defaultLibraryFilters, filterFiles, fileAccessLabels, fileKindLabels, folderName } from "./LibraryTools.jsx";
import { startLiveEvents, refreshOnEvents } from "./live.js";
import InstallApp, { useInstallApp } from "./InstallApp.jsx";
import { Security, LoginHelp } from "./Security.jsx";
import { NativeSettings } from "./native.jsx";
import { useAppearance, AccountList, Preferences, Glyph, RecentSearches } from "./Preferences.jsx";
const Spaces = React.lazy(() => import("./Spaces.jsx"));
const Assistant = React.lazy(() => import("./Assistant.jsx"));
function Loading() {
  const { t } = useLanguage();
  return <div className="dt-skeleton" role="status" aria-label={t("Carregando")}><i/><i/><i/></div>;
}
const fmtSize = (b) =>
  b < 1024
    ? `${b} B`
    : b < 1024 ** 2
      ? `${(b / 1024).toFixed(1)} KB`
      : `${(b / 1024 ** 2).toFixed(1)} MB`;
const fmtDate = (d) =>
  new Date(d).toLocaleString(document.documentElement.lang || "pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
function Auth({ onLogin, initialError = "", profileLink = false }) {
  const { t } = useLanguage();
  const [mode, setMode] = useState("login"),
    [form, setForm] = useState({
      name: "",
      username: "",
      email: "",
      password: "",
      inviteCode: "",
    }),
    [error, setError] = useState(initialError),
    [busy, setBusy] = useState(false);
  const [otp,setOtp]=useState(""), [penalty,setPenalty]=useState(false), [challenge,setChallenge]=useState(false);
  const [inviteOnly, setInviteOnly] = useState(null);
  useEffect(() => {
    if (mode !== "register") return;
    const controller = new AbortController();
    api("/auth/options", { signal: controller.signal }).then((options) => {
      if (!controller.signal.aborted && typeof options?.inviteOnly === "boolean") setInviteOnly(options.inviteOnly);
    }).catch(() => { /* The server still enforces the invitation requirement on registration. */ });
    return () => controller.abort();
  }, [mode]);
  useEffect(() => setError(initialError), [initialError]);
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const d = await api(
        mode === "register" ? "/auth/register" : "/auth/login",
        {
          method: "POST",
          body: JSON.stringify(mode === "register" ? form : { email: form.email, password: form.password, ...(otp ? {otp} : {}) }),
        },
      );
      localStorage.setItem("datatree_token", d.token);
      onLogin(d.user);
    } catch (err) {
      setPenalty(["ACCOUNT_BANNED","ACCOUNT_SUSPENDED"].includes(err.code));
      if (err.code==="OTP_REQUIRED") setChallenge(true);
      if (err.code === "INVITE_REQUIRED") setInviteOnly(true);
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="auth">
      <div className="auth-card">
        <img className="auth-logo" src={logo} alt="DataTree" />
        <div className="eyebrow">DATA.TREE · SOCIAL FILE NETWORK</div>
        <h1>
          {mode === "register" ? t("Crie seu espaço.") : t("Bem-vindo de volta.")}
        </h1>
        <p>
          {profileLink ? t("Entre ou crie uma conta para abrir o perfil compartilhado.")
            : mode === "register" ? t("Pessoas, conteúdo e arquivos em um só lugar.")
              : t("Entre na sua rede e acesse seus arquivos.")}
        </p>
        <form onSubmit={submit}>
          {mode === "register" && (
            <>
              <input
                required
                placeholder={t("Nome")}
                value={form.name}
                onChange={(e) =>
                  setForm({
                    ...form,
                    name: e.target.value,
                  })
                }
              />
              <input
                required
                placeholder={t("@usuário")}
                value={form.username}
                onChange={(e) =>
                  setForm({
                    ...form,
                    username: e.target.value.replace(/^@/, ""),
                  })
                }
              />
            </>
          )}
          <input
            required
            type="email"
            placeholder="Email"
            value={form.email}
            onChange={(e) =>
              setForm({
                ...form,
                email: e.target.value,
              })
            }
          />
          <input
            required
            minLength="6"
            type="password"
            autoComplete={mode === "register" ? "new-password" : "current-password"}
            placeholder={t("Senha")}
            value={form.password}
            onChange={(e) =>
              setForm({
                ...form,
                password: e.target.value,
              })
            }
          />
          {mode === "register" && inviteOnly !== false && (
            <label className="auth-invite">
              {t("Código de convite")}
              <input aria-label={t("Código de convite")} value={form.inviteCode} required={inviteOnly === true} maxLength={70}
                autoComplete="off" autoCapitalize="none" spellCheck={false}
                placeholder={t("Cole o código recebido")}
                onChange={(e) => setForm((previous) => ({ ...previous, inviteCode: e.target.value }))} />
              {inviteOnly && <small>{t("Este piloto aceita cadastro só por convite.")}</small>}
            </label>
          )}
          {challenge && mode==="login" && <label>{t("Código do autenticador")}<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={e=>setOtp(e.target.value)}/></label>}
          {error && <div className="error" role="alert">{error}</div>}
          <button disabled={busy}>{busy ? t("Aguarde…") : t("Continuar")}</button>
        </form>
        {mode==="login" && <><LoginHelp form={form} otp={otp} setOtp={setOtp} onLogin={onLogin} penalty={penalty}/><AccountList/></>}
        <button
          className="link"
          onClick={() => {
            setMode(mode === "login" ? "register" : "login");
            setForm((previous) => ({ ...previous, inviteCode: "" }));
            setError("");
          }}
        >
          {mode === "login" ? t("Criar uma conta") : t("Já tenho uma conta")}
        </button>
        <LanguagePicker />
      </div>
    </main>
  );
}
const browserIsOnline = () => navigator.onLine !== false;
function subscribeToNetwork(notify) {
  window.addEventListener("online", notify);
  window.addEventListener("offline", notify);
  return () => {
    window.removeEventListener("online", notify);
    window.removeEventListener("offline", notify);
  };
}

const CommentDraftContext = React.createContext(null);

function App({ user, onUser, onLogout, theme, onThemeChange, installApp }) {
  const { t } = useLanguage();
  const appearanceState=useAppearance(user.id);
  const [contactForAI,setContactForAI]=useState(null);
  const linkParams = new URLSearchParams(window.location.search);
  const sharedPostId = linkParams.get("post");
  const commentFromLink = sharedCommentId(linkParams);
  const profileFromLink = sharedProfileUsername();
  const isProfileLink = linkParams.has("profile");
  const [tab, setTab] = useState(linkParams.has("space") ? "spaces" : sharedPostId ? "shared-post" : isProfileLink ? "shared-profile" : "feed"),
    [query, setQuery] = useState(""),
    [searchCategory, setSearchCategory] = useState("all"),
    [searchPost, setSearchPost] = useState(null),
    [notice, setNotice] = useState(""),
    [notifications, setNotifications] = useState([]);
  const [notificationDestination, setNotificationDestination] = useState(null);
  const [notificationFilter, setNotificationFilter] = useState({ type: "all", unread: false });
  const [notificationTotal, setNotificationTotal] = useState(null);
  const unreadNoticeCount = notificationTotal ?? notifications.filter((notice) => !notice.read).length;
  const [notificationCursor, setNotificationCursor] = useState(null);
  const [notificationArchiveBusy, setNotificationArchiveBusy] = useState(false);
  const notificationArchive = useRef(null);
  const expandedNotifications = useRef(false);
  const [unreadConversations, setUnreadConversations] = useState(0);
  const chatSession = useMemo(createChatSession, []);
  const commentSession = useMemo(createCommentSession, []);
  const online = useSyncExternalStore(subscribeToNetwork, browserIsOnline);
  const [scope, setScope] = useState("community");
  const [libraryFilters, setLibraryFilters] = useState(defaultLibraryFilters);
  const [refresh, setRefresh] = useState(0),
    [selectedProfile, setSelectedProfile] = useState(null),
    [messageTarget, setMessageTarget] = useState(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreButton = useRef(null);
  const morePanel = useRef(null);
  const noticeTimer = useRef(null);
  const [guideVisible, setGuideVisible] = useState(() => showFirstSteps(user));
  const [guideExpanded, setGuideExpanded] = useState(false);
  const page = useRef(null);
  const guideHeading = useRef(null);
  const composer = useRef(null);
  const [focusTarget, setFocusTarget] = useState(null);
  useEffect(() => {
    if (!focusTarget) return;
    const target = focusTarget === "guide" ? guideHeading.current
      : focusTarget === "compose" ? composer.current
      : page.current?.querySelector(focusTarget === "notification-preferences" ? "#notification-preferences-title" : "h1") || page.current;
    if (target) {
      if (target.tagName === "H1") target.tabIndex = -1;
      target.focus();
    }
    setFocusTarget(null);
  }, [focusTarget, tab, guideVisible, guideExpanded]);

  function openGuide() {
    setGuideVisible(true);
    setGuideExpanded(true);
    setFocusTarget("guide");
  }
  function dismissGuide() {
    hideFirstSteps(user.id);
    setGuideVisible(false);
    setGuideExpanded(false);
    setFocusTarget("heading");
  }
  function guideStep(destination) {
    if (destination === "compose") {
      setGuideExpanded(false);
      setFocusTarget("compose");
      return;
    }
    go(destination);
    setFocusTarget("heading");
  }
  useEffect(() => {
    if (!moreOpen) return;
    morePanel.current?.querySelector("button")?.focus();
    function dismiss(event) {
      if (event.key !== "Escape") return;
      setMoreOpen(false);
      moreButton.current?.focus();
    }
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [moreOpen]);
  const live = useMemo(() => new window.EventTarget(), [user.id]);
  useEffect(() => startLiveEvents(live), [live]);
  useEffect(() => refreshOnEvents({
    target: live, type: ["messages", "inbox"], interval: 12000,
    load: async (signal) => {
      try {
        const result = await api("/conversations/unread", { signal });
        if (!signal.aborted && Number.isSafeInteger(result?.count) && result.count >= 0) {
          setUnreadConversations(result.count);
        }
      } catch { /* Keep the last count until the connection returns. */ }
    },
  }), [live]);
  const notificationsRequest = useRef(0);
  const flash = useCallback((m) => {
    setNotice(m);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(""), 2600);
  }, []);
  useEffect(
    () => () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    },
    [],
  );
  const feedComposer = useFeedComposer(tab === "feed", flash);
  const notificationsPage = async (signal, cursor) => {
    const query = cursor ? `?before=${encodeURIComponent(cursor)}` : "";
    const response = await request(`/api/notifications${query}`, { signal });
    const unread = response.headers.get("X-Notifications-Unread");
    const total = unread !== null && /^\d+$/.test(unread) ? Number(unread) : null;
    return { rows: await response.json(), next: response.headers.get("X-Next-Cursor"),
      total: Number.isSafeInteger(total) ? total : null };
  };
  const loadNotifications = async (signal) => {
    const requestId = ++notificationsRequest.current;
    try {
      const { rows, next, total } = await notificationsPage(signal);
      if (!signal?.aborted && requestId === notificationsRequest.current) {
        setNotificationTotal(total);
        setNotifications((previous) => {
          if (!expandedNotifications.current) return rows;
          const incoming = new Set(rows.map((notice) => notice.id));
          return [...rows, ...previous.filter((notice) => !incoming.has(notice.id))];
        });
        if (!expandedNotifications.current) setNotificationCursor(next);
      }
    } catch (e) {
      if (e.name !== "AbortError" && requestId === notificationsRequest.current) throw e;
    }
  };
  async function loadOlderNotifications() {
    if (!notificationCursor || notificationArchive.current || !online) return;
    const controller = new AbortController();
    notificationArchive.current = controller;
    expandedNotifications.current = true;
    setNotificationArchiveBusy(true);
    try {
      const { rows, next } = await notificationsPage(controller.signal, notificationCursor);
      if (controller.signal.aborted) return;
      setNotifications((current) => {
        const known = new Set(current.map((notice) => notice.id));
        return [...current, ...rows.filter((notice) => !known.has(notice.id))];
      });
      setNotificationCursor(next);
    } catch (error) {
      if (!controller.signal.aborted) flash(error.message);
    } finally {
      if (notificationArchive.current === controller) {
        notificationArchive.current = null;
        if (!controller.signal.aborted) setNotificationArchiveBusy(false);
      }
    }
  }
  async function markAllNotifications() {
    await api("/notifications/read", { method: "POST" });
    notificationsRequest.current++;
    notificationArchive.current?.abort();
    notificationArchive.current = null;
    setNotificationArchiveBusy(false);
    setNotificationTotal(0);
    setNotifications((rows) => rows.map((notice) => ({ ...notice, read: true })));
    await loadNotifications();
  }
  useEffect(() => {
    const stop = refreshOnEvents({
      target: live, type: "notifications", interval: 12000,
      load: async (signal) => {
        try { await loadNotifications(signal); }
        catch (error) {
          if (!signal.aborted) console.error("Falha ao carregar notificações:", error.message);
        }
      },
    });
    return () => {
      stop();
      notificationArchive.current?.abort();
      notificationArchive.current = null;
      notificationsRequest.current++;
    };
  }, [live]);
  const logout = () => {
    if (token()) void api("/me/security/sessions/current",{method:"DELETE",keepalive:true}).catch(()=>{});
    window.sessionStorage.removeItem("datatree_recent_"+user.id);
    localStorage.removeItem("datatree_token");
    onLogout();
  };
  const go = (t) => {
    setMoreOpen(false);
    setTab(t);
    if (linkParams.has("post") || linkParams.has("profile") || (t!=="spaces" && linkParams.has("space"))) {
      const url = new URL(window.location.href);
      url.searchParams.delete("space");
      url.searchParams.delete("post");
      url.searchParams.delete("comment");
      url.searchParams.delete("profile");
      window.history.replaceState(null, "", url);
    }
  };
  async function markNotification(item) {
    if (item.read) return;
    try {
      await api(`/notifications/${encodeURIComponent(item.id)}/read`, { method: "PUT" });
      notificationsRequest.current++;
      setNotifications((rows) => rows.map((row) => row.id === item.id ? { ...row, read: true } : row));
      void loadNotifications().catch(() => { /* Live updates and periodic refresh retry. */ });
    } catch (error) {
      flash(error.message);
    }
  }
  function openNotification(item) {
    const target = item.target;
    if (!target) return;
    void markNotification(item);
    setNotificationDestination(target);
    if (target.kind === "space") go("spaces");
    else if (target.kind === "post") go("notification-post");
    else if (target.kind === "chat") {
      setMessageTarget(target.person);
      go("notification-chat");
    } else if (target.kind === "profile") {
      setSelectedProfile(target.person);
      go("notification-profile");
    }
    setFocusTarget("heading");
  }
  const openProfile = (person) => {
    setSelectedProfile(person);
    go("user-profile");
  };
  const startMessage = (person) => {
    setMessageTarget(person);
    go("messages");
  };
  const relationshipChanged = (following) =>
    onUser((current) => ({
      ...current,
      following: Math.max(0, (current.following || 0) + (following ? 1 : -1)),
    }));
  useEffect(()=>{
    const back=e=>{
      if (moreOpen || tab!=="feed") { e.preventDefault(); if(moreOpen) setMoreOpen(false); else go("feed"); }
    };
    const notifications=()=>{window.sessionStorage.removeItem("datatree-notice");go("notifications");};
    const assistant=e=>{setContactForAI(e.detail?.contactId);go("assistant");};
    const keys=e=>{
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      if ((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k") {e.preventDefault();document.querySelector(".search input")?.focus();}
      else if(e.altKey && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && ["m","f"].includes(e.key)) {
        e.preventDefault();go(e.key==="m"?"messages":"feed");setFocusTarget("heading");
      }
    };
    if (window.sessionStorage.getItem("datatree-notice")) notifications();
    const listeners={"datatree-back":back,"datatree-notifications":notifications,"root-ai":assistant,keydown:keys};
    for(const [name,handler] of Object.entries(listeners)) window.addEventListener(name,handler);
    return ()=>{for(const [name,handler] of Object.entries(listeners)) window.removeEventListener(name,handler);};
  },[tab,moreOpen]);
  const nav = [
    ["feed", "⌂", "Feed"],
    ["videos", "▷", "Vídeos"],
    ["explore", "⌕", "Explorar"],
    ["files", "□", "Arquivos"],
    ["messages", "✉", "Mensagens"],
    ["spaces","","Espaços"],
    ["assistant","","ROOT AI"],
    ["map", "⌖", "Mapa"],
    ["profile", "◯", "Meu perfil"],
    ["card", "↗", "Meu cartão"],
    ["saved", "◇", "Salvos"],
    ...(["dev", "staff"].includes(user.title) ? [["moderation", "⚑", "Moderação"]] : []),
  ];
  const mobilePrimary = new Set(["feed", "videos", appearanceState[0].shortcut || "explore", "messages"]);
  const extraNav = [...nav.filter(([id]) => !mobilePrimary.has(id)), ["settings", "⚙", "Configurações"]];
  function navigateFromControl(event, destination, backToMenu = false) {
    go(destination);
    if (event.detail === 0) setFocusTarget("heading");
    else if (backToMenu) moreButton.current?.focus();
  }
  return (
    <CommentDraftContext.Provider value={commentSession}>
    <div className="shell">
      <a className="skip-page" href="#datatree-content" onClick={(event) => {
        event.preventDefault();
        setFocusTarget("heading");
      }}>{t("Pular para o conteúdo")}</a>
      <aside className="sidebar">
        <div className="brand">
          <img src={logo} alt="DataTree" />
          <span>data.tree</span>
        </div>
        <nav aria-label={t("Navegação principal")}>
          {nav.map(([id, ic, label]) => (
            <button
              key={id}
              aria-label={t(label)}
              aria-describedby={id === "messages" && unreadConversations > 0 ? "nav-messages-description" : undefined}
              aria-current={tab === id ? "page" : undefined}
              className={`${tab === id ? "active" : ""}${mobilePrimary.has(id) ? "" : " desktop-nav-item"}`}
              onClick={(event) => navigateFromControl(event, id)}
            >
              <i aria-hidden="true"><Glyph name={id}/>
                {id === "messages" && unreadConversations > 0 &&
                  <span className="nav-unread-badge">{unreadConversations > 99 ? "99+" : unreadConversations}</span>}
              </i>
              {t(label)}
            </button>
          ))}
          <button ref={moreButton} className="mobile-more-toggle" aria-expanded={moreOpen}
            aria-controls="mobile-more-panel" onClick={() => setMoreOpen((open) => !open)}>
            <i aria-hidden="true"><Glyph name="more"/></i>{t("Mais")}
          </button>
        </nav>
        {unreadConversations > 0 && <span id="nav-messages-description" className="conversation-badge-description">
          {unreadConversations === 1 ? t("1 conversa não lida") : `${unreadConversations} ${t("conversas não lidas")}`}
        </span>}
        <div id="mobile-more-panel" className="mobile-more-panel" ref={morePanel} hidden={!moreOpen}
          role="group" aria-label={t("Mais opções")}>
          {extraNav.map(([id, icon, label]) => (
            <button key={id} aria-current={tab === id ? "page" : undefined}
              onClick={(event) => navigateFromControl(event, id, true)}>
              <i aria-hidden="true"><Glyph name={id}/></i>{t(label)}
            </button>
          ))}
        </div>
        <div className="side-bottom">
          <button aria-label={t("Configurações")} className={tab === "settings" ? "active" : ""}
            aria-current={tab === "settings" ? "page" : undefined} onClick={(event) => navigateFromControl(event, "settings")}>
            <i aria-hidden="true"><Glyph name="settings"/></i>{t("Configurações")}
          </button>
          <button onClick={logout}>
            <i><Glyph name="logout"/></i>{t("Sair")}
          </button>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <div className="mobile-brand">
            <img src={logo} alt="DataTree" />
            <b>data.tree</b>
          </div>
          <form className="search" role="search" onSubmit={(e) => { e.preventDefault(); go("search"); }}>
            <span aria-hidden="true"><Glyph name="search"/></span>
            <input
              type="search"
              value={query}
              maxLength={100}
              onChange={(e) => {
                setQuery(e.target.value);
                go("search");
              }}
              aria-label={t("Pesquisar no DataTree")}
              placeholder={t("Pesquisar no DataTree…")}
            />
          </form>
          <div className="top-actions">
            <button className="icon-btn" aria-label={t("Notificações")} onClick={(event) => navigateFromControl(event, "notifications")}
              aria-describedby={unreadNoticeCount ? "notification-count-description" : undefined}>
              <Glyph name="notifications"/><em aria-hidden="true">{unreadNoticeCount > 99 ? "99+" : unreadNoticeCount || ""}</em>
            </button>
            {unreadNoticeCount > 0 && <span id="notification-count-description" className="conversation-badge-description">
              {unreadNoticeCount === 1 ? t("1 notificação não lida") : `${unreadNoticeCount} ${t("notificações não lidas")}`}
            </span>}
            <button className="mini-user" aria-label={user.name.split(" ")[0]+" · "+t("Abrir meu perfil")} onClick={(event) => navigateFromControl(event, "profile")}>
              <Avatar user={user} decorative />
              <span>{user.name.split(" ")[0]}</span>
            </button>
          </div>
        </header>
        <div id="datatree-content" className="page" ref={page} tabIndex={-1}>
          <PullRefresh target={page} section={tab}
            enabled={online && !moreOpen && ["feed", "files", "notifications"].includes(tab)}
            onRefresh={() => {
              if (tab === "notifications") void loadNotifications().catch((error) => flash(error.message));
              else setRefresh((value) => value + 1);
            }} />
          <div className="offline-notice" role="status">
            {!online && <>{t("Sem conexão. Continue escrevendo e envie quando a internet voltar.")}</>}
          </div>
          {notice && <div className="notice" role="status">{notice}</div>}
          <React.Suspense fallback={<Loading/>}>
            {tab==="spaces" && <Spaces user={user} onOpenProfile={openProfile} onMessage={startMessage} onFlash={flash} live={live}
              initialSpace={notificationDestination?.kind==="space" ? notificationDestination.id : linkParams.get("space")}/>}
            {tab==="assistant" && <Assistant onOpenProfile={openProfile} contactId={contactForAI}/>}
          </React.Suspense>
          {tab === "shared-post" && sharedPostId && (
            <SharedPost
              postId={sharedPostId}
              user={user}
              openComments={Boolean(commentFromLink)}
              targetCommentId={commentFromLink}
              targetCommentLabel="Comentário do link"
              onFlash={flash}
              onOpenProfile={openProfile}
            />
          )}{" "}
          {tab === "shared-profile" && (
            <>
              <button className="secondary profile-link-back" onClick={() => { go("feed"); setFocusTarget("heading"); }}>{t("Ir para o Feed")}</button>
              {profileFromLink ? (
                <PublicProfile key={profileFromLink} linked person={{ username: profileFromLink, name: "Perfil compartilhado" }}
                  currentUser={user} onOpenProfile={openProfile} onMessage={startMessage}
                  onFollowChange={relationshipChanged} onFlash={flash} />
              ) : (
                <div className="empty" role="alert">Esse link de perfil não é válido.</div>
              )}
            </>
          )}
          {tab === "feed" && (
            <Feed
              user={user}
              onFlash={flash}
              refresh={refresh}
              scope={scope}
              onScope={setScope}
              onExplore={() => go("explore")}
              composerRef={composer}
              compose={feedComposer}
              online={online}
              guide={guideVisible && <FirstSteps expanded={guideExpanded} headingRef={guideHeading}
                onOpen={openGuide} onHide={dismissGuide} onStep={guideStep} />}
              bump={() => setRefresh((x) => x + 1)}
              onOpenProfile={openProfile}
            />
          )}{" "}
          {tab === "videos" && <Videos user={user} onFlash={flash} onOpenProfile={openProfile} PostComponent={Post} />}
          {tab === "moderation" && ["dev", "staff"].includes(user.title) && <Moderation user={user} onFlash={flash} />}
          {tab === "explore" && (
            <Explore
              onFollowChange={relationshipChanged}
              currentUserId={user.id}
              query=""
              onFlash={flash}
              onOpenProfile={openProfile}
            />
          )}{" "}
          {tab === "files" && <Files live={live} username={user.username} onFlash={flash} refresh={refresh} online={online}
            filters={libraryFilters} onFilters={setLibraryFilters} />}{" "}
          {tab === "notification-post" && notificationDestination?.kind === "post" && (
            <>
              <button className="secondary notification-back" onClick={() => { go("notifications"); setFocusTarget("heading"); }}>{t("Voltar às notificações")}</button>
              <SharedPost key={`${notificationDestination.id}:${notificationDestination.commentId || ""}`} postId={notificationDestination.id} user={user}
                onFlash={flash} onOpenProfile={openProfile} openComments={notificationDestination.comments}
                targetCommentId={notificationDestination.commentId} />
            </>
          )}
          {["notification-chat", "notification-profile"].includes(tab) &&
            <button className="secondary notification-back" onClick={() => { go("notifications"); setFocusTarget("heading"); }}>{t("Voltar às notificações")}</button>}
          {["messages", "notification-chat"].includes(tab) && (
            <Messages
              key={tab}
              user={user}
              chatSession={chatSession}
              online={online}
              initialContact={messageTarget}
              onContactHandled={() => setMessageTarget(null)}
              onFlash={flash}
              live={live}
            />
          )}{" "}
          {tab === "map" && <MapView user={user} onMessage={startMessage} onOpenProfile={openProfile} onOpenSettings={() => go("settings")} />}{" "}
          {tab === "profile" && (
            <Profile
              user={user}
              onUser={onUser}
              onFlash={flash}
              onOpenProfile={openProfile}
              onOpenCard={() => go("card")}
            />
          )}{" "}
          {tab === "card" && <CardEditor user={user} onBack={() => go("profile")} />}
          {tab==="search" && <RecentSearches user={user} query={query} choose={setQuery}/>}
          {tab === "search" && (
            <Search query={query} category={searchCategory} onCategory={setSearchCategory}
              onProfile={(person) => { setSelectedProfile(person); go("search-profile"); }}
              onPost={(post) => { setSearchPost(post.id); go("search-post"); }} />
          )}
          {tab === "search-post" && searchPost && (
            <>
              <button className="secondary search-back" onClick={() => go("search")}>{t("Voltar aos resultados")}</button>
              <SharedPost key={searchPost} postId={searchPost} user={user} onFlash={flash}
                onOpenProfile={(person) => { setSelectedProfile(person); go("search-profile"); }} />
            </>
          )}
          {tab === "saved" && <SavedPosts Modal={Modal} user={user} onFlash={flash} onOpenProfile={openProfile} PostComponent={Post} />}
          {tab === "search-profile" && <button className="secondary search-back" onClick={() => go("search")}>{t("Voltar aos resultados")}</button>}
          {["user-profile", "search-profile", "notification-profile"].includes(tab) && selectedProfile && (
            <PublicProfile
              onFollowChange={relationshipChanged}
              key={selectedProfile.username}
              person={selectedProfile}
              currentUser={user}
              onOpenProfile={openProfile}
              onMessage={startMessage}
              onFlash={flash}
            />
          )}{" "}
          {tab === "settings" && (
            <Settings appearanceState={appearanceState}
              theme={theme}
              onThemeChange={onThemeChange}
              installApp={installApp}
              online={online}
              onOpenProfile={() => go("profile")}
              onOpenGuide={() => { go("feed"); openGuide(); }}
              onLogout={logout}
              user={user}
              onUser={onUser}
              onFlash={flash}
            />
          )}{" "}
          {tab === "notifications" && (
            <Notifications
              onFlash={flash}
              items={notifications}
              unreadCount={unreadNoticeCount}
              filter={notificationFilter}
              onFilter={setNotificationFilter}
              onPreferences={() => { go("settings"); setFocusTarget("notification-preferences"); }}
              onMarkAll={markAllNotifications}
              older={Boolean(notificationCursor)}
              olderBusy={notificationArchiveBusy}
              onOlder={loadOlderNotifications}
              online={online}
              onOpenNotification={openNotification}
              onMarkNotification={markNotification}
            />
          )}
        </div>
      </main>
    </div>
    </CommentDraftContext.Provider>
  );
}
function ProtectedImage({ file, imageAlt, onClose }) {
  const [src, setSrc] = useState(""),
    [error, setError] = useState(""),
    [open, setOpen] = useState(false),
    [original, setOriginal] = useState(false),
    [saving, setSaving] = useState(false),
    [viewerError, setViewerError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const alt = imageAlt || file.name;
  const fileViewer = Boolean(onClose);
  const download = useRef(null);
  useEffect(() => () => download.current?.abort(), []);
  function closeViewer() {
    download.current?.abort();
    download.current = null;
    setSaving(false);
    setOpen(false);
  }
  async function saveImage() {
    if (download.current) return;
    const request = new AbortController();
    download.current = request;
    setSaving(true);
    setViewerError("");
    try {
      await downloadFile(file, { signal: request.signal, cache: "no-store" });
    } catch (reason) {
      if (!request.signal.aborted) setViewerError(reason.message);
    } finally {
      if (download.current === request) {
        download.current = null;
        setSaving(false);
      }
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    setSrc("");
    setError("");
    closeViewer();
    (async () => {
      try {
        const response = await request(file.previewUrl, {
          signal: controller.signal, cache: "no-store",
        });
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      } catch (e) {
        if (!controller.signal.aborted) setError(e.message);
      }
    })();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file.previewUrl, attempt]);
  const imageError = () => setError("Não foi possível exibir esta imagem.");
  const viewer = (open || fileViewer) && createPortal(
    <Modal title={fileViewer ? "Prévia da imagem" : "Imagem da publicação"} onClose={() => {
      closeViewer();
      onClose?.();
    }} className="post-image-viewer">
      {error ? <div className="image-preview-loading" role="alert">
        {error} {fileViewer && <button type="button" className="secondary" onClick={() => {
          setOriginal(false);
          setAttempt((value) => value + 1);
        }}>Tentar novamente</button>}
      </div> : src ? <>
        <div className="post-image-viewer-actions" role="group" aria-label="Tamanho da imagem">
          <button className="secondary" type="button" aria-pressed={!original} onClick={() => setOriginal(false)}>Ajustar à tela</button>
          <button className="secondary" type="button" aria-pressed={original} onClick={() => setOriginal(true)}>Tamanho original</button>
        </div>
        <div className="post-image-viewer-stage" data-original={original} tabIndex={0} aria-label="Área da imagem">
          <img src={src} alt={alt} onError={imageError} />
        </div>
      </> : <p role="status">Carregando imagem…</p>}
      <div className="post-image-viewer-footer">
        <small>{file.name}</small>
        {file.downloadUrl && <button className="secondary" type="button" aria-disabled={saving} onClick={saveImage}>
          {saving ? "Baixando…" : "Baixar imagem"}
        </button>}
      </div>
      {viewerError && <p className="error" role="alert">{viewerError}</p>}
    </Modal>, document.body);
  if (fileViewer) return viewer;
  return (
    <>
      {src && !error ? <div className="post-image-block">
        <img className="post-image-preview" src={src} alt={alt} onError={imageError} />
        <button type="button" className="secondary post-image-expand" onClick={() => {
          setOriginal(false);
          setViewerError("");
          setOpen(true);
        }}>Ampliar imagem</button>
      </div> : <div className="image-preview-loading">{error || "Carregando imagem…"}</div>}
      {viewer}
    </>
  );
}

function Avatar({ user, large = false, previewSource, decorative = false }) {
  const [failedUrl, setFailedUrl] = useState("");
  const url = previewSource || user?.avatarUrl?.trim();
  return (previewSource || /^https?:\/\//i.test(url || "") || isUploadedAvatar(url)) && url !== failedUrl ? (
    <img
      className={`avatar-img ${large ? "large" : ""}`}
      src={url}
      alt=""
      onError={() => setFailedUrl(url)}
    />
  ) : (
    <div aria-hidden={decorative || undefined} data-initials={decorative ? user.name.slice(0,2).toUpperCase() : undefined} className={`avatar ${large ? "large" : ""}`}>
      {!decorative && (user?.name || "?").slice(0, 2).toUpperCase()}
    </div>
  );
}
function PageTitle({ kicker, title, children }) {
  const { t } = useLanguage();
  return (
    <div className="page-title">
      <div>
        <div className="eyebrow">{t(kicker)}</div>
        <h1>{kicker === "PERFIL" ? title : t(title)}</h1>
      </div>
      {children}
    </div>
  );
}
async function fetchFeed(scope, signal, cursor) {
  const params = new URLSearchParams();
  if (scope !== "community") params.set("scope", scope);
  if (cursor) params.set("before", cursor);
  const response = await request(`/api/feed${params.size ? `?${params}` : ""}`, { signal });
  return { posts: await response.json(), next: response.headers.get("X-Next-Cursor"), head: response.headers.get("X-Feed-Head") };
}
function Feed({ user, onFlash, refresh, bump, onOpenProfile, scope, onScope, onExplore, composerRef, compose, guide, online }) {
  const { t } = useLanguage();
  const { text, fileId, imageAlt, publishing, draft, setText, chooseFile, setImageAlt, publish } = compose;
  const [posts, setPosts] = useState([]),
    [myFiles, setMyFiles] = useState([]),
    [loading, setLoading] = useState(true);
  const hasImage = myFiles.some((file) => file.id === fileId && file.type?.startsWith("image/"));
  const [loadedScope, setLoadedScope] = useState(null);
  const [next, setNext] = useState(null);
  const [head, setHead] = useState(null);
  const [changed, setChanged] = useState(false);
  const [moreBusy, setMoreBusy] = useState(false);
  const [error, setError] = useState("");
  const [moreError, setMoreError] = useState("");
  const active = useRef(null);
  const moreRequest = useRef(null);
  const hasCurrentPage = loadedScope === scope;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    active.current = controller;
    setLoading(true);
    setError("");
    setMoreBusy(false);
    setMoreError("");
    moreRequest.current = null;
    fetchFeed(scope, signal).then((page) => {
      if (signal.aborted) return;
      setPosts(page.posts);
      setNext(page.next);
      setHead(page.head);
      setChanged(false);
      setLoadedScope(scope);
    }).catch((e) => {
      if (!signal.aborted) setError(e.message);
    }).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [refresh, scope]);

  useEffect(() => {
    if (head === null || loadedScope !== scope || loading || error) return;
    const controller = new AbortController();
    let checking = false;
    async function check() {
      if (checking || !browserIsOnline() || document.visibilityState === "hidden" || controller.signal.aborted) return;
      checking = true;
      try {
        const suffix = scope === "community" ? "" : `?scope=${encodeURIComponent(scope)}`;
        const result = await api(`/feed/head${suffix}`, { signal: controller.signal });
        if (!controller.signal.aborted && typeof result.head === "string")
          setChanged(result.head !== head);
      } catch { /* A background check never interrupts drafting or reading. */ }
      finally { checking = false; }
    }
    const timer = setInterval(check, 30_000);
    window.addEventListener("focus", check);
    window.addEventListener("online", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener("focus", check);
      window.removeEventListener("online", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [head, loadedScope, loading, error, scope]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api("/files", { signal }).then((files) => {
      if (!signal.aborted) setMyFiles(files);
    }).catch((e) => {
      if (!signal.aborted) onFlash(e.message);
    });
    return () => controller.abort();
  }, [refresh]);

  async function more() {
    const signal = active.current?.signal;
    if (!hasCurrentPage || loading || !online || !next || !signal || signal.aborted || moreRequest.current) return;
    const current = Symbol();
    moreRequest.current = current;
    setMoreBusy(true);
    setMoreError("");
    try {
      const page = await fetchFeed(scope, signal, next);
      if (signal.aborted) return;
      setPosts((items) => [...items, ...page.posts.filter((p) => !items.some((row) => row.id === p.id))]);
      setNext(page.next);
    } catch (e) {
      if (!signal.aborted) setMoreError(e.message);
    } finally {
      if (moreRequest.current === current) {
        moreRequest.current = null;
        if (!signal.aborted) setMoreBusy(false);
      }
    }
  }

  return (
    <>
      <PageTitle kicker="REDE" title="Seu feed">
        <button
          className="primary"
          disabled={!online || publishing || draft.working || draft.stale || (!text.trim() && !fileId)}
          onClick={() => { if (browserIsOnline()) publish(bump); }}
        >
          {publishing ? t("Publicando…") : compose.options.schedule ? t("Agendar") : compose.options.story ? t("Publicar story") : t("Publicar")}
        </button>
      </PageTitle>
      {guide}
      <div className="feed-grid">
        <div>
          <div className="composer">
            <Avatar user={user} />
            <textarea
              ref={composerRef}
              maxLength={5000}
              disabled={publishing}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t("Compartilhe algo com sua rede…")}
            />
            <div className="composer-bottom">
              <label className="select-file">
                ＋ {t("Anexar arquivo")}
                <select
                  disabled={publishing}
                  value={fileId}
                  onChange={(e) => chooseFile(e.target.value)}
                >
                  <option value="">{t("Sem arquivo")}</option>
                  {myFiles.map((f) => (
                    <option value={f.id} key={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
              <span>{text.length}/5000</span>
            </div>
            {hasImage && <ImageAltField value={imageAlt} onChange={setImageAlt} disabled={publishing || draft.working} />}
            <ComposerOptions compose={compose} files={myFiles} hasImage={hasImage} />
            <DraftControls state={draft} canSave={!!(text.trim() || fileId)} publishing={publishing} online={online} />
          </div>
          <FeedControls scope={scope} onScope={onScope} bump={bump} online={online} onFlash={onFlash} />
          <div className="feed-refresh">
            <p role="status">{loading && hasCurrentPage ? t("Atualizando feed…")
              : changed && hasCurrentPage && !error ? t("Há mudanças no topo do Feed.") : ""}</p>
            <button type="button" className="secondary" disabled={!online || loading} onClick={bump}>
              {t("Atualizar Feed")}
            </button>
          </div>
          {error && <div className="error" role="alert">
            {hasCurrentPage ? "Não foi possível atualizar. O feed já carregado continua abaixo." : error}{" "}
            <button type="button" className="secondary" disabled={!online || loading} onClick={bump}>{t("Tentar novamente")}</button>
          </div>}
          {!hasCurrentPage ? !error && (
            <div className="empty" role="status">{t("Carregando feed…")}</div>
          ) : posts.length ? (
            <>
              {posts.map((p) => (
                <Post key={p.id} post={p} currentUserId={user.id} onScope={onScope} scope={scope} refreshFeed={bump}
                  onHide={() => setPosts((rows) => rows.filter((row) => row.id !== p.id))}
                  onDelete={() => setPosts((rows) => rows.filter((row) => row.id !== p.id))}
                  onUpdate={(patch) => setPosts((rows) => rows.map((row) => row.id === p.id ? { ...row, ...patch } : row))}
                  onFlash={onFlash} onOpenProfile={onOpenProfile} />
              ))}
              {moreError && <div className="error" role="alert">{moreError}</div>}
              {next && <button className="secondary feed-more" disabled={!online || loading || moreBusy} onClick={more}>
                {t(moreBusy ? "Carregando…" : moreError ? "Tentar carregar mais" : "Carregar mais")}
              </button>}
            </>
          ) : (
            <div className="empty feed-empty">
              <p>{scope === "following"
                ? t("As suas publicações e as das contas que você segue aparecem aqui.")
                : scope === "community" ? t("Seu feed está vazio. Publique algo ou explore pessoas.") : t("Nenhuma publicação nesta seleção.")}</p>
              {scope === "following" && <button className="secondary" onClick={onExplore}>{t("Encontrar pessoas")}</button>}
            </div>
          )}
        </div>
        <aside className="right-col">
          <div className="card mini-profile">
            <Avatar user={user} large />
            <b>{user.name}</b>
            <span>@{user.username}</span>
            <p>
              {user.bio || "Complete seu perfil para aparecer melhor na rede."}
            </p>
            <div className="stats">
              <strong>
                {user.followers || 0}
                <small>seguidores</small>
              </strong>
              <strong>
                {user.following || 0}
                <small>seguindo</small>
              </strong>
            </div>
          </div>
          <div className="card tip">
            <b>DataTree</b>
            <p>
              Publique conteúdo e arquivos. Cada arquivo tem sua própria regra
              de acesso.
            </p>
          </div>
        </aside>
      </div>
    </>
  );
}
function Post({ post, onFlash, onScope, scope, onHide, refreshFeed, onOpenProfile, currentUserId, onDelete, onUpdate, videoMode = false, savedView = false, openComments = false, targetCommentId, targetCommentLabel, onTogglePin, pinBusy = false }) {
  const { t } = useLanguage();
  const likeDescription = React.useId();
  const context = usePostActions(!videoMode);
  const article = useRef(null);
  const [revealed, setRevealed] = useState(false);
  const [patch, setPatch] = useState({});
  const [commentFile, setCommentFile] = useState("");
  const concealed = post.sensitive && !revealed;
  useVisit(post.id, article, !concealed && !["history","scheduled","archive","hidden"].includes(scope));
  useEffect(() => setPatch({}), [post.collaborator, post.hidden, post.highlight]);
  const state = { ...post, ...patch };
  const [liked, setLiked] = useState(post.liked),
    [likes, setLikes] = useState(post.likes),
    [comments, setComments] = useState([]);
  const localCommentSession = useMemo(createCommentSession, []);
  const commentSession = React.useContext(CommentDraftContext) || localCommentSession;
  const { text: comment, reply, sending, published } = useSyncExternalStore(
    commentSession.subscribe, () => commentSession.read(post.id),
  );
  const observedPublished = useRef(published);
  const setComment = (text) => commentSession.update(post.id, { text });
  const setReply = (reply) => commentSession.update(post.id, { reply });
  const [commentsReady, setCommentsReady] = useState(false);
  const commentInput = useRef(null);
  const [show, setShow] = useState(openComments),
    [liking, setLiking] = useState(false),
    [deleting, setDeleting] = useState(false),
    [count, setCount] = useState(post.comments);
  const [reposted, setReposted] = useState(!!post.reposted), [reposts, setReposts] = useState(post.reposts || 0),
    [reposting, setReposting] = useState(false), [removing, setRemoving] = useState(false),
    [removalReason, setRemovalReason] = useState("");
  const [bookmarked, setBookmarked] = useState(!!post.bookmarked);
  const [savingBookmark, setSavingBookmark] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [editingPost, setEditingPost] = useState(false);
  const [revision, setRevision] = useState(() => ({
    content: post.content, imageAlt: post.imageAlt, editedAt: post.editedAt, editVersion: post.editVersion,
  }));
  useEffect(() => setRevision({
    content: post.content, imageAlt: post.imageAlt, editedAt: post.editedAt, editVersion: post.editVersion,
  }), [post.content, post.imageAlt, post.editedAt, post.editVersion]);
  const isVideo = videoMode || post.file?.type?.startsWith("video/");
  const [reported, setReported] = useState(false);
  const commentsRequest = useRef(0);
  useEffect(() => setBookmarked(!!post.bookmarked), [post.bookmarked]);
  useEffect(
    () => () => {
      commentsRequest.current++;
    },
    [],
  );
  const refreshComments = async (signal) => {
    const current = ++commentsRequest.current;
    const rows = await api(`/posts/${post.id}/comments`, { signal });
    if (!signal?.aborted && current === commentsRequest.current) {
      setComments(rows);
      setCommentsReady(true);
      const total = rows.filter((row) => !row.deleted).length;
      setCount(total);
      onUpdate?.({ comments: total });
    }
  };
  useEffect(() => {
    const change = published - observedPublished.current;
    observedPublished.current = published;
    if (change <= 0) return;
    setCount((value) => value + change);
    if (!show) return;
    const controller = new AbortController();
    refreshComments(controller.signal).catch((error) => {
      if (!controller.signal.aborted) onFlash(error.message);
    });
    return () => controller.abort();
  }, [published, post.id]);
  useEffect(() => {
    if (!openComments) return;
    const controller = new AbortController();
    refreshComments(controller.signal).catch((error) => {
      if (!controller.signal.aborted) onFlash(error.message);
    });
    return () => controller.abort();
  }, [openComments, post.id]);
  useEffect(() => {
    setLiked(post.liked);
    setLikes(post.likes);
    setCount(post.comments);
    setReposted(!!post.reposted);
    setReposts(post.reposts || 0);
  }, [post.liked, post.likes, post.comments, post.reposted, post.reposts]);
  const like = async () => {
    if (liking) return;
    setLiking(true);
    try {
      const d = await api(`/posts/${post.id}/like`, {
        method: "POST",
      });
      setLiked(d.liked);
      setLikes(d.likes);
      onUpdate?.({ liked: d.liked, likes: d.likes });
    } catch (e) {
      onFlash(e.message);
    } finally {
      setLiking(false);
    }
  };
  const loadComments = async () => {
    setShow(!show);
    if (show) setCommentFile("");
    if (!show)
      try {
        await refreshComments();
      } catch (e) {
        onFlash(e.message);
      }
  };
  const sendComment = async () => {
    const attempt = commentSession.begin(post.id);
    if (!attempt) return;
    commentsRequest.current++;
    let success = false;
    try {
      await api(`/posts/${post.id}/comments`, {
        method: "POST",
        body: JSON.stringify({
          text: attempt.text,
          ...(commentFile ? { fileId: commentFile } : {}),
          ...(attempt.reply ? { parentId: attempt.reply.id } : {}),
        }),
      });
      success = true;
    } catch (e) {
      onFlash(e.message);
    } finally {
      if (success) setCommentFile("");
      commentSession.finish(post.id, attempt, success);
    }
  };
  const remove = async () => {
    if (deleting || !confirm("Excluir esta publicação?")) return;
    setDeleting(true);
    try {
      await api(`/posts/${post.id}`, {
        method: "DELETE",
      });
      onDelete?.();
      onFlash("Publicação excluída.");
    } catch (e) {
      onFlash(e.message);
    } finally {
      setDeleting(false);
    }
  };
  const share = async () => {
    try {
      const url = new URL(window.location.href);
      url.search = "";
      url.hash = "";
      url.searchParams.set("post", post.id);
      if (navigator.share) {
        await navigator.share({ title: `Publicação de ${post.author.name}`, url: url.toString() });
        return;
      }
      if (!navigator.clipboard?.writeText)
        throw new Error("O navegador não permite copiar o link neste endereço.");
      await navigator.clipboard.writeText(url.toString());
      onFlash("Link copiado.");
    } catch (e) {
      if (e.name !== "AbortError") onFlash(e.message);
    }
  };
  const repost = async () => {
    if (reposting) return;
    setReposting(true);
    try {
      const data = await api(`/posts/${post.id}/repost`, { method: "POST" });
      setReposted(data.reposted); setReposts(data.reposts);
      onUpdate?.({ reposted: data.reposted, reposts: data.reposts });
      onFlash(data.reposted ? "Publicação repostada no feed." : "Repostagem desfeita.");
    } catch (e) { onFlash(e.message); }
    finally { setReposting(false); }
  };
  const toggleBookmark = async () => {
    if (savingBookmark) return;
    setSavingBookmark(true);
    try {
      const data = await api(`/posts/${encodeURIComponent(post.id)}/bookmark`, {
        method: bookmarked ? "DELETE" : "PUT",
      });
      setBookmarked(data.bookmarked);
      onUpdate?.({ bookmarked: data.bookmarked });
      onFlash(data.bookmarked ? "Adicionado aos seus Salvos." : "Removido dos seus Salvos.");
    } catch (error) {
      onFlash(error.message);
    } finally {
      setSavingBookmark(false);
    }
  };
  const bookmarkLabel = bookmarked ? t("Remover dos salvos") : t("Salvar publicação");
  const bookmarkButton = (
    <button className="post-bookmark" type="button" aria-pressed={bookmarked} aria-label={bookmarkLabel}
      disabled={savingBookmark} onClick={toggleBookmark}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18">
        <path d="M6 4h12v16l-6-4-6 4z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" fill={bookmarked ? "currentColor" : "none"} />
      </svg>
      {!videoMode && <span>{savedView && bookmarked ? t("Remover dos salvos") : bookmarked ? t("Salvo") : t("Salvar")}</span>}
    </button>
  );
  const reportButton = currentUserId && currentUserId !== post.author.id && (
    <button type="button" className="post-report" onClick={() => setReporting(true)} disabled={reported}
      aria-label={t(reported ? "Denúncia recebida" : "Denunciar publicação")}>
      {videoMode ? <span aria-hidden="true">⚑</span> : t(reported ? "Denúncia recebida" : "Denunciar")}
    </button>
  );
  const moderate = async (event) => {
    event.preventDefault();
    if (deleting || !removalReason.trim()) return;
    setDeleting(true);
    try {
      await api(`/moderation/posts/${post.id}/remove`, { method: "POST", body: JSON.stringify({ reason: removalReason }) });
      onDelete?.(); onFlash("Publicação removida pela moderação.");
    } catch (e) { onFlash(e.message); }
    finally { setDeleting(false); }
  };
  return (
    <article ref={article} {...context.handlers} className={`post${videoMode ? " video-post" : ""}`}>
      {context.open && <PostActions Modal={Modal} onClose={context.close} actions={[
        onOpenProfile && ["Ver perfil", () => onOpenProfile(post.author)],
        [bookmarkLabel, toggleBookmark, savingBookmark],
        ["Compartilhar", share],
        currentUserId === post.author.id && [isVideo ? t("Editar legenda") : t("Editar publicação"), () => setEditingPost(true)],
        reportButton && ["Denunciar publicação", () => setReporting(true), reported],
      ]} />}
      {(post.pinned || onTogglePin) && <div className="post-pin-controls">
        {post.pinned && <span className="profile-pin-badge"><span aria-hidden="true">◆ </span>Fixada no perfil</span>}
        {onTogglePin && <button type="button" className="secondary" disabled={pinBusy} onClick={onTogglePin}>
          {post.pinned ? "Desafixar do perfil" : "Fixar no perfil"}
        </button>}
      </div>}
      <div className="post-head">
        <Avatar user={post.author} />
        <button
          className="post-author-link"
          onClick={() => onOpenProfile?.(post.author)}
        >
          <b>{post.author.name}</b>
          <span>
            @{post.author.username} · {fmtDate(post.createdAt)}
            {revision.editedAt && <span className="post-edited"> · Editada</span>}
          </span>
        </button>
        <TitleBadge title={post.author.title} />
        {videoMode && bookmarkButton}
        {videoMode && reportButton}
        {post.canRemove && <button className="more" onClick={() => setRemoving(!removing)}>Derrubar</button>}
        {(currentUserId === post.author.id || (state.collaborator?.accepted && currentUserId === state.collaborator.id)) && (
          <button className="more post-edit-button" onClick={() => setEditingPost(true)}
            aria-label={isVideo ? t("Editar legenda") : t("Editar publicação")}>{t("Editar")}</button>
        )}
        {currentUserId === post.author.id && (
          <button
            className="more"
            aria-label={t("Excluir publicação")}
            disabled={deleting}
            onClick={remove}
          >
            Excluir
          </button>
        )}
      </div>
      {editingPost && <PostEdit Modal={Modal} post={{ ...post, ...revision }} isVideo={isVideo}
        onClose={() => setEditingPost(false)} onSaved={(saved) => {
          setRevision(saved);
          onUpdate?.(saved);
          setEditingPost(false);
          onFlash("Publicação atualizada.");
        }} />}
      {reporting && <ReportDialog Modal={Modal} post={post} onClose={() => setReporting(false)} onSent={() => {
        setReported(true);
        setReporting(false);
        onFlash("Denúncia recebida pela moderação.");
      }} />}
      {removing && <form className="post-removal" onSubmit={moderate}><label>Motivo da remoção<input required maxLength={1000} value={removalReason} onChange={(e) => setRemovalReason(e.target.value)} /></label><button className="danger" disabled={deleting || !removalReason.trim()}>Confirmar remoção</button><button type="button" className="secondary" onClick={() => setRemoving(false)}>Cancelar</button></form>}
      {concealed ? <div className="feed-warning">
        <b>{t("Conteúdo sensível")}</b>
        <button type="button" className="secondary" onClick={() => setRevealed(true)}>{t("Ver conteúdo")}</button>
      </div> : <>
      <Byline post={state} />
      {revision.content && <Caption text={revision.content} onScope={onScope} onOpenProfile={onOpenProfile} />}
      <Poll post={post} onFlash={onFlash} />
      <Gallery post={post} imageAlt={revision.imageAlt} Image={ProtectedImage} />
      {post.fileUnavailable && (
        <p className="privacy-note">
          Você não tem acesso ao anexo desta publicação.
        </p>
      )}
      {post.file && (
        <>
          {post.file.type?.startsWith("video/") && post.file.previewUrl && <ProtectedVideo file={post.file} autoPlay={videoMode} />}
          {!videoMode && (
          <button
            className="attachment"
            onClick={() =>
              downloadFile(post.file).catch((e) => onFlash(e.message))
            }
          >
            <span>▣</span>
            <div>
              <b>{post.file.name}</b>
              <small>
                {fmtSize(post.file.size)} · {post.file.visibility}
              </small>
            </div>
            <strong>↓</strong>
          </button>
          )}
        </>
      )}
      </>}
      {!videoMode && <PostTools post={state} viewer={currentUserId} onFlash={onFlash} onHide={onHide} refresh={refreshFeed}
        onUpdate={(data) => { setPatch((current) => ({ ...current, ...data })); onUpdate?.(data); }} />}
      <div className="post-actions">
        <button
          aria-label={t(liked ? "Curtir (curtido)" : "Curtir")}
          aria-pressed={liked}
          aria-describedby={likeDescription}
          disabled={liking}
          className={liked ? "liked" : ""}
          onClick={like}
        >
          <Heart aria-hidden="true" size={16} fill={liked ? "currentColor" : "none"}/> ({likes ?? 0})
          <span id={likeDescription} hidden>{t("Curtidas")}: {likes ?? 0}</span>
        </button>
        <button disabled={concealed} aria-label={`${t("Comentários")} (${count})`} aria-expanded={show && !concealed} onClick={loadComments}>
          <MessageCircle aria-hidden="true" size={16}/> ({count})
        </button>
        <button onClick={share}>↗ {t("Compartilhar")}</button>
        {!videoMode && bookmarkButton}
        {!videoMode && reportButton}
        <button aria-pressed={reposted} disabled={reposting} className={reposted ? "liked" : ""} onClick={repost}>⇄ {reposted ? t("Repostado") : t("Repostar")} {reposts}</button>
      </div>
      {show && !concealed && (
        <div className="comments">
          {targetCommentId && commentsReady && !comments.some((row) => row.id === targetCommentId && !row.deleted) &&
            <p className="comment-target-note" role="status">
              {targetCommentLabel ? "O comentário deste link" : "O comentário desta notificação"} não está mais disponível.
            </p>}
          <CommentThreads canPin={currentUserId === post.author.id} onRefresh={refreshComments} Image={ProtectedImage} comments={comments} busy={sending} currentUserId={currentUserId} postId={post.id}
            Modal={Modal} onFlash={onFlash} targetCommentId={targetCommentId} targetCommentLabel={targetCommentLabel}
            onSaved={(patch) => {
              setComments((rows) => rows.map((row) => row.id === patch.id ? { ...row, ...patch } : row));
              refreshComments().catch(() => { /* The confirmed edit already appears in the thread. */ });
              onFlash("Comentário atualizado.");
            }} onRemoved={(id) => {
              setComments((rows) => rows.some((row) => row.parentId === id && !row.deleted)
                ? rows.map((row) => row.id === id ? { id, deleted: true } : row)
                : rows.filter((row) => row.id !== id && (!row.deleted || rows.some((replying) => replying.parentId === row.id && replying.id !== id && !replying.deleted))));
              setCount((value) => Math.max(0, value - 1));
              if (reply?.id === id) setReply(null);
              commentInput.current?.focus();
              refreshComments().catch(() => { /* The confirmed removal already appears in the thread. */ });
              onFlash("Comentário apagado.");
            }} onReply={(target) => {
            setReply(target);
            commentInput.current?.focus();
          }} />
          {reply && <div className="comment-reply-target" role="group" aria-label="Resposta a comentário">
            <span>Respondendo ao comentário de <b>{reply.user?.name || "Conta"}</b></span>
            <button type="button" className="secondary" disabled={sending} onClick={() => {
              setReply(null);
              commentInput.current?.focus();
            }}>Cancelar resposta</button>
          </div>}
          <CommentAttachment fileId={commentFile} onChange={setCommentFile} disabled={sending} />
          <div className="comment-compose">
            <input ref={commentInput}
              maxLength={2000}
              disabled={sending}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing)
                  sendComment();
              }}
              placeholder={reply ? "Escreva sua resposta…" : "Escreva um comentário…"}
            />
            <button disabled={sending || !comment.trim()} onClick={sendComment}>
              {sending ? "Enviando…" : "Enviar"}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
function Explore({
  query,
  onFlash,
  onOpenProfile,
  currentUserId,
  onFollowChange,
}) {
  const [users, setUsers] = useState([]),
    [loading, setLoading] = useState(false);
  useEffect(() => {
    let active = true;
    setLoading(true);
    api(`/users?q=${encodeURIComponent(query)}`)
      .then((data) => {
        if (active) setUsers(data);
      })
      .catch((e) => {
        if (active) onFlash(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [query]);
  return (
    <>
      <PageTitle kicker="DESCOBRIR" title="Explore" />
      <div className="tabs">
        <button className="active">Pessoas</button>
      </div>
      {loading ? (
        <div className="empty">Buscando…</div>
      ) : (
        <div className="people-grid">
          {users.map((u) => (
            <PersonCard
              onFollowChange={onFollowChange}
              key={u.id}
              currentUserId={currentUserId}
              user={u}
              onFlash={onFlash}
              onOpenProfile={onOpenProfile}
            />
          ))}
          {!users.length && (
            <div className="empty">Nenhuma pessoa encontrada.</div>
          )}
        </div>
      )}
    </>
  );
}
function PersonCard({
  user,
  onFlash,
  onOpenProfile,
  currentUserId,
  onFollowChange,
}) {
  const { t } = useLanguage();
  const [following, setFollowing] = useState(user.isFollowing);
  useEffect(() => setFollowing(user.isFollowing), [user.isFollowing]);
  const [busy, setBusy] = useState(false);
  const follow = async (e) => {
    e.stopPropagation();
    setBusy(true);
    try {
      const d = await api(`/users/${user.id}/follow`, {
        method: "POST",
      });
      setFollowing(d.following);
      onFollowChange?.(d.following);
    } catch (e) {
      onFlash(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      className="card person person-clickable"
      onClick={() => onOpenProfile(user)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (
          e.target === e.currentTarget &&
          (e.key === "Enter" || e.key === " ")
        ) {
          e.preventDefault();
          onOpenProfile(user);
        }
      }}
    >
      <Avatar user={user} large />
      <b>{user.name}</b>
      <TitleBadge title={user.title} />
      <span>@{user.username}</span>
      <small>
        {user.role}
        {user.city ? ` · ${user.city}` : ""}
      </small>
      <p>{user.bio || "Sem bio."}</p>
      {user.id !== currentUserId && (
        <button
          className={following ? "secondary" : "primary"}
          disabled={busy}
          onClick={follow}
        >
          {busy ? t("Aguarde…") : t(following ? "Seguindo" : "Seguir")}
        </button>
      )}
      <small>{t("Toque para abrir o perfil")}</small>
    </div>
  );
}
const fileSelectionLimit = 50;

import { FileIcon } from "./LibraryTools.jsx";
const LibraryPanel = React.lazy(() => import("./LibraryPanel.jsx"));

function Files({ live, username, onFlash, refresh, online = true, filters, onFilters }) {
  const [files, setFiles] = useState([]),
    [organizing, setOrganizing] = useState(null),
    [emptyFolders, setEmptyFolders] = useState([]),
    [open, setOpen] = useState(false),
    [editing, setEditing] = useState(null),
    [sharing, setSharing] = useState(null),
    [previewing, setPreviewing] = useState(null),
    [selecting, setSelecting] = useState(false),
    [selectedFiles, setSelectedFiles] = useState([]),
    [moving, setMoving] = useState(null),
    [renamingFolder, setRenamingFolder] = useState(null),
    [localFilters, setLocalFilters] = useState(defaultLibraryFilters),
    [fetching, setFetching] = useState(true),
    [loadError, setLoadError] = useState("");
  const { query: fileSearch, folder, access: accessFilter, order: fileOrder, kind: kindFilter = "all" } = filters ?? localFilters;
  const setFilters = onFilters ?? setLocalFilters;
  const changeFilter = (key, value) => setFilters((previous) => ({ ...previous, [key]: value }));
  const folders = [...new Set([...emptyFolders, ...files.map(folderName).filter(Boolean)])].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const effectiveFolder = folder === unfiled || folders.includes(folder.slice("folder:".length)) ? folder : allFolders;
  const visible = filterFiles(files, fileSearch, effectiveFolder, accessFilter, fileOrder, kindFilter);
  const activeFolderName = effectiveFolder !== allFolders && effectiveFolder !== unfiled
    ? effectiveFolder.slice("folder:".length) : "";
  const selectedIds = new Set(selectedFiles);
  const visibleIds = new Set(visible.map((file) => file.id));
  const selection = files.filter((file) => selectedIds.has(file.id));
  const hiddenSelected = selection.filter((file) => !visibleIds.has(file.id)).length;
  const visiblePending = visible.filter((file) => !selectedIds.has(file.id));
  const overSelectionLimit = selection.length + visiblePending.length > fileSelectionLimit;
  function selectVisibleFiles() {
    setSelectedFiles((ids) => {
      const current = new Set(ids);
      const combined = new Set([...files.filter((file) => current.has(file.id)).map((file) => file.id), ...visibleIds]);
      return combined.size <= fileSelectionLimit ? [...combined] : ids;
    });
  }
  const requestId = useRef(0),
    alive = useRef(true);
  const load = async (signal) => {
    const current = ++requestId.current;
    try {
      const rows = await api("/files", { signal });
      if (alive.current && !signal?.aborted && current === requestId.current) {
        setFiles(rows);
        setLoadError("");
      }
    } catch (e) {
      if (alive.current && !signal?.aborted && current === requestId.current) setLoadError(e.message);
    } finally {
      if (alive.current && !signal?.aborted && current === requestId.current) setFetching(false);
    }
  };
  useEffect(() => {
    alive.current = true;
    const controller = new AbortController();
    load(controller.signal);
    let timer;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (navigator.onLine !== false && document.visibilityState !== "hidden") load(controller.signal);
      }, 350);
    };
    live?.addEventListener("files", schedule);
    live?.addEventListener("resync", schedule);
    window.addEventListener("online",schedule);
    return () => {
      alive.current = false;
      requestId.current++;
      controller.abort();
      clearTimeout(timer);
      live?.removeEventListener("files",schedule);
      live?.removeEventListener("resync",schedule);
      window.removeEventListener("online",schedule);
    };
  }, [refresh,live]);
  const remove = async (file) => {
    if (!confirm(`Mover ${file.name} para a lixeira? Os vínculos com publicações e mensagens serão removidos.`)) return;
    try {
      await api(`/files/${file.id}`, { method: "DELETE" });
      await load();
      onFlash("Arquivo na lixeira.");
    } catch (e) {
      onFlash(e.message);
    }
  };
  return (
    <>
      <PageTitle kicker="SEU ESPAÇO" title="Arquivos">
        <div className="file-selection-actions">
          {(files.length > 0 || selecting) && <button type="button" className="secondary" onClick={() => {
            setSelecting((active) => !active);
            setSelectedFiles([]);
          }}>{selecting ? "Cancelar seleção" : "Selecionar arquivos"}</button>}
          {!selecting && <button className="secondary" onClick={() => setOrganizing({})}>Organizar</button>}
          {!selecting && <button className="primary" onClick={() => setOpen(true)}>＋ Enviar arquivos</button>}
        </div>
      </PageTitle>
      {selecting && <div className="file-selection-toolbar">
        <div role="status">
          {selection.length} de até {fileSelectionLimit} arquivos selecionados
          {hiddenSelected > 0 && <span className="file-selection-hidden">
            {hiddenSelected === 1 ? "1 arquivo selecionado fora do filtro." : `${hiddenSelected} arquivos selecionados fora do filtro.`}
          </span>}
        </div>
        <div className="file-selection-actions">
          <button type="button" className="secondary" disabled={!visiblePending.length || overSelectionLimit}
            onClick={selectVisibleFiles}>Selecionar visíveis</button>
          {hiddenSelected > 0 && <button type="button" className="secondary"
            onClick={() => setSelectedFiles((ids) => ids.filter((id) => visibleIds.has(id)))}>Desmarcar fora do filtro</button>}
          <button type="button" className="primary" disabled={!selection.length || !online}
            onClick={() => setMoving(selection)}>Mover selecionados</button>
        </div>
        {overSelectionLimit && <small>Refine os filtros ou desmarque arquivos para selecionar até {fileSelectionLimit}.</small>}
      </div>}
      <div className="file-library-filters">
        <label>Buscar nos meus arquivos
          <input type="search" placeholder="Nome, pasta ou tag…" value={fileSearch}
            onChange={(e) => changeFilter("query", e.target.value)} />
        </label>
        <label>Pasta
          <select value={effectiveFolder} onChange={(e) => changeFilter("folder", e.target.value)}>
            <option value={allFolders}>Todas as pastas</option>
            <option value={unfiled}>Sem pasta</option>
            {folders.map((name) => <option value={`folder:${name}`} key={name}>{name}</option>)}
          </select>
        </label>
        <label>Acesso
          <select value={accessFilter} onChange={(event) => changeFilter("access", event.target.value)}>
            <option value="all">Qualquer acesso</option>
            {Object.entries(fileAccessLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>Tipo de arquivo
          <select value={kindFilter} onChange={(event) => changeFilter("kind", event.target.value)}>
            <option value="all">Todos os tipos</option>
            {Object.entries(fileKindLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>Ordenar por
          <select value={fileOrder} onChange={(event) => changeFilter("order", event.target.value)}>
            <option value="recent">Mais recentes</option>
            <option value="name">Nome (A–Z)</option>
            <option value="size">Maior tamanho</option>
          </select>
        </label>
        {activeFolderName && !selecting && <button type="button" className="secondary" disabled={!online}
          onClick={() => setRenamingFolder({
            name: activeFolderName, count: files.filter((file) => folderName(file) === activeFolderName).length,
          })}>Renomear pasta</button>}
        {(fileSearch || effectiveFolder !== allFolders || accessFilter !== "all" || fileOrder !== "recent" || kindFilter !== "all") &&
          <button className="secondary" onClick={() => setFilters(defaultLibraryFilters)}>Limpar filtros</button>}
      </div>
      <div className="file-toolbar">
        <span role="status">{fetching ? "Carregando seus arquivos…" : `${visible.length} de ${files.length} arquivo(s)`}</span>
        <small>Até 50 MB por arquivo · público, seguidores ou privado</small>
      </div>
      {loadError && <div className="error" role="alert">{loadError} <button className="secondary"
        onClick={() => { setFetching(true); setLoadError(""); load(); }}>Tentar novamente</button></div>}
      <div className="file-grid">
        {visible.map((file) => (
          <div className="file-card card" key={file.id} data-selected={selecting && selectedIds.has(file.id)}>
            {selecting && <label className="file-selection-target">
              <input type="checkbox" aria-label={`Selecionar ${file.name}`} checked={selectedIds.has(file.id)}
                disabled={selection.length >= fileSelectionLimit && !selectedIds.has(file.id)}
                onChange={(event) => {
                  const checked = event.target.checked;
                  setSelectedFiles((ids) => {
                    if (!checked) return ids.filter((id) => id !== file.id);
                    const current = new Set(ids);
                    const fresh = files.filter((row) => current.has(row.id)).map((row) => row.id);
                    return fresh.length < fileSelectionLimit ? [...new Set([...fresh, file.id])] : ids;
                  });
                }} />
            </label>}
            <FileIcon file={file} />
            <div className="file-info">
              <b title={file.name}>{file.name}</b>
              <span>
                {fmtSize(file.size)} · {fileAccessLabels[file.visibility] || file.visibility}
              </span>
              <small>
                {file.folder || "Sem pasta"}
                {file.tags ? ` · ${file.tags}` : ""}
              </small>
            </div>
            {!selecting && <div className="file-actions">
              <button type="button" aria-label={`Mais opções de ${file.name}`} onClick={() => setOrganizing(file)}>···</button>
              {(file.type === "text/plain" || /^(image|video|audio)\//.test(file.type || "")) && file.previewUrl &&
                <button type="button" className="file-preview-button" aria-label={`Visualizar ${file.name}`}
                  onClick={() => setPreviewing(file)}>◉</button>}
              {file.visibility === "public" && <button className="file-share-button"
                aria-label={`Compartilhar ${file.name}`} onClick={() => setSharing(file)}>↗</button>}
              <button
                aria-label={`Baixar ${file.name}`}
                onClick={() =>
                  downloadFile(file).catch((e) => onFlash(e.message))
                }
              >
                ↓
              </button>
              <button
                aria-label={`Editar ${file.name}`}
                onClick={() => setEditing(file)}
              >
                ✎
              </button>
              <button
                aria-label={`Excluir ${file.name}`}
                onClick={() => remove(file)}
              >
                ×
              </button>
            </div>}
          </div>
        ))}
        {!visible.length && !fetching && !loadError && (
          <div className="empty">{files.length
            ? "Nenhum arquivo bate com estes filtros."
            : "Nenhum arquivo ainda. Envie o primeiro."}</div>
        )}
      </div>
      {organizing && <React.Suspense fallback={<Loading />}><LibraryPanel username={username} files={files} selected={organizing} fmtSize={fmtSize} load={load}
        Modal={Modal} onClose={() => setOrganizing(null)} onFolder={(name, names) => {
          setEmptyFolders(names);
          changeFilter("folder", "folder:" + name);
          setOrganizing(null);
        }} /></React.Suspense>}
      {open && (
        <UploadBatch Modal={Modal} fmtSize={fmtSize} online={online}
          initialFolder={effectiveFolder === allFolders ? "" : effectiveFolder.slice("folder:".length)}
          onClose={() => setOpen(false)}
          onUploaded={({ sent, remaining }) => {
            if (sent) load();
            if (!remaining) {
              setOpen(false);
              onFlash(sent === 1 ? "Arquivo enviado." : `${sent} arquivos enviados.`);
            }
          }}
        />
      )}{" "}
      {renamingFolder && <RenameFolder Modal={Modal} folder={renamingFolder.name}
        filesCount={renamingFolder.count} online={online} onClose={() => setRenamingFolder(null)}
        onRenamed={(destination) => {
          const source = renamingFolder.name;
          setEmptyFolders((rows) => rows.map((name) => name === source || name.startsWith(source + "/") ? destination + name.slice(source.length) : name));
          setFiles((rows) => rows.map((file) => folderName(file) === source ? { ...file, folder: destination } : file));
          changeFilter("folder", `folder:${destination}`);
          setRenamingFolder(null);
          onFlash("Pasta renomeada.");
          void load();
        }} />}
      {moving && <MoveFiles Modal={Modal} files={moving} folders={folders} online={online}
        onClose={() => setMoving(null)}
        onMoved={(destination) => {
          const ids = new Set(moving.map((file) => file.id));
          setFiles((rows) => rows.map((file) => ids.has(file.id) ? { ...file, folder: destination } : file));
          setMoving(null);
          setSelectedFiles([]);
          setSelecting(false);
          onFlash(ids.size === 1 ? "Arquivo movido." : `${ids.size} arquivos movidos.`);
          void load();
        }} />}
      {sharing && <FileShare Modal={Modal} key={sharing.id} file={sharing} onClose={() => setSharing(null)} />}
      {previewing && (previewing.type === "text/plain" ?
        <FileTextPreview key={previewing.id} file={previewing} Modal={Modal} onClose={() => setPreviewing(null)} />
      : previewing.type?.startsWith("audio/") ?
        <FileAudioPreview key={previewing.id} file={previewing} Modal={Modal} onClose={() => setPreviewing(null)} />
      : previewing.type?.startsWith("video/") ? createPortal(
        <Modal title="Prévia do vídeo" className="file-video-viewer" onClose={() => setPreviewing(null)}>
          <p className="file-video-name">{previewing.name}</p>
          <ProtectedVideo key={previewing.id} file={previewing} muted={false} loop={false} retry />
        </Modal>, document.body,
      ) : <ProtectedImage key={previewing.id} file={previewing} onClose={() => setPreviewing(null)} />)}
      {editing && (
        <EditFile
          onFlash={onFlash}
          file={editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            load();
            onFlash("Arquivo atualizado.");
          }}
        />
      )}
    </>
  );
}

function EditFile({ file, onClose, onDone, onFlash }) {
  const [f, setF] = useState(file),
    [busy, setBusy] = useState(false);
  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await api(`/files/${file.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: f.name,
          visibility: f.visibility,
          folder: f.folder,
          description: f.description,
          tags: f.tags,
        }),
      });
      onDone();
    } catch (e) {
      onFlash(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Personalizar arquivo" onClose={onClose}>
      <input
        maxLength={255}
        aria-label="Nome do arquivo"
        value={f.name}
        onChange={(e) =>
          setF({
            ...f,
            name: e.target.value,
          })
        }
      />
      <input
        placeholder="Pasta"
        value={f.folder}
        onChange={(e) =>
          setF({
            ...f,
            folder: e.target.value,
          })
        }
      />
      <input
        placeholder="Tags"
        value={f.tags}
        onChange={(e) =>
          setF({
            ...f,
            tags: e.target.value,
          })
        }
      />
      <textarea
        placeholder="Descrição"
        value={f.description}
        onChange={(e) =>
          setF({
            ...f,
            description: e.target.value,
          })
        }
      />
      <select
        value={f.visibility}
        onChange={(e) =>
          setF({
            ...f,
            visibility: e.target.value,
          })
        }
      >
        <option value="private">Somente eu</option>
        <option value="followers">Seguidores</option>
        <option value="public">Público</option>
      </select>
      <button
        disabled={busy || !f.name.trim()}
        className="primary full"
        onClick={save}
      >
        {busy ? "Salvando…" : "Salvar alterações"}
      </button>
    </Modal>
  );
}
function Modal({ title, onClose, children, className = "", busy = false }) {
  const { t } = useLanguage();
  const dialog = useRef(null);
  useEffect(() => {
    const previousFocus = document.activeElement;
    dialog.current.focus();
    return () => previousFocus?.focus();
  }, []);
  const handleKeyDown = (event) => {
    if (event.key === "Escape" && !busy) {
      event.preventDefault();
      onClose();
    }
    if (event.key !== "Tab") return;
    const panel = dialog.current;
    const controls = [...panel.querySelectorAll("button, input, select, textarea, a[href], audio[controls]")]
      .filter((control) => !control.matches(":disabled") && control.tabIndex >= 0);
    const first = controls[0];
    const last = controls.at(-1);
    if (!first || (event.shiftKey ? [panel, first] : [last]).includes(document.activeElement)) {
      event.preventDefault();
      const next = (event.shiftKey ? last : first) || panel;
      next.focus();
    }
  };
  return (
    <div className="modal-back">
      <div ref={dialog} tabIndex={-1} className={`modal ${className}`} role="dialog" aria-modal="true" aria-label={title} onKeyDown={handleKeyDown}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" aria-label={t("Fechar")} onClick={onClose} disabled={busy}>×</button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}
const mergeMessages = (rows) => [...new Map(rows.map((row) => [row.id, row])).values()];
import { StickerImage } from "./ChatSticker.jsx";
import ChatCall from "./ChatCall.jsx";
import ChatSealed from "./ChatSealed.jsx";
import { CaptureButton, ChatStudio, ChatPlayer, SingleView } from "./ChatMedia.jsx";
import { ChatMore, ChatRequests, ChatText, Activity, MessageMenu, useChatStatus } from "./ChatTools.jsx";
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
      if (active()) onFlash("Texto da mensagem copiado.");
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
      onFlash("Acesso ao anexo retirado desta conversa.");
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
  const replyAuthor = (sender) => sender === user.id ? "Você" : selected?.name;
  const [loading, setLoading] = useState(false);
  const [mobileThread, setMobileThread] = useState(false);
  const compact = useSyncExternalStore(subscribeToChatViewport, compactChat);
  const pageVisible = useSyncExternalStore(subscribeToPageVisibility, conversationPageVisible);
  const threadVisible = pageVisible && (!compact || mobileThread);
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
        onFlash(rules.blockedByMe ? "Mensagens desta conta bloqueadas. O histórico foi mantido." : "Conta desbloqueada no chat.");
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
          ? "Não deu para confirmar o envio. Tente de novo quando a conexão voltar."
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
                <b>{c.name}{c.pinned && <small className="conversation-flag">Fixada</small>}
                  {c.muted && <small className="conversation-flag">Silenciada</small>}</b>
                <span>{session.hasDraft(c.id) ? "Rascunho" : (c.lastText || "Conversa iniciada")}</span>
              </div>
              {c.unreadCount > 0 && <strong className="conversation-badge">
                <span aria-hidden="true">{c.unreadCount > 99 ? "99+" : c.unreadCount}</span>
                <span className="conversation-badge-description">
                  {c.unreadCount === 1 ? "1 mensagem não lida" : `${c.unreadCount} mensagens não lidas`}
                </span>
              </strong>}
            </button>
          ))}
          {convs.length > 0 && visibleConversations.length === 0 && (
            <div className="empty" role="status">
              {unreadOnly ? "Nenhuma conversa não lida encontrada." : "Nenhuma conversa encontrada."}
            </div>
          )}
          {!convs.length && (
            <div className="empty">
              {online ? "Suas conversas aparecerão aqui. Abra um perfil em Explorar e toque em “Enviar mensagem”."
                : "Reconecte-se para carregar suas conversas."}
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
                <button type="button" className="secondary chat-gallery-open" onClick={() => setGalleryOpen(true)}>Anexos</button>
                <button type="button" className="secondary chat-search-open" aria-label="Buscar na conversa"
                  onClick={() => setSearchOpen(true)}><span aria-hidden="true">⌕</span></button>
                {(selectedConversation || selected.id !== user.id) && <button className="secondary chat-options-open" type="button"
                  aria-label="Opções da conversa" aria-haspopup="dialog" onClick={() => setOptionsOpen(true)}>⋯</button>}
              </div>
              {optionsOpen && <ChatOptions Modal={Modal} name={selected.name} conversation={selectedConversation}
                self={selected.id === user.id} blocked={access.blockedByMe} optionsBusy={chatOptionBusy}
                blockBusy={blockBusy || busy} online={online} onOption={toggleConversationOption}
                onBlock={toggleChatBlock} onClose={() => setOptionsOpen(false)}>
                {access.canSend && <button className="secondary" type="button" onClick={() => {
                  setOptionsOpen(false);setSealed({message:null});
                }}>Escrever texto protegido</button>}
                <ChatMore conversation={selectedConversation} contact={selected}
                  onCall={selectedConversation && access.canSend && selected.id !== user.id ? (kind) => {
                    setOptionsOpen(false);
                    setInvite({peer:selected,kind});
                  } : null}
                  onClose={() => setOptionsOpen(false)}
                  onFlash={onFlash} onRefresh={loadConversations} ttl={ttl} setTtl={setTtl}
                  onOpen={(id) => { setOptionsOpen(false); setQuotedMessageId(id); }}
                  onLocation={(link) => {
                    if (selectedId.current === selected.id) session.update(selected.id,{text:[session.read(selected.id).text,link].filter(Boolean).join(" ")});
                  }}/>
              </ChatOptions>}
              {sealed && <ChatSealed Modal={Modal} user={user} peer={selected} message={sealed.message}
                onClose={() => setSealed(null)} onSent={() => {
                  setSealed(null);
                  void loadMessages(selected.id,undefined,true);
                  void loadConversations();
                }}/>}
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
              {copyFallback !== null && <Modal title="Copiar texto da mensagem" onClose={() => setCopyFallback(null)}>
                <p>O navegador não liberou a cópia automática. Selecione o texto e use a opção de copiar do aparelho.</p>
                <label>Texto da mensagem
                  <textarea ref={copyField} readOnly value={copyFallback} onFocus={(event) => event.target.select()} />
                </label>
                <button className="secondary" type="button" onClick={() => {
                  copyField.current?.focus();
                  copyField.current?.select();
                }}>Selecionar texto</button>
              </Modal>}
              <div className="chat-history">
                <div className="chat-messages" data-wallpaper={selectedConversation?.wallpaper} ref={chatScroll} onScroll={syncHistoryPosition}
                  role="region" aria-label="Histórico da conversa" tabIndex={0}>
                  {olderCursor && <div className="chat-history-controls">
                    <button type="button" className="secondary" disabled={olderBusy} aria-busy={olderBusy} onClick={loadOlder}>
                      Carregar mensagens anteriores
                    </button>
                    {olderError && <p className="error" role="alert">{olderError}</p>}
                  </div>}
                  {loading && !msgs.length ? (
                    <div className="empty">{online ? "Carregando mensagens…" : "Reconecte-se para carregar o histórico."}</div>
                  ) : msgs.length ? (
                    timeline.map(({ message: m, day, clock }) => (
                      <React.Fragment key={m.id}>
                        {day && <div className="chat-day" role="separator" aria-label={day.label}>
                          <time dateTime={day.key}>{day.label}</time>
                        </div>}
                        <div className={`bubble ${m.sender_id === user.id ? "mine" : ""}`}>
                          {m.replyTo && <button type="button" className="chat-quote chat-open-quote"
                            aria-label={`Abrir mensagem original de ${replyAuthor(m.replyTo.senderId)}: ${m.replyTo.excerpt}`}
                            onClick={() => setQuotedMessageId(m.replyTo.id)}>
                            <b>{replyAuthor(m.replyTo.senderId)}</b>
                            <span>{m.replyTo.excerpt}</span>
                          </button>}
                          {m.removed && <small>Mensagem removida</small>}
                          {m.text && <ChatText text={m.text}/>}
                          {m.sealed && <button className="chat-attachment-download" type="button"
                            onClick={() => setSealed({message:m})}>Abrir texto protegido</button>}
                          {m.once && <div className="chat-attachment">
                            {m.once.consumed ? <small>Mídia aberta</small> : m.once.expires<=Date.now() ? <small>Mídia expirada</small>
                              : m.receiver_id === user.id ? <button type="button" className="chat-attachment-download"
                                onClick={() => setViewOnce(m)}>① Abrir {({image:"foto",audio:"áudio",video:"vídeo"})[m.once.kind]} uma vez</button>
                                : <small>① Visualização única</small>}
                          </div>}
                          {m.reactions && <span>{m.reactions.join(" ")}</span>}
                          {m.attachment && <div className="chat-attachment">
                            {m.attachment.unavailable ? <span>Anexo indisponível</span> : <>
                              {m.attachment.previewUrl && m.attachment.size < 500000 && /^figurinha-[a-f0-9]{8}\.png$/.test(m.attachment.name) &&
                                <StickerImage file={m.attachment}/>}
                              <button type="button" className="chat-attachment-download" onClick={() => getAttachment(m)}>
                                Baixar {m.attachment.name} <span>({fmtSize(m.attachment.size)})</span>
                              </button>
                              {m.attachment.previewUrl && <button type="button" className="chat-attachment-download"
                                aria-label={`${m.attachment.previewKind === "audio" ? "Ouvir" : "Visualizar"} ${m.attachment.name}`}
                                onClick={() => setPreviewMessageId(m.id)}>
                                {m.attachment.previewKind === "audio" ? "Ouvir áudio" : m.attachment.previewKind === "video" ? "Assistir vídeo" : "Visualizar foto"}
                              </button>}
                              {m.sender_id === user.id && <button type="button" className="chat-reply-button"
                                disabled={attachmentWorking !== null} onClick={() => revokeAttachment(m)}>Retirar acesso ao anexo</button>}
                            </>}
                          </div>}
                          <div className="chat-bubble-footer">
                            {clock && <small><time dateTime={m.created_at} aria-label={fmtDate(m.created_at)}>{clock}</time></small>}
                            {!m.removed && <small>
                              {m.edited_at && "Editada · "}{m.pinned && "Fixada · "}{m.favorite && "★ "}
                              {m.expires_at && "Expira " + fmtDate(m.expires_at)}
                              {m.sender_id===user.id && (m.read_at ? " Lida" : m.delivered_at ? " Entregue" : " Enviada")}
                            </small>}
                            {!m.removed && <div className="chat-message-actions">
                              <button type="button" className="chat-reply-button" aria-label="Opções da mensagem"
                                onClick={() => setSelectedMessage(m)}>•••</button>
                              {m.text?.trim() && <button type="button" className="chat-reply-button"
                                aria-label={`Copiar texto da mensagem de ${replyAuthor(m.sender_id)}`}
                                onClick={() => copyMessage(m)}>Copiar</button>}
                              {access.canSend && <button type="button" className="chat-reply-button"
                                aria-label={`Responder mensagem de ${replyAuthor(m.sender_id)}`}
                                onClick={() => replyToMessage(m)}>↪ Responder</button>}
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
                  onClick={jumpToLatest}>{newBelow ? "↓ Ver novas mensagens" : "↓ Ir para as mais recentes"}</button>}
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
                ? "Você bloqueou novas mensagens nesta conversa. O histórico foi mantido."
                : "Esta conversa não está aceitando novas mensagens."}</p>}
              {reply && <div className="chat-reply-preview" role="group" aria-label="Resposta selecionada">
                <div className="chat-quote" role="status">
                  <b>Respondendo a {replyAuthor(reply.senderId)}</b>
                  <span>{reply.excerpt}</span>
                </div>
                <button type="button" className="secondary" onClick={() => {
                  setReplyTarget(null);
                  composerInput.current?.focus({ preventScroll: true });
                }}>Cancelar resposta</button>
              </div>}
              {attachedFile && <div className="chat-reply-preview" role="group" aria-label="Anexo selecionado">
                <div className="chat-quote">
                  <b>{attachedFile.once ? "Visualização única" : "Arquivo para enviar"}</b><span>{attachedFile.name}</span>
                </div>
                <button type="button" className="secondary" onClick={() => chooseFile(null)}>Remover da mensagem</button>
              </div>}
              {ttl>0 && <div className="chat-reply-preview">Texto temporário · {ttl/60} min
                <button type="button" className="secondary" onClick={() => setTtl(0)}>Cancelar temporizador</button></div>}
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
function PublicProfile({
  person,
  currentUser,
  onMessage,
  onFlash,
  onOpenProfile,
  onFollowChange,
  linked = false,
}) {
  const [profile, setProfile] = useState(person),
    [posts, setPosts] = useState([]),
    [files, setFiles] = useState([]),
    [following, setFollowing] = useState(person.isFollowing),
    [followingBusy, setFollowingBusy] = useState(false),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [muteBusy, setMuteBusy] = useState(false);
  async function changeMute() {
    if (muteBusy || !profile.id) return;
    setMuteBusy(true);
    try {
      const change = await api(feedMutePath(profile.id), { method: profile.feedMuted ? "DELETE" : "PUT" });
      setProfile((value) => ({ ...value, feedMuted: change.feedMuted }));
      onFlash(change.feedMuted ? "Perfil silenciado só no teu Feed." : "Perfil removido da lista de silenciados no Feed.");
    } catch (reason) {
      onFlash(reason.message);
    } finally {
      setMuteBusy(false);
    }
  }
  const filesRequest = useRef(0);
  const refreshFiles = async () => {
    const current = ++filesRequest.current;
    const rows = await api(
      `/users/${encodeURIComponent(person.username)}/files`,
    );
    if (current === filesRequest.current) setFiles(rows);
  };
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setProfile(person);
    setFollowing(!!person.isFollowing);
    setPosts([]);
    setFiles([]);
    Promise.all([
      api(`/users/${encodeURIComponent(person.username)}`),
      api(`/users/${encodeURIComponent(person.username)}/posts`),
    ])
      .then(([p, rows]) => {
        if (!active) return;
        setProfile(p);
        setFollowing(p.isFollowing);
        setPosts(rows);
      })
      .catch((e) => {
        if (active) {
          setError(e.status === 404 && linked ? "Perfil não encontrado ou privado." : e.message);
          if (!linked) onFlash(e.message);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    refreshFiles().catch((e) => {
      if (active && !linked)
        console.error("Falha ao carregar arquivos do perfil:", e.message);
    });
    return () => {
      active = false;
      filesRequest.current++;
    };
  }, [person.username]);
  const toggleFollow = async () => {
    if (followingBusy) return;
    setFollowingBusy(true);
    try {
      const d = await api(`/users/${profile.id}/follow`, {
        method: "POST",
      });
      if (!d.user) {
        setError("Você deixou de seguir o perfil privado.");
        onFollowChange?.(false);
        return;
      }
      setFollowing(d.following);
      setProfile((value) => ({ ...d.user, feedMuted: value.feedMuted }));
      onFollowChange?.(d.following);
      await refreshFiles();
    } catch (e) {
      onFlash(e.message);
    } finally {
      setFollowingBusy(false);
    }
  };
  if (linked && loading && !error) return <div className="empty" role="status">Abrindo perfil compartilhado…</div>;
  if (error)
    return (
      <div className="empty" role="alert">
        {error}
      </div>
    );
  return (
    <>
      <PageTitle kicker="PERFIL" title={profile.name}>
        {!loading && profile.publicProfile &&
          <button className="secondary profile-link-share" onClick={() => setSharing(true)}>Compartilhar perfil</button>}
        {!loading && profile.id && profile.id !== currentUser.id && (
          <button className="secondary" onClick={() => onMessage(profile)}>
            Enviar mensagem
          </button>
        )}
        {!loading && profile.id && profile.id !== currentUser.id && (
          <button
            className={following ? "secondary" : "primary"}
            disabled={followingBusy}
            onClick={toggleFollow}
          >
            {following ? "Deixar de seguir" : "Seguir"}
          </button>
        )}
      </PageTitle>
      {sharing && profile.publicProfile && <ProfileShare username={profile.username} Modal={Modal} onClose={() => setSharing(false)} />}
      {!loading && <Cover identity={profile.identity} />}
      <div className="profile-head public-profile-head">
        <Avatar user={profile} large />
        <div className="profile-main">
          <h1>{profile.name}</h1>
          <TitleBadge title={profile.title} />
          <span>@{profile.username}</span>
          <p>{profile.bio || "Este usuário ainda não adicionou uma bio."}</p>
          <div className="profile-meta">
            {profile.role}
            {profile.city && ` · ${profile.city}`}
            {profile.website && <> · {profile.website}</>}
          </div>
        </div>
      </div>
      {!loading && <Resume profile={profile} />}
      <NetworkStats Modal={Modal} Avatar={Avatar} profile={profile} postCount={profile.posts ?? posts.length} enabled={!loading} onOpenProfile={onOpenProfile} />
      {!loading && profile.id && profile.id !== currentUser.id && (
        <button className="secondary feed-mute-profile" disabled={muteBusy} onClick={changeMute}>
          {profile.feedMuted ? "Voltar a mostrar no Feed" : "Silenciar no Feed"}
        </button>
      )}
      {loading ? (
        <div className="empty">Carregando perfil…</div>
      ) : (
        <>
          <h2 className="subsection-title">Publicações</h2>
          <div className="profile-posts">
            {posts.map((p) => (
              <Post
                key={p.id}
                post={p}
                currentUserId={currentUser.id}
                onDelete={() => {
                  setPosts((rows) => rows.filter((row) => row.id !== p.id));
                  setProfile((value) => ({
                    ...value,
                    posts: Math.max(0, (value.posts || 0) - 1),
                  }));
                }}
                onFlash={onFlash}
                onOpenProfile={onOpenProfile}
              />
            ))}
            {!posts.length && (
              <div className="empty">Nenhuma publicação pública.</div>
            )}
          </div>
          <h2 className="subsection-title">Arquivos compartilhados</h2>
          <div className="file-grid">
            {files.map((f) => (
              <div className="file-card card" key={f.id}>
                <div className="file-icon">
                  {f.name.split(".").pop()?.slice(0, 4).toUpperCase()}
                </div>
                <div className="file-info">
                  <b>{f.name}</b>
                  <span>
                    {fmtSize(f.size)} · {f.visibility}
                  </span>
                  <small>
                    {f.description || f.folder || "Arquivo compartilhado"}
                  </small>
                </div>
                <button
                  onClick={() =>
                    downloadFile(f).catch((e) => onFlash(e.message))
                  }
                >
                  ↓
                </button>
              </div>
            ))}
            {!files.length && (
              <div className="empty">
                Nenhum arquivo compartilhado com você.
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}
function Profile({ user, onUser, onFlash, onOpenProfile, onOpenCard }) {
  const [saving, setSaving] = useState(false),
    [saveError, setSaveError] = useState(""),
    [editing, setEditing] = useState(false),
    [form, setForm] = useState(user),
    [photo, setPhoto] = useState(""),
    [cover, setCover] = useState(undefined),
    [converting, setConverting] = useState(false),
    [locating, setLocating] = useState(false),
    [posts, setPosts] = useState([]);
  const [pinBusy, setPinBusy] = useState(false);
  const [sharing, setSharing] = useState(false);
  const pinRequest = useRef(null);
  useEffect(() => () => pinRequest.current?.abort(), []);
  async function togglePin(post) {
    if (pinRequest.current) return;
    const controller = new AbortController();
    pinRequest.current = controller;
    setPinBusy(true);
    try {
      const result = await api(`/posts/${encodeURIComponent(post.id)}/pin`, {
        method: post.pinned ? "DELETE" : "PUT", signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setPosts((rows) => rows.map((row) => ({ ...row, pinned: row.id === result.pinnedPostId }))
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) ||
          (b.createdAt > a.createdAt ? 1 : b.createdAt < a.createdAt ? -1 : a.id < b.id ? 1 : a.id > b.id ? -1 : 0)));
      onFlash(post.pinned ? "Destaque atualizado." : "Publicação fixada no perfil.");
    } catch (error) {
      if (!controller.signal.aborted) onFlash(error.message);
    } finally {
      pinRequest.current = null;
      if (!controller.signal.aborted) setPinBusy(false);
    }
  }
  useEffect(() => {
    setForm(user);
    let active = true;
    api(`/users/${encodeURIComponent(user.username)}/posts`)
      .then((p) => {
        if (active) setPosts(p);
      })
      .catch((e) => {
        if (active) onFlash(e.message);
      });
    return () => {
      active = false;
    };
  }, [user.id]);
  const pickPhoto = async (event, isCover = false) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setSaveError("");
    setConverting(true);
    try {
      if (isCover) setCover(await prepareProfilePhoto(file,true));
      else setPhoto(file.type === "image/gif" ? await prepareProfilePhoto(file) : await croppedAvatar(file));
    } catch (error) {
      setSaveError(error.message || "Não foi possível ler a foto.");
    } finally {
      setConverting(false);
    }
  };
  const pickArea = async () => {
    if (locating) return;
    setSaveError("");
    setLocating(true);
    try {
      const region = await browserArea();
      setForm((current) => ({ ...current, ...region }));
    } catch (failure) {
      setSaveError(failure.message);
    } finally {
      setLocating(false);
    }
  };
  const save = async () => {
    if (saving || converting || locating) return;
    setSaveError("");
    if (form.showOnMap && (form.latitude == null || form.longitude == null)) {
      setSaveError("Informe latitude e longitude para aparecer no mapa.");
      return;
    }
    setSaving(true);
    try {
      const d = await api("/me/profile", {
        method: "PATCH",
        body: JSON.stringify({
          name: form.name,
          identity: form.identity,
          ...(cover !== undefined && { coverImage: cover ? cover.split(",")[1] : null }),
          bio: form.bio,
          role: form.role,
          city: form.city,
          website: form.website,
          ...(photo
            ? { avatarImage: photo.split(",")[1] }
            : form.avatarUrl !== user.avatarUrl ? { avatarUrl: form.avatarUrl || "" } : {}),
          publicProfile: form.publicProfile,
          showOnMap: form.showOnMap,
          latitude: form.latitude,
          longitude: form.longitude,
        }),
      });
      onUser(d);
      setEditing(false);
      onFlash("Perfil atualizado.");
    } catch (e) {
      setSaveError(e.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <Cover owner identity={user.identity} />
      <div className="profile-head">
        <Avatar user={user} large />
        <div className="profile-main">
          <h1>{user.name}</h1>
          <TitleBadge title={user.title} />
          <span>@{user.username}</span>
          <p>{user.bio || "Adicione uma bio ao editar o perfil."}</p>
          <div className="profile-meta">
            {user.role}
            {user.city && ` · ${user.city}`}
            {user.website && <> · {user.website}</>}
          </div>
        </div>
        <button
          className="secondary"
          onClick={() => {
            setForm(user);
            setCover(undefined);
            setPhoto("");
            setSaveError("");
            setEditing(true);
          }}
        >
          Editar perfil
        </button>
      </div>
      <Resume profile={user} />
      <NetworkStats Modal={Modal} Avatar={Avatar} profile={user} postCount={posts.length} onOpenProfile={onOpenProfile} />
      <div className="profile-link-actions">
        {user.publicProfile && <button className="secondary profile-link-share" onClick={() => setSharing(true)}>Compartilhar perfil</button>}
        <button className="secondary profile-card-shortcut" onClick={onOpenCard}>Editar meu cartão de links</button>
      </div>
      {sharing && user.publicProfile && <ProfileShare username={user.username} Modal={Modal} onClose={() => setSharing(false)} />}
      <FollowRequests user={user} onUser={onUser} />
      <Proof user={user} onUser={onUser} />
      {editing && (
        <Modal title="Personalizar perfil" className="profile-editor" busy={saving || converting || locating} onClose={() => setEditing(false)}>
          <form onSubmit={(e) => { e.preventDefault(); save(); }}>
            <div className="profile-editor-preview">
              <Avatar user={form} large previewSource={photo} />
              <div>
                <strong>{form.name || user.name}</strong>
                <span>@{user.username}</span>
              </div>
            </div>
            <fieldset disabled={saving || converting}>
              <legend>Foto de perfil</legend>
              <div className="profile-editor-fields">
                <label className="profile-editor-wide">
                  Escolher foto do dispositivo
                  <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={pickPhoto} />
                </label>
                <label className="profile-editor-wide">
                  Ou usar um link
                  <input value={isUploadedAvatar(form.avatarUrl) ? "" : form.avatarUrl || ""}
                    placeholder="https://"
                    onChange={(e) => { setPhoto(""); setForm({ ...form, avatarUrl: e.target.value }); }} />
                </label>
                {(photo || form.avatarUrl) && <button className="secondary" type="button"
                  onClick={() => { setPhoto(""); setForm({ ...form, avatarUrl: "" }); }}>Remover foto</button>}
                <small className="profile-editor-wide">A foto pode aparecer junto às suas interações. A imagem escolhida é recortada ao centro. GIF animado de até 256 KB, 600 × 600 e 60 quadros.</small>
                <label className="profile-editor-wide">Foto de capa
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => pickPhoto(e,true)} />
                </label>
                {cover && <img className="identity-cover-preview profile-editor-wide" src={cover} alt="Prévia da capa" />}
                {(cover || (cover === undefined && user.identity?.cover)) &&
                  <button className="secondary" type="button" onClick={() => setCover(null)}>Remover capa</button>}
              </div>
            </fieldset>
            <fieldset disabled={saving}>
              <legend>Sobre você</legend>
              <div className="profile-editor-fields">
                {[
                  ["name", "Nome"],
                  ["role", "Profissão"],
                  ["city", "Cidade"],
                  ["website", "Site"],
                ].map(([key, label]) => (
                  <label key={key}>
                    {label}
                    <input
                      required={key === "name"}
                      value={form[key] ?? ""}
                      onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                    />
                  </label>
                ))}
                <label className="profile-editor-wide">
                  Bio
                  <textarea value={form.bio ?? ""} onChange={(e) => setForm({ ...form, bio: e.target.value })} />
                </label>
              </div>
            </fieldset>
            <ResumeFields form={form} setForm={setForm} disabled={saving} />
            <fieldset disabled={saving || locating}>
              <legend>Privacidade e localização</legend>
              <div className="profile-editor-fields">
                {[
                  ["publicProfile", "Perfil público"],
                  ["showOnMap", "Mostrar no mapa"],
                ].map(([key, label]) => (
                  <label className="check" key={key}>
                    <input
                      type="checkbox"
                      checked={Boolean(form[key])}
                      disabled={key === "showOnMap" && (!form.publicProfile || form.identity?.location?.age === "minor")}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setForm((prev) => ({ ...prev, [key]: checked, ...(key === "publicProfile" && !checked ? { showOnMap: false } : {}) }));
                      }}
                    />
                    {label}
                  </label>
                ))}
                <VisibilityFields user={user} form={form} setForm={setForm} />
                {form.identity?.location?.age !== "minor" && <>
                {[
                  ["latitude", "Latitude", 90],
                  ["longitude", "Longitude", 180],
                ].map(([key, label, limit]) => (
                  <label key={key}>
                    {label}
                    <input
                      type="number"
                      min={-limit}
                      max={limit}
                      step="any"
                      value={form[key] ?? ""}
                      onChange={(e) => setForm({ ...form, [key]: e.target.value === "" ? null : e.target.valueAsNumber })}
                    />
                  </label>
                ))}
                <p className="profile-editor-wide privacy-note">Salvamos a região arredondada a 0,05°. A descoberta usa faixas de distância por padrão. Desmarque “Mostrar no mapa” para sair ou limpe a localização para apagá-la.</p>
                <button type="button" className="secondary" onClick={pickArea}>{locating ? "Obtendo região…" : "Preencher região do aparelho"}</button>
                {(form.latitude != null || form.longitude != null) && <button type="button" className="secondary"
                  onClick={() => setForm((prev) => ({ ...prev, latitude: null, longitude: null, showOnMap: false }))}>Limpar localização</button>}
                </>}
              </div>
            </fieldset>
            {saveError && <div className="error" role="alert">{saveError}</div>}
            <div className="profile-editor-actions">
              <button type="button" className="secondary" disabled={saving || locating} onClick={() => setEditing(false)}>Cancelar</button>
              <button type="submit" className="primary" disabled={saving || converting || locating}>
                {converting ? "Preparando foto…" : saving ? "Salvando…" : "Salvar perfil"}
              </button>
            </div>
          </form>
        </Modal>
      )}
      <h2 className="subsection-title">Minhas publicações</h2>
      <div className="profile-posts">
        {posts.map((p) => (
          <Post
            key={p.id}
            post={p}
            currentUserId={user.id}
            onTogglePin={() => togglePin(p)}
            pinBusy={pinBusy}
            onOpenProfile={onOpenProfile}
            onDelete={() =>
              setPosts((rows) => rows.filter((row) => row.id !== p.id))
            }
            onFlash={onFlash}
          />
        ))}
      </div>
    </>
  );
}
function Settings({ appearanceState, user, onUser, onFlash, onLogout, theme, onThemeChange, onOpenProfile, onOpenGuide, installApp, online }) {
  const { t } = useLanguage();
  const needsCoordinates = !user.showOnMap && (user.latitude == null || user.longitude == null);
  return (
    <>
      <PageTitle kicker="CONTA" title="Configurações" />
      <section className="settings card appearance-settings" aria-labelledby="appearance-title">
        <h2 id="appearance-title">{t("Aparência")}</h2>
        <LanguagePicker />
        <p>{t("Escolha o tema do DataTree neste navegador.")}</p>
        <div className="theme-options" role="group" aria-label={t("Tema")}>
          {[["light", "Modo claro", "☀"], ["dark", "Modo escuro", "☾"],
            ["amoled","AMOLED","●"], ["system", "Seguir o dispositivo", "◐"]].map(([value, label, icon]) => (
            <button
              key={value}
              type="button"
              className="theme-option"
              aria-pressed={theme === value}
              onClick={() => onThemeChange(value)}
            >
              <span className={`theme-sample theme-sample-${value}`} aria-hidden="true"><i /></span>
              <span><span aria-hidden="true">{icon} </span>{t(label)}</span>
            </button>
          ))}
        </div>
        <Preferences state={appearanceState} user={user}/>
      </section>
      <Security user={user} onLogout={onLogout}/>
      {window.Capacitor?.isNativePlatform?.() ? <NativeSettings user={user}/> : <InstallApp state={installApp} />}
      <NotificationPreferences onFlash={onFlash} />
      <FeedMutes onFlash={onFlash} />
      <ChatSettings onFlash={onFlash} />
      <AccountExport onFlash={onFlash} />
      <section className="settings card" aria-labelledby="guide-settings-title">
        <h2 id="guide-settings-title">{t("Ajuda")}</h2>
        <p>{t("Saiba por onde começar no DataTree.")}</p>
        <button className="secondary" onClick={onOpenGuide}>{t("Abrir guia de primeiros passos")}</button>
        <ConnectionCheck online={online} />
      </section>
      <div className="settings card">
        <h2>{t("Privacidade e perfil")}</h2>
        <p>{t("Você controla o que aparece na busca e no mapa.")}</p>
        <button
          className="secondary"
          onClick={async () => {
            try {
              const d = await api("/me/profile", {
                method: "PATCH",
                body: JSON.stringify({
                  publicProfile: !user.publicProfile,
                }),
              });
              onUser(d);
              onFlash("Privacidade atualizada.");
            } catch (e) {
              onFlash(e.message);
            }
          }}
        >
          {user.publicProfile
            ? t("Ocultar perfil da busca")
            : t("Tornar perfil público")}
        </button>
        <button
          className="secondary"
          disabled={!user.publicProfile}
          onClick={async () => {
            if (needsCoordinates) {
              onOpenProfile();
              return;
            }
            try {
              const d = await api("/me/profile", {
                method: "PATCH",
                body: JSON.stringify({
                  showOnMap: !user.showOnMap,
                }),
              });
              onUser(d);
              onFlash("Mapa atualizado.");
            } catch (e) {
              onFlash(e.message);
            }
          }}
        >
          {user.showOnMap ? t("Sair do mapa") : needsCoordinates ? t("Configurar localização no perfil") : t("Aparecer no mapa")}
        </button>
        <div className="security">
          <b>{t("Conta")}</b>
          <span>{user.email || "Email protegido"}</span>
          <button className="secondary" onClick={onLogout}>
            {t("Sair da conta")}
          </button>
        </div>
      </div>
    </>
  );
}
const notificationFilters = [
  ["all", "Todos os tipos"], ["comment", "Comentários"], ["message", "Mensagens"],
  ["like", "Curtidas"], ["follow", "Novos seguidores"], ["repost", "Reposts"],
];
function Notifications({ items, unreadCount, filter, onFilter, onMarkAll, older, olderBusy, onOlder, online,
  onOpenNotification, onMarkNotification, onFlash, onPreferences }) {
  const { t } = useLanguage();
  const [busy, setBusy] = useState(false);
  const visible = items.filter((notice) => (filter.type === "all" || filter.type === notice.type) &&
    (!filter.unread || !notice.read));
  const read = async () => {
    setBusy(true);
    try {
      await onMarkAll();
    } catch (e) {
      onFlash(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageTitle kicker="ATIVIDADE" title="Notificações">
        <div className="notification-header-actions">
          <button type="button" className="secondary" onClick={onPreferences}>{t("Preferências")}</button>
          <button
            className="secondary"
            disabled={busy || !unreadCount}
            onClick={read}
          >
            {busy ? t("Atualizando…") : t("Marcar todas como lidas")}
          </button>
        </div>
      </PageTitle>
      <div className="notification-filters" role="group" aria-label={t("Filtrar notificações")}>
        <label>{t("Tipo de aviso")}
          <select value={filter.type} onChange={(event) => onFilter({ ...filter, type: event.target.value })}>
            {notificationFilters.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
          </select>
        </label>
        <label className="notification-unread-only">
          <input type="checkbox" checked={filter.unread}
            onChange={(event) => onFilter({ ...filter, unread: event.target.checked })} />
          {t("Só não lidas")}
        </label>
      </div>
      <div className="notification-list">
        {visible.map((n) => {
          const label = n.target?.kind === "post" ? (n.target.commentId ? t("Ver comentário") : n.target.comments ? t("Ver comentários") : t("Ver publicação"))
            : n.target?.kind === "space" ? t("Abrir espaço") : n.target?.kind === "chat" ? t("Abrir conversa")
            : n.target?.kind === "profile" ? t("Ver perfil") : null;
          return (
            <article className={`notification ${n.read ? "" : "unread"}`} key={n.id}>
              <span aria-hidden="true">{n.type === "message" ? "✉" : n.type === "follow" ? "＋" : "♡"}</span>
              <div className="notification-content">
                <div>
                  {n.actor?.username && n.target?.kind !== "profile" ? <>
                    <button className="notification-actor" onClick={() => onOpenNotification({
                      ...n, target: { kind: "profile", person: n.actor },
                    })}>{n.actor.name}</button>{" "}
                  </> : n.actor?.name && <b>{n.actor.name} </b>}
                  {n.message}
                </div>
                <small>{fmtDate(n.createdAt)}{!n.read && " · " + t("Não lida")}</small>
                <div className="notification-row-actions">
                  {label && <button className="secondary" onClick={() => onOpenNotification(n)}>{label}</button>}
                  {!n.read && <button className="secondary" onClick={() => onMarkNotification(n)}>{t("Marcar como lida")}</button>}
                </div>
              </div>
            </article>
          );
        })}
        {!visible.length && <div className="empty" role="status">
          {items.length && older ? t("Nenhum aviso carregado com esses filtros.") : items.length
            ? t("Nenhuma notificação com esses filtros.") : t("Nenhuma notificação por enquanto.")}
        </div>}
      </div>
      {older && <button type="button" className="secondary notification-load-older" disabled={olderBusy || !online}
        onClick={onOlder}>{olderBusy ? t("Carregando avisos…") : t("Carregar avisos anteriores")}</button>}
    </>
  );
}
const darkThemeQuery = "(prefers-color-scheme: dark)";
const devicePrefersDark = () => window.matchMedia?.(darkThemeQuery)?.matches ?? false;
function subscribeToDeviceTheme(notify) {
  const media = window.matchMedia?.(darkThemeQuery);
  media?.addEventListener?.("change", notify);
  return () => media?.removeEventListener?.("change", notify);
}
function Root() {
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem("datatree_theme");
    return saved === "amoled" || saved === "dark" || saved === "system" ? saved : "light";
  });
  const deviceDark = useSyncExternalStore(subscribeToDeviceTheme, devicePrefersDark);
  const appearance = theme === "system" ? (deviceDark ? "dark" : "light") : theme;
  useLayoutEffect(() => {
    document.documentElement.dataset.amoled = String(appearance === "amoled");
    document.documentElement.dataset.theme = appearance === "amoled" ? "dark" : appearance;
  }, [appearance]);
  useEffect(() => {
    localStorage.setItem("datatree_theme", theme);
  }, [theme]);
  const card = new URLSearchParams(window.location.search).get("card");
  return <LocaleProvider>
    {card ? <PublicCard username={card} /> : <SessionRoot theme={theme} onThemeChange={setTheme} />}
  </LocaleProvider>;
}
function SessionRoot({ theme, onThemeChange }) {
  const installApp = useInstallApp();
  useEffect(()=>{
    const update=e=>{ if(e.key==="datatree_token" || e.key===null) window.location.reload(); };
    window.addEventListener("storage",update);
    return ()=>window.removeEventListener("storage",update);
  },[]);
  const [user, setUser] = useState(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [attempt, setAttempt] = useState(0);
  const [sessionMessage, setSessionMessage] = useState("");
  const online = useSyncExternalStore(subscribeToNetwork, browserIsOnline);
  const retryOnReconnect = useRef(false);
  useEffect(() => {
    if (online && retryOnReconnect.current) {
      retryOnReconnect.current = false;
      setAttempt((value) => value + 1);
    }
  }, [online]);
  useEffect(() => {
    const expired = (event) => {
      retryOnReconnect.current = false;
      setUser(null);
      setSessionMessage(event.detail || "");
      setError("");
      setLoading(false);
    };
    window.addEventListener("datatree-session-expired", expired);
    return () =>
      window.removeEventListener("datatree-session-expired", expired);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const knownSession = token();
    retryOnReconnect.current = false;
    setLoading(true);
    setError("");
    if (!knownSession) {
      setLoading(false);
      return () => controller.abort();
    }
    if (!browserIsOnline()) {
      retryOnReconnect.current = true;
      setError("Sem conexão. O DataTree tenta abrir sua sessão quando a internet voltar.");
      setLoading(false);
      return () => controller.abort();
    }
    api("/me", {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted && token() === knownSession) setUser(data);
      })
      .catch((e) => {
        if (controller.signal.aborted || token() !== knownSession || e.status === 401) return;
        retryOnReconnect.current = e instanceof TypeError || !browserIsOnline();
        setError(!browserIsOnline()
          ? "Sem conexão. O DataTree tenta abrir sua sessão quando a internet voltar."
          : e instanceof TypeError ? "Não foi possível conectar ao DataTree." : e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [attempt]);
  if (loading)
    return (
      <div className="loading-screen">
        <img src={logo} alt="DataTree" />
        <span>Carregando DataTree…</span>
      </div>
    );
  if (error)
    return (
      <div className="loading-screen">
        <p role="alert">{error}</p>
        <button className="primary" disabled={!online} onClick={() => setAttempt((n) => n + 1)}>
          Tentar novamente
        </button>
      </div>
    );
  return user ? (
    <App key={user.id} user={user} onUser={setUser} onLogout={() => setUser(null)} theme={theme} onThemeChange={onThemeChange} installApp={installApp} />
  ) : (
    <Auth onLogin={setUser} initialError={sessionMessage} profileLink={!!sharedProfileUsername()} />
  );
}
function SharedPost({ postId, user, onFlash, onOpenProfile, openComments = false, targetCommentId, targetCommentLabel }) {
  const [post, setPost] = useState(null),
    [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    api(`/posts/${encodeURIComponent(postId)}`, {
      signal: controller.signal,
    })
      .then(setPost)
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [postId]);
  return (
    <>
      <PageTitle kicker="REDE" title="Publicação" />
      {error ? (
        <div className="empty" role="alert">{error}</div>
      ) : post ? (
        <Post
          post={post}
          currentUserId={user.id}
          onFlash={onFlash}
          onOpenProfile={onOpenProfile}
          openComments={openComments}
          targetCommentId={targetCommentId}
          targetCommentLabel={targetCommentLabel}
          onDelete={() => {
            setPost(null);
            setError("Publicação excluída.");
          }}
        />
      ) : (
        <div className="empty">Carregando publicação…</div>
      )}
    </>
  );
}
export { Root, Messages, Post, EditFile, ProtectedImage, MapView, Files, Videos, ProtectedVideo, Moderation };
const root = document.getElementById("root");
if (root) createRoot(root).render(<Root />);

if (import.meta.env?.PROD && !window.Capacitor?.isNativePlatform?.() && window.isSecureContext && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch((error) => {
    console.warn("O modo offline não pôde ser ativado:", error.message);
  });
}
