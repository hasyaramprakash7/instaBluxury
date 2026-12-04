import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, setToken, getToken, eventsUrl } from "./api";

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

// ---------- Post state bus: keeps every copy of a post (feed, modal, grid) in sync ----------
const postBus = new EventTarget();
export const patchPost = (id, patch) => postBus.dispatchEvent(new CustomEvent("p", { detail: { id, patch } }));
export function usePost(initial) {
  const [post, setPost] = useState(initial);
  useEffect(() => setPost(initial), [initial]);
  useEffect(() => {
    if (!initial) return;
    const h = (e) => {
      if (e.detail.id === initial.id) setPost((p) => ({ ...p, ...(typeof e.detail.patch === "function" ? e.detail.patch(p) : e.detail.patch) }));
    };
    postBus.addEventListener("p", h);
    return () => postBus.removeEventListener("p", h);
  }, [initial]);
  return [post, setPost];
}

// ---------- Live events (SSE) ----------
const liveBus = new EventTarget();
export function useLive(kinds, handler) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const list = [].concat(kinds);
    const h = (e) => list.includes(e.detail.kind) && ref.current(e.detail.data, e.detail.kind);
    liveBus.addEventListener("ev", h);
    return () => liveBus.removeEventListener("ev", h);
  }, [String(kinds)]);
}

const readPath = () => window.location.pathname + window.location.search;

