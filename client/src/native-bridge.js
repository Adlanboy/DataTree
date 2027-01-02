import { english } from "./english.js";

// Capacitor injects the plugin registry only in the packaged Android WebView.
export function plugins() {
  const bridge = globalThis.window?.Capacitor;
  return bridge?.isNativePlatform?.() ? bridge.Plugins : undefined;
}

export function nativeLink(raw, origin) {
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (url.origin !== origin || url.protocol !== "https:" || url.username || url.password ||
      url.hash || url.pathname !== "/") return null;
  const params = url.searchParams;
  const entry = [...params.keys()][0];
  if (!["profile", "card", "post", "space"].includes(entry)) return null;
  if (entry === "space") {
    if (params.size !== 1 || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(params.get(entry))) return null;
  } else if (entry !== "post") {
    if (params.size !== 1 || !/^[a-zA-Z0-9._-]{3,30}$/.test(params.get(entry))) return null;
  } else {
    const valid = (key) => /^[a-zA-Z0-9_-]{1,100}$/.test(params.get(key) || "");
    if (!valid("post") || (params.size !== 1 &&
        !(params.size === 2 && params.has("comment") && valid("comment")))) return null;
  }
  return "/" + url.search;
}

const hapticsKey = "datatree_android_haptics";
let temporaryPreference;
export const hapticsSaved = () => temporaryPreference === undefined;

export function hapticsEnabled() {
  if (temporaryPreference !== undefined) return temporaryPreference;
  try { return localStorage.getItem(hapticsKey) !== "off"; }
  catch { return false; }
}

export function saveHaptics(enabled) {
  try {
    localStorage.setItem(hapticsKey, enabled ? "on" : "off");
    temporaryPreference = undefined;
    return true;
  } catch {
    // A failed write must not prevent a user from silencing this session.
    temporaryPreference = enabled;
    return false;
  }
}

const motionQuery = () => window.matchMedia?.("(prefers-reduced-motion: reduce)");
export const reducedMotion = () => !!motionQuery()?.matches;
export function watchMotion(notify) {
  const query = motionQuery();
  query?.addEventListener?.("change", notify);
  return () => query?.removeEventListener?.("change", notify);
}

export async function lightImpact() {
  const haptics = plugins()?.Haptics;
  if (!haptics?.impact || !hapticsEnabled() || reducedMotion()) return false;
  try {
    await haptics.impact({ style: "LIGHT" });
    return true;
  } catch { return false; }
}

export function bootNative() {
  const native = plugins();
  if (!native?.App) return;
  const open = ({ url } = {}) => {
    const path = nativeLink(url, location.origin);
    if (path && path !== location.pathname + location.search) location.replace(path);
  };
  native.App.addListener("appUrlOpen", open);
  native.App.getLaunchUrl().then(open).catch(() => {});
  native.App.addListener("backButton", ({ canGoBack }) => {
    const dialog = [...document.querySelectorAll('[role="dialog"]')].at(-1);
    if (dialog) {
      dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      return;
    }
    if (!window.dispatchEvent(new Event("datatree-back", { cancelable: true }))) return;
    if (canGoBack) history.back();
    else native.App.minimizeApp().catch(() => {});
  });
  native.App.addListener("appStateChange", () => {
    // Use live.js's existing foreground-only stream and resync mechanism.
    document.dispatchEvent(new Event("visibilitychange"));
  });
  native.PushNotifications?.addListener("pushNotificationActionPerformed", () => {
    sessionStorage.setItem("datatree-notice", "pending");
    window.dispatchEvent(new Event("datatree-notifications"));
  });
  if (!navigator.share && native.Share) {
    navigator.share = async ({ title, text, url }) => {
      const t = label => document.documentElement.lang==="en" ? english[label] ?? label : label;
      if (url) {
        let link;
        try { link = new URL(url); } catch { /* report invalid links in the active language */ }
        if (!link || link.origin !== window.location.origin || link.protocol!=="https:" || link.username || link.password)
          throw new Error(t("Link inválido."));
      }
      return native.Share.share({ title, text, url, dialogTitle: t("Compartilhar pelo DataTree") });
    };
  }
  document.addEventListener("click", (event) => {
    if (event.isTrusted && event.target.closest?.("nav button, .primary") &&
        !event.target.closest("[data-haptic-controls]")) void lightImpact();
  });
}

export async function saveDocument(documents, response, name, signal) {
  const reader = response.body.getReader();
  let opened = false;
  // Aborting must wake a pending read even if the source stalls indefinitely.
  const cancelRead = () => { void reader.cancel().catch(() => {}); };
  signal?.addEventListener("abort", cancelRead, { once:true });
  try {
    signal?.throwIfAborted();
    await documents.create({ name });
    opened = true;
    for (;;) {
      signal?.throwIfAborted();
      const { value, done } = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      // Bound bridge messages and memory usage, independently of the file size.
      for (let offset = 0; offset < value.length; offset += 16384) {
        signal?.throwIfAborted();
        await documents.append({ chunk: btoa(String.fromCharCode(...value.subarray(offset, offset + 16384))) });
      }
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    if (error.code !== "CANCEL") throw error;
  } finally {
    signal?.removeEventListener("abort", cancelRead);
    reader.releaseLock();
    if (opened) await documents.finish();
  }
}
