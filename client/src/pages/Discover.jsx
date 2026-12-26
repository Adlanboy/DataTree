import { useLanguage } from "../Locale.jsx";
import React, { useEffect, useState } from "react";
import { api } from "../api.js";
import { TitleBadge } from "../Moderation.jsx";
import { Avatar, PageTitle } from "./Shared.jsx";

function Explore({
  query,
  onFlash,
  onOpenProfile,
  currentUserId,
  onFollowChange,
}) {
  const { t } = useLanguage();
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
        <h2 className="eyebrow">{t("Pessoas")}</h2>
      </div>
      {loading ? (
        <div className="empty">{t("Buscando…")}</div>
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
            <div className="empty">{t("Nenhuma pessoa encontrada.")}</div>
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
      <p>{user.bio || t("Sem bio.")}</p>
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

export { Explore };