export function AppProvider({ children }) {
  const [me, setMe] = useState(null);
  const [booted, setBooted] = useState(false);
  const [path, setPath] = useState(readPath);
  // White theme only (royal green + gold); dark mode was removed by request
  const theme = "light";
  const setTheme = () => {};
  const [toastMsg, setToastMsg] = useState(null);
  const [modal, setModal] = useState(null); // { type, ...props }
  const [viewer, setViewer] = useState(null); // full-screen reel-style viewer layer { items, index, title, more }
  const [installEvt, setInstallEvt] = useState(null);
  const pendingRef = useRef(null);
  const toastTimer = useRef();

  useEffect(() => {
    document.documentElement.dataset.theme = "light";
    localStorage.removeItem("bl_theme");
  }, []);

  const toast = useCallback((msg) => {
    setToastMsg(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(null), 2800);
  }, []);

  const go = useCallback((to, { replace = false } = {}) => {
    if (to === readPath()) return;
    window.history[replace || window.history.state?.v ? "replaceState" : "pushState"]({}, "", to);
    setPath(readPath());
    setModal(null);
    setViewer(null);
    window.scrollTo(0, 0);
  }, []);
  const back = useCallback(() => (window.history.length > 1 ? window.history.back() : go("/")), [go]);

  useEffect(() => {
    const h = () => {
      setPath(readPath());
      setModal(null);
      setViewer(window.history.state?.v ? (v) => v : null);
    };
    window.addEventListener("popstate", h);
    return () => window.removeEventListener("popstate", h);
  }, []);

  const refreshMe = useCallback(async () => {
    if (!getToken()) {
      setMe(null);
      return null;
    }
    try {
      const u = await api("/auth/me");
      setMe(u);
      return u;
    } catch (e) {
      if (e.status === 401) {
        setToken("");
        setMe(null);
      }
      return null;
    }
  }, []);

  useEffect(() => {
    refreshMe().finally(() => setBooted(true));
  }, [refreshMe]);

  // Call signaling socket lives as long as someone is signed in
  const meId = me?.id;
  useEffect(() => {
    if (!meId) return;
    let off = false;
    import("./calls").then((m) => { if (!off) m.connectCalls(); });
    return () => { off = true; import("./calls").then((m) => m.disconnectCalls()); };
  }, [meId]);

  // PWA install prompt
  useEffect(() => {
    const h = (e) => {
      e.preventDefault();
      setInstallEvt(e);
    };
    window.addEventListener("beforeinstallprompt", h);
    return () => window.removeEventListener("beforeinstallprompt", h);
  }, []);
  const isStandalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const install = useCallback(async () => {
    if (installEvt) {
      installEvt.prompt();
      await installEvt.userChoice.catch(() => {});
      setInstallEvt(null);
    } else {
      setModal({ type: "install" });
    }
  }, [installEvt]);

  // SSE connection, re-established when the session changes
  useEffect(() => {
    let es;
    let stop = false;
    let retry;
    const connect = () => {
      if (stop) return;
      es = new EventSource(eventsUrl());
      for (const k of ["sync", "like", "comment", "message", "notify", "follow"]) {
        es.addEventListener(k, (ev) => {
          let data = {};
          try {
            data = JSON.parse(ev.data);
          } catch {}
          liveBus.dispatchEvent(new CustomEvent("ev", { detail: { kind: k, data } }));
          if (k === "like" && data.post_id) patchPost(data.post_id, { like_count: data.like_count });
        });
      }
      es.onerror = () => {
        es.close();
        retry = setTimeout(connect, 3000);
      };
    };
    connect();
    return () => {
      stop = true;
      clearTimeout(retry);
      es && es.close();
    };
  }, [me?.id]);

  // Keep unread badges fresh
  useLive(["notify", "message"], () => refreshMe());

  const login = useCallback(
    (token, user) => {
      setToken(token);
      setMe(user);
      setModal(null);
      const fn = pendingRef.current;
      pendingRef.current = null;
      if (fn) setTimeout(fn, 30);
    },
    []
  );

  const logout = useCallback(async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    setToken("");
    setMe(null);
    go("/");
  }, [go]);

  const requireAuth = useCallback(
    (fn) => {
      if (me) return fn();
      pendingRef.current = fn;
      setModal({ type: "auth" });
    },
    [me]
  );

  const open = useCallback((type, props = {}) => setModal({ type, ...props }), []);
  const close = useCallback(() => setModal(null), []);
  // The viewer gets its own history entry so the phone's back button closes it
  const openViewer = useCallback((props) => {
    if (!window.history.state?.v) window.history.pushState({ v: 1 }, "", window.location.href);
    setViewer(props);
  }, []);
  const closeViewer = useCallback(() => {
    if (window.history.state?.v) window.history.back();
    else setViewer(null);
  }, []);

  const value = useMemo(
    () => ({
      me, setMe, refreshMe, booted, path, go, back, theme, setTheme, toast, toastMsg, modal, open, close, viewer, openViewer, closeViewer,
      login, logout, requireAuth, install, canInstall: !!installEvt, isStandalone,
    }),
    [me, refreshMe, booted, path, go, back, theme, toast, toastMsg, modal, open, close, viewer, openViewer, closeViewer, login, logout, requireAuth, install, installEvt, isStandalone]
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// ---------- Shared post actions ----------
export function usePostActions() {
  const { requireAuth, toast } = useApp();
  const like = (p, force) =>
    requireAuth(async () => {
      if (force && p.liked) return;
      const liked = !p.liked;
      patchPost(p.id, { liked, like_count: Math.max(0, (p.like_count || 0) + (liked ? 1 : -1)) });
      try {
        const r = await api(`/posts/${p.id}/like`, { method: "POST" });
        patchPost(p.id, { liked: r.liked, like_count: r.like_count });
      } catch (e) {
        patchPost(p.id, { liked: p.liked, like_count: p.like_count });
        toast(e.message);
      }
    });
  const save = (p) =>
    requireAuth(async () => {
      patchPost(p.id, { saved: !p.saved });
      try {
        const r = await api(`/posts/${p.id}/save`, { method: "POST", body: {} });
        patchPost(p.id, { saved: r.saved });
        if (r.saved) toast("Saved to your collection");
      } catch (e) {
        patchPost(p.id, { saved: p.saved });
        toast(e.message);
      }
    });
  return { like, save };
}
