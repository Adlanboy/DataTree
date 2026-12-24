import { requestNotice, StatusLabel, useLanguage } from "../Locale.jsx";
import React, { useEffect, useRef, useState } from "react";
import { api, downloadFile } from "../api.js";
import { TitleBadge } from "../Moderation.jsx";
import { croppedAvatar, isUploadedAvatar } from "../avatar-image.js";
import ProfileShare from "../ProfileShare.jsx";
import NetworkStats from "../ProfileNetwork.jsx";
import { feedMutePath } from "../FeedMutes.jsx";
import { Cover, Resume, ResumeFields, VisibilityFields, FollowRequests, Proof, prepareProfilePhoto } from "../ProfileIdentity.jsx";
import { browserArea } from "../Nearby.jsx";
import { fmtSize, Avatar, PageTitle, Modal } from "./Shared.jsx";
import { Post } from "./Feed.jsx";

function PublicProfile({
  person,
  currentUser,
  onMessage,
  onFlash,
  onOpenProfile,
  onFollowChange,
  linked = false,
}) {
  const { t } = useLanguage();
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
      onFlash(change.feedMuted ? t("Perfil silenciado só no teu Feed.") : t("Perfil removido da lista de silenciados no Feed."));
    } catch (reason) {
      onFlash(requestNotice(reason));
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
          setError(e.status === 404 && linked ? <StatusLabel label="Perfil não encontrado ou privado." /> : requestNotice(e));
          if (!linked) onFlash(requestNotice(e));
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
        setError(<StatusLabel label="Você deixou de seguir o perfil privado." />);
        onFollowChange?.(false);
        return;
      }
      setFollowing(d.following);
      setProfile((value) => ({ ...d.user, feedMuted: value.feedMuted }));
      onFollowChange?.(d.following);
      await refreshFiles();
    } catch (e) {
      onFlash(requestNotice(e));
    } finally {
      setFollowingBusy(false);
    }
  };
  if (linked && loading && !error) return <div className="empty" role="status">{t("Abrindo perfil compartilhado…")}</div>;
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
          <button className="secondary profile-link-share" onClick={() => setSharing(true)}>{t("Compartilhar perfil")}</button>}
        {!loading && profile.id && profile.id !== currentUser.id && (
          <button className="secondary" onClick={() => onMessage(profile)}>
            {t("Enviar mensagem")}
          </button>
        )}
        {!loading && profile.id && profile.id !== currentUser.id && (
          <button
            className={following ? "secondary" : "primary"}
            disabled={followingBusy}
            onClick={toggleFollow}
          >
            {following ? t("Deixar de seguir") : t("Seguir")}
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
          <p>{profile.bio || t("Este usuário ainda não adicionou uma bio.")}</p>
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
          {profile.feedMuted ? t("Voltar a mostrar no Feed") : t("Silenciar no Feed")}
        </button>
      )}
      {loading ? (
        <div className="empty">{t("Carregando perfil…")}</div>
      ) : (
        <>
          <h2 className="subsection-title">{t("Publicações")}</h2>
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
              <div className="empty">{t("Nenhuma publicação pública.")}</div>
            )}
          </div>
          <h2 className="subsection-title">{t("Arquivos compartilhados")}</h2>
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
                    {f.description || f.folder || t("Arquivo compartilhado")}
                  </small>
                </div>
                <button
                  aria-label={t("Baixar arquivo") + " · " + f.name}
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
                {t("Nenhum arquivo compartilhado com você.")}
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}

