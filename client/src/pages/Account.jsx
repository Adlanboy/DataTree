import { LanguagePicker, requestNotice, useLanguage } from "../Locale.jsx";
import React, { useEffect, useState } from "react";
import logo from "../logo.jpeg";
import { api } from "../api.js";
import { LoginHelp } from "../Security.jsx";
import { AccountList } from "../Preferences.jsx";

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
      setError(requestNotice(err));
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

export { Auth };
