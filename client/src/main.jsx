import { LocaleProvider, requestNotice, StatusLabel, useLanguage } from "./Locale.jsx";
import { PullRefresh, SwipeNavigation } from "./Gestures.jsx";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
import logo from "./logo.jpeg";
import { api, request, token } from "./api.js";
import Moderation from "./Moderation.jsx";
import Videos, { ProtectedVideo } from "./Videos.jsx";
import { CardEditor, PublicCard } from "./Cards.jsx";
import SavedPosts from "./SavedPosts.jsx";
import Search from "./Search.jsx";
import { createChatSession } from "./chat-session.js";
import { createCommentSession } from "./comment-session.js";
import { sharedProfileUsername } from "./ProfileShare.jsx";
import FirstSteps, { showFirstSteps, hideFirstSteps } from "./FirstSteps.jsx";
import { sharedCommentId } from "./CommentShare.jsx";
import { useFeedComposer } from "./PostDraft.jsx";
import MapView from "./Nearby.jsx";
import { defaultLibraryFilters } from "./LibraryTools.jsx";
import { startLiveEvents, refreshOnEvents } from "./live.js";
import { useInstallApp } from "./InstallApp.jsx";
import { useAppearance, Glyph, RecentSearches } from "./Preferences.jsx";
import { Loading, browserIsOnline, subscribeToNetwork, ProtectedImage, Avatar, Modal } from "./pages/Shared.jsx";
import { CommentDraftContext, Feed, Post, SharedPost } from "./pages/Feed.jsx";
import { Explore } from "./pages/Discover.jsx";
import { Files, EditFile } from "./pages/Library.jsx";
import { Messages } from "./pages/Messages.jsx";
import { PublicProfile, Profile } from "./pages/Profile.jsx";
import { Settings } from "./pages/Settings.jsx";
import { Notifications } from "./pages/Notifications.jsx";
import { Auth } from "./pages/Account.jsx";

function ModuleUnavailable() {
  const {t}=useLanguage();
  return <section className="card">
    <p role="alert">{t("Não foi possível abrir esta área. Verifique a conexão e salve os rascunhos antes de recarregar.")}</p>
    <button className="secondary" type="button" onClick={()=>window.location.reload()}>{t("Recarregar o DataTree")}</button>
  </section>;
}

// A failed chunk stays rejected in the browser module map. Keep other tabs usable
// and let the user reload the current deployment explicitly.
const unavailable=()=>({default:ModuleUnavailable});
const Spaces = React.lazy(() => import("./Spaces.jsx").catch(unavailable));

const Assistant = React.lazy(() => import("./Assistant.jsx").catch(unavailable));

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
  const feedComposer = useFeedComposer(tab === "feed", flash, user.identity?.location?.age === "minor");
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
  // Keep private names, message text and search queries out of browser history.
  const section = t(nav.find(([id]) => tab === id)?.[2] ?? ({
    settings: "Configurações", notifications: "Notificações", "notification-chat": "Mensagens",
    search: "Pesquisar no DataTree", "search-profile": "Perfil", "shared-profile": "Perfil",
    "notification-profile": "Perfil", "shared-post": "Publicação", "search-post": "Publicação",
    "notification-post": "Publicação",
  }[tab] || "DataTree"));
  useEffect(() => {
    const initial = document.title;
    document.title = section === "DataTree" ? section : section + " · DataTree";
    return () => { document.title = initial; };
  }, [section]);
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
        <SwipeNavigation aria-label={t("Navegação principal")} disabled={moreOpen}>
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
        </SwipeNavigation>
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
        <div id="datatree-content" role="region" aria-label={section} className="page" ref={page} tabIndex={-1}>
          <PullRefresh target={page} section={tab}
            enabled={online && !moreOpen && ["feed", "files", "notifications"].includes(tab)}
            onRefresh={() => {
              if (tab === "notifications") void loadNotifications().catch((error) => flash(error.message));
              else setRefresh((value) => value + 1);
            }} />
          <div className="offline-notice" role="status">
            {!online && <>{t("Sem conexão. Continue escrevendo e envie quando a internet voltar.")}</>}
          </div>
          <div role="status" aria-atomic="true">{notice && <div className="notice">{notice}</div>}</div>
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
                <PublicProfile key={profileFromLink} linked person={{ username: profileFromLink, name: t("Perfil compartilhado") }}
                  currentUser={user} onOpenProfile={openProfile} onMessage={startMessage}
                  onFollowChange={relationshipChanged} onFlash={flash} />
              ) : (
                <div className="empty" role="alert">{t("Esse link de perfil não é válido.")}</div>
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
  const { t } = useLanguage();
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
      setError(<StatusLabel label="Sem conexão. O DataTree tenta abrir sua sessão quando a internet voltar." />);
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
          ? <StatusLabel label="Sem conexão. O DataTree tenta abrir sua sessão quando a internet voltar." />
          : requestNotice(e));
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
        <span>{t("Carregando DataTree…")}</span>
      </div>
    );
  if (error)
    return (
      <div className="loading-screen">
        <p role="alert">{error}</p>
        <button className="primary" disabled={!online} onClick={() => setAttempt((n) => n + 1)}>
          {t("Tentar novamente")}
        </button>
      </div>
    );
  return user ? (
    <App key={user.id} user={user} onUser={setUser} onLogout={() => setUser(null)} theme={theme} onThemeChange={onThemeChange} installApp={installApp} />
  ) : (
    <Auth onLogin={setUser} initialError={sessionMessage} profileLink={!!sharedProfileUsername()} />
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