function Profile({ user, onUser, onFlash, onOpenProfile, onOpenCard }) {
  const { t } = useLanguage();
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
  const areaRequest = useRef(null);
  const cancelArea = () => {
    areaRequest.current?.abort();
    areaRequest.current = null;
    setLocating(false);
  };
  useEffect(() => {
    setLocating(false);
    window.addEventListener("pagehide",cancelArea);
    return () => {
      window.removeEventListener("pagehide",cancelArea);
      areaRequest.current?.abort();
      areaRequest.current = null;
    };
  }, [user.id, user.identity?.location?.age, editing]);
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
      onFlash(post.pinned ? t("Destaque atualizado.") : t("Publicação fixada no perfil."));
    } catch (error) {
      if (!controller.signal.aborted) onFlash(requestNotice(error));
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
        if (active) onFlash(requestNotice(e));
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
      setSaveError(<StatusLabel label={error.message || "Não foi possível ler a foto."} />);
    } finally {
      setConverting(false);
    }
  };
  const pickArea = async () => {
    if (areaRequest.current || user.identity?.location?.age === "minor") return;
    const controller = new AbortController();
    areaRequest.current = controller;
    setSaveError("");
    setLocating(true);
    try {
      const region = await browserArea(undefined,controller.signal);
      if (controller.signal.aborted) return;
      setForm((current) => ({ ...current, ...region }));
    } catch (failure) {
      if (!controller.signal.aborted) setSaveError(<StatusLabel label={failure.message} />);
    } finally {
      if (areaRequest.current === controller) cancelArea();
    }
  };
  const save = async () => {
    if (saving || converting || locating) return;
    setSaveError("");
    if (form.showOnMap && (form.latitude == null || form.longitude == null)) {
      setSaveError(<StatusLabel label="Informe latitude e longitude para aparecer no mapa." />);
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
      onFlash(t("Perfil atualizado."));
    } catch (e) {
      setSaveError(requestNotice(e));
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
          <p>{user.bio || t("Adicione uma bio ao editar o perfil.")}</p>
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
          {t("Editar perfil")}
        </button>
      </div>
      <Resume profile={user} />
      <NetworkStats Modal={Modal} Avatar={Avatar} profile={user} postCount={posts.length} onOpenProfile={onOpenProfile} />
      <div className="profile-link-actions">
        {user.publicProfile && <button className="secondary profile-link-share" onClick={() => setSharing(true)}>{t("Compartilhar perfil")}</button>}
        <button className="secondary profile-card-shortcut" onClick={onOpenCard}>{t("Editar meu cartão de links")}</button>
      </div>
      {sharing && user.publicProfile && <ProfileShare username={user.username} Modal={Modal} onClose={() => setSharing(false)} />}
      <FollowRequests user={user} onUser={onUser} />
      <Proof user={user} onUser={onUser} />
      {editing && (
        <Modal title={t("Personalizar perfil")} className="profile-editor" busy={saving || converting || locating} onClose={() => setEditing(false)}>
          <form onSubmit={(e) => { e.preventDefault(); save(); }}>
            <div className="profile-editor-preview">
              <Avatar user={form} large previewSource={photo} />
              <div>
                <strong>{form.name || user.name}</strong>
                <span>@{user.username}</span>
              </div>
            </div>
            <fieldset disabled={saving || converting}>
              <legend>{t("Foto de perfil")}</legend>
              <div className="profile-editor-fields">
                <label className="profile-editor-wide">
                  {t("Escolher foto do dispositivo")}
                  <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={pickPhoto} />
                </label>
                <label className="profile-editor-wide">
                  {t("Ou usar um link")}
                  <input value={isUploadedAvatar(form.avatarUrl) ? "" : form.avatarUrl || ""}
                    placeholder="https://"
                    onChange={(e) => { setPhoto(""); setForm({ ...form, avatarUrl: e.target.value }); }} />
                </label>
                {(photo || form.avatarUrl) && <button className="secondary" type="button"
                  onClick={() => { setPhoto(""); setForm({ ...form, avatarUrl: "" }); }}>{t("Remover foto")}</button>}
                <small className="profile-editor-wide">{t("A foto pode aparecer junto às suas interações. A imagem escolhida é recortada ao centro. GIF animado de até 256 KB, 600 × 600 e 60 quadros.")}</small>
                <label className="profile-editor-wide">{t("Foto de capa")}
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => pickPhoto(e,true)} />
                </label>
                {cover && <img className="identity-cover-preview profile-editor-wide" src={cover} alt={t("Prévia da capa")} />}
                {(cover || (cover === undefined && user.identity?.cover)) &&
                  <button className="secondary" type="button" onClick={() => setCover(null)}>{t("Remover capa")}</button>}
              </div>
            </fieldset>
            <fieldset disabled={saving}>
              <legend>{t("Sobre você")}</legend>
              <div className="profile-editor-fields">
                {[
                  ["name", t("Nome")],
                  ["role", t("Profissão")],
                  ["city", t("Cidade")],
                  ["website", t("Site")],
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
              <legend>{t("Privacidade e localização")}</legend>
              <div className="profile-editor-fields">
                {[
                  ["publicProfile", t("Perfil público")],
                  ["showOnMap", t("Mostrar no mapa")],
                ].map(([key, label]) => (
                  <label className="check" key={key}>
                    <input
                      type="checkbox"
                      checked={Boolean(form[key])}
                      disabled={form.identity?.location?.age === "minor" || (key === "showOnMap" && !form.publicProfile)}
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
                <p className="profile-editor-wide privacy-note">{t("Salvamos a região arredondada a 0,05°. A descoberta usa faixas de distância por padrão. Desmarque “Mostrar no mapa” para sair ou limpe a localização para apagá-la.")}</p>
                <button type="button" className="secondary" onClick={pickArea}>{locating ? t("Obtendo região…") : t("Preencher região do aparelho")}</button>
                {(form.latitude != null || form.longitude != null) && <button type="button" className="secondary"
                  onClick={() => setForm((prev) => ({ ...prev, latitude: null, longitude: null, showOnMap: false }))}>{t("Limpar localização")}</button>}
                </>}
              </div>
            </fieldset>
            {locating && <button type="button" className="secondary" onClick={cancelArea}>{t("Cancelar localização")}</button>}
            {saveError && <div className="error" role="alert">{saveError}</div>}
            <div className="profile-editor-actions">
              <button type="button" className="secondary" disabled={saving || locating} onClick={() => setEditing(false)}>{t("Cancelar")}</button>
              <button type="submit" className="primary" disabled={saving || converting || locating}>
                {converting ? t("Preparando foto…") : saving ? t("Salvando…") : t("Salvar perfil")}
              </button>
            </div>
          </form>
        </Modal>
      )}
      <h2 className="subsection-title">{t("Minhas publicações")}</h2>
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

export { PublicProfile, Profile };
