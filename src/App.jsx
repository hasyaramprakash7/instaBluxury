import React, { useEffect, useState, lazy, Suspense } from "react";
import { AppProvider, useApp } from "./lib/store";
import { api } from "./lib/api";
import * as I from "./components/Icons";
import { Avatar, Spinner, UserListModal, MenuSheet } from "./components/ui";
import PostDetail, { CommentsPanel } from "./components/PostDetail";
import PostCard from "./components/PostCard";
import { ShareSheet, PostMenu, EditPostModal, CollectionsModal, ReportModal, InsightsModal, InstallModal, ProfileMenu } from "./components/Sheets";
import { StoryViewer } from "./components/Stories";
import { AuthModal, AuthPage } from "./components/Auth";
import Home from "./pages/Home";
import Explore, { SearchResults, TagPage, PlacePage, PeoplePage } from "./pages/Explore";
import Profile, { NewHighlightModal } from "./pages/Profile";
import Notifications from "./pages/Notifications";

const Reels = lazy(() => import("./pages/Reels"));
const ReelViewer = lazy(() => import("./pages/Reels").then((m) => ({ default: m.ReelViewer })));
const AudioPage = lazy(() => import("./components/Sound").then((m) => ({ default: m.AudioPage })));
import { ProductsSheet } from "./components/Sound";
const Direct = lazy(() => import("./pages/Direct"));
const CreateModal = lazy(() => import("./components/CreateModal"));
const AdsManager = lazy(() => import("./pages/Ads"));
const BoostFlow = lazy(() => import("./pages/Ads").then((m) => ({ default: m.BoostFlow })));
const Admin = lazy(() => import("./pages/Admin"));
const Settings = lazy(() => import("./pages/Settings"));
const Insights = lazy(() => import("./pages/Settings").then((m) => ({ default: m.Insights })));

const RESERVED = new Set(["explore", "reels", "reel", "direct", "notifications", "p", "ads", "admin", "insights", "settings", "accounts", "login", "signup", "api", "audio"]);

function parse(path) {
  const [p, qs] = path.split("?");
  const seg = p.split("/").filter(Boolean).map(decodeURIComponent);
  const q = new URLSearchParams(qs || "");
  const [a, b, c] = seg;
  if (!a) return { name: "home" };
  if (a === "explore") {
    if (b === "tags" && c) return { name: "tag", tag: c };
    if (b === "locations" && c) return { name: "place", place: c };
    if (b === "people") return { name: "people" };
    return { name: "explore" };
  }
  if (a === "reels") return { name: "reels" };
  if (a === "reel" && b) return { name: "reels", id: b };
  if (a === "audio" && b) return { name: "audio", id: b };
  if (a === "direct") {
    if (b === "t" && c) return { name: "direct", thread: c, auth: true };
    if (b === "new") return { name: "direct", newTo: q.get("to"), auth: true };
    return { name: "direct", auth: true };
  }
  if (a === "notifications") return { name: "notifications", auth: true };
  if (a === "p" && b) return { name: "post", id: b };
  if (a === "ads") return b === "boost" ? { name: "boost", id: c, auth: true } : { name: "ads", auth: true };
  if (a === "admin") return { name: "admin", auth: true };
  if (a === "insights") return { name: "insights", auth: true };
  if (a === "settings") return { name: "settings", section: b, auth: true };
  if (a === "accounts") return { name: "settings", section: "edit", auth: true };
  if (a === "login") return { name: "login" };
  if (a === "signup") return { name: "signup" };
  if (!RESERVED.has(a)) return { name: "profile", username: a, tab: ["reels", "saved", "tagged", "archive"].includes(b) ? b : "posts" };
  return { name: "404" };
}

function PostPage({ id }) {
  const [post, setPost] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    api(`/posts/${id}`).then(setPost).catch((e) => setErr(e.message));
  }, [id]);
  if (err) return <div className="page" style={{ textAlign: "center" }}><h2>Sorry, this page isn't available.</h2><p className="muted">{err}</p></div>;
  if (!post) return <Spinner />;
  return (
    <div className="page" style={{ maxWidth: 520 }}>
      <PostCard post={post} />
      <div className="card" style={{ display: "flex", flexDirection: "column", maxHeight: 600 }}>
        <CommentsPanel post={post} />
      </div>
    </div>
  );
}

function Sidebar({ route, drawer, setDrawer }) {
  const { me, go, open, requireAuth, theme, setTheme, logout, install } = useApp();
  const [more, setMore] = useState(false);
  const narrow = !!drawer || route.name === "direct";
  const Item = ({ on, icon, label, onClick, badge, dot }) => (
    <button className={"nav-item" + (on ? " on" : "")} onClick={onClick} aria-label={label}>
      <span className="nav-ic">{icon}{badge > 0 && <span className="badge">{badge > 9 ? "9+" : badge}</span>}{dot && <span className="dot-badge" />}</span>
      <span className="nav-label">{label}</span>
    </button>
  );
  const nav = (to) => () => {
    setDrawer(null);
    go(to);
  };
  return (
    <aside className={"side" + (narrow ? " narrow" : "")}>
      <div className="logo" onClick={nav("/")}>
        <I.Wordmark size={34} />
        <span className="logo-mark"><I.LogoMark size={30} /></span>
      </div>
      <nav className="nav">
        <Item on={route.name === "home" && !drawer} icon={<I.Home on={route.name === "home" && !drawer} />} label="Home" onClick={nav("/")} />
        <Item on={drawer === "search"} icon={<I.Search on={drawer === "search"} />} label="Search" onClick={() => setDrawer(drawer === "search" ? null : "search")} />
        <Item on={route.name === "explore" && !drawer} icon={<I.Explore on={route.name === "explore" && !drawer} />} label="Explore" onClick={nav("/explore")} />
        <Item on={route.name === "reels" && !drawer} icon={<I.Reels on={route.name === "reels" && !drawer} />} label="Reels" onClick={nav("/reels")} />
        <Item on={route.name === "direct" && !drawer} icon={<I.Messenger on={route.name === "direct" && !drawer} />} label="Messages" badge={me?.unread_messages} onClick={() => requireAuth(nav("/direct/inbox"))} />
        <Item on={drawer === "notifications"} icon={<I.Heart on={drawer === "notifications"} />} label="Notifications" dot={me?.unread_notifications > 0 || me?.pending_requests > 0} onClick={() => requireAuth(() => setDrawer(drawer === "notifications" ? null : "notifications"))} />
        <Item icon={<I.Plus />} label="Create" onClick={() => requireAuth(() => open("create", { kind: "post" }))} />
        <Item on={route.name === "ads" || route.name === "boost"} icon={<I.Megaphone />} label="Ad tools" onClick={() => requireAuth(nav("/ads"))} />
        {me?.is_admin && <Item on={route.name === "admin"} icon={<I.Shield />} label="Admin" onClick={nav("/admin")} />}
        <Item
          on={route.name === "profile" && route.username === me?.username && !drawer}
          icon={me ? <Avatar user={me} size={26} /> : <I.UserIc />}
          label="Profile"
          onClick={() => requireAuth(() => nav(`/${me.username}`)())}
        />
        <div className="grow" />
        <Item icon={<I.Menu />} label="More" onClick={() => setMore(true)} />
      </nav>
      {more && (
        <MenuSheet
          onClose={() => setMore(false)}
          items={[
            me && { label: "Settings", onClick: nav("/settings") },
            me && { label: "Your activity & insights", onClick: nav("/insights") },
            me && { label: "Saved", onClick: nav(`/${me.username}/saved`) },
            { label: theme === "dark" ? "Switch to light mode" : "Switch to dark mode", onClick: () => setTheme(theme === "dark" ? "light" : "dark") },
            { label: "Install app", onClick: install },
            me && { label: "Report a problem", onClick: () => open("report", { type: "user", id: "app-feedback" }) },
            me ? { label: "Log out", tone: "red", onClick: logout } : { label: "Log in", tone: "blue", onClick: () => open("auth") },
          ]}
        />
      )}
    </aside>
  );
}

function ViewerHost() {
  const { viewer, closeViewer } = useApp();
  if (!viewer) return null;
  return (
    <Suspense fallback={<div className="viewer"><Spinner /></div>}>
      <ReelViewer key={viewer.items[viewer.index]?.id} items={viewer.items} index={viewer.index} title={viewer.title} more={viewer.more} onClose={closeViewer} />
    </Suspense>
  );
}

function ModalHost() {
  const { modal, close, go } = useApp();
  if (!modal) return null;
  const { type, ...p } = modal;
  const lazyWrap = (el) => <Suspense fallback={<div className="modal-bg"><Spinner /></div>}>{el}</Suspense>;
  switch (type) {
    case "auth": return <AuthModal onClose={close} />;
    case "post": return <PostDetail post={p.post} postId={p.postId} onClose={close} />;
    case "share": return <ShareSheet post={p.post} profile={p.profile} onClose={close} />;
    case "postMenu": return <PostMenu post={p.post} onClose={close} />;
    case "editPost": return <EditPostModal post={p.post} onClose={close} />;
    case "collections": return <CollectionsModal post={p.post} onClose={close} />;
    case "report": return <ReportModal type={p.type} id={p.id} onClose={close} />;
    case "insights": return <InsightsModal post={p.post} onClose={close} />;
    case "install": return <InstallModal onClose={close} />;
    case "users": return <UserListModal title={p.title} url={p.url} onClose={close} />;
    case "stories": return <StoryViewer groups={p.groups} start={p.start} onDone={p.onDone} onClose={close} />;
    case "profileMenu": return <ProfileMenu user={p.user} onClose={close} />;
    case "newHighlight": return <NewHighlightModal onClose={close} onDone={p.onDone} />;
    case "create": return lazyWrap(<CreateModal kind={p.kind} sharePost={p.sharePost} sound={p.sound} onClose={close} />);
    case "products": return <ProductsSheet post={p.post} onClose={close} />;
    default: return null;
  }
}

function Shell() {
  const { me, booted, path, go, open, toastMsg, requireAuth } = useApp();
  const [drawer, setDrawer] = useState(null);
  const route = parse(path);

  useEffect(() => setDrawer(null), [path]);
  useEffect(() => {
    const g = (e) => go(e.detail);
    const o = (e) => open(e.detail.type, e.detail);
    window.addEventListener("bl:go", g);
    window.addEventListener("bl:open", o);
    return () => {
      window.removeEventListener("bl:go", g);
      window.removeEventListener("bl:open", o);
    };
  }, [go, open]);
  useEffect(() => {
    const titles = { home: "BLuxury", explore: "Explore • BLuxury", reels: "Reels • BLuxury", direct: "Inbox • Direct", notifications: "Notifications • BLuxury", admin: "Admin • BLuxury", ads: "Ad tools • BLuxury" };
    document.title = route.name === "profile" ? `@${route.username} • BLuxury` : route.name === "tag" ? `#${route.tag} • BLuxury` : titles[route.name] || "BLuxury";
  }, [path]);

  if (!booted) return <div style={{ display: "grid", placeItems: "center", height: "100dvh" }}><I.LogoMark size={72} /></div>;
  if (route.name === "login" || route.name === "signup") {
    if (me) {
      go("/", { replace: true });
      return null;
    }
    return <AuthPage mode={route.name === "signup" ? "signup" : "login"} />;
  }

  let page;
  if (route.auth && !me) page = <AuthPage mode="login" />;
  else {
    switch (route.name) {
      case "home": page = <Home />; break;
      case "explore": page = <Explore />; break;
      case "tag": page = <TagPage tag={route.tag} />; break;
      case "place": page = <PlacePage name={route.place} />; break;
      case "people": page = <PeoplePage />; break;
      case "reels": page = <Reels startId={route.id} />; break;
      case "audio": page = <AudioPage id={route.id} />; break;
      case "direct": page = <Direct threadId={route.thread} newTo={route.newTo} />; break;
      case "notifications": page = <Notifications />; break;
      case "post": page = <PostPage id={route.id} />; break;
      case "ads": page = <AdsManager />; break;
      case "boost": page = <BoostFlow postId={route.id} />; break;
      case "admin": page = <Admin />; break;
      case "insights": page = <Insights />; break;
      case "settings": page = <Settings section={route.section || "edit"} />; break;
      case "profile": page = <Profile username={route.username} tab={route.tab} />; break;
      default: page = <div className="page" style={{ textAlign: "center" }}><h2>Sorry, this page isn't available.</h2></div>;
    }
  }

  const showTop = !["reels", "direct"].includes(route.name);
  return (
    <div className="shell">
      <Sidebar route={route} drawer={drawer} setDrawer={setDrawer} />
      <main className="main">
        {showTop && (
          <header className="topbar">
            {route.name === "home" ? (
              <I.Wordmark size={28} onClick={() => go("/")} />
            ) : (
              <div className="row">
                <button className="icon-btn" style={{ padding: 4 }} onClick={() => history.back()} aria-label="Back"><I.Back /></button>
                <b style={{ fontSize: 16 }}>{route.name === "profile" ? route.username : route.name === "tag" ? "#" + route.tag : route.name === "settings" ? "Settings" : route.name === "explore" ? "" : route.name[0].toUpperCase() + route.name.slice(1)}</b>
              </div>
            )}
            <div className="row" style={{ gap: 2 }}>
              {me?.is_admin && <button className="icon-btn" onClick={() => go("/admin")} aria-label="Admin"><I.Shield /></button>}
              {route.name === "profile" && route.username === me?.username ? (
                <>
                  <button className="icon-btn" onClick={() => open("create", { kind: "post" })} aria-label="Create"><I.Plus /></button>
                  <button className="icon-btn" onClick={() => go("/settings")} aria-label="Settings"><I.Menu /></button>
                </>
              ) : (
                <>
                  <button className="icon-btn" style={{ position: "relative" }} onClick={() => requireAuth(() => go("/notifications"))} aria-label="Notifications">
                    <I.Heart />{(me?.unread_notifications > 0 || me?.pending_requests > 0) && <span className="dot-badge" style={{ top: 6, right: 6 }} />}
                  </button>
                  <button className="icon-btn" style={{ position: "relative" }} onClick={() => requireAuth(() => go("/direct/inbox"))} aria-label="Messages">
                    <I.Messenger />{me?.unread_messages > 0 && <span className="badge" style={{ top: 0, right: 0 }}>{me.unread_messages}</span>}
                  </button>
                </>
              )}
              {!me && <button className="btn primary sm" onClick={() => open("auth")}>Log in</button>}
            </div>
          </header>
        )}
        <Suspense fallback={<Spinner />}>{page}</Suspense>
      </main>

      {drawer && (
        <div className="drawer">
          <h2>{drawer === "search" ? "Search" : "Notifications"}</h2>
          {drawer === "search" ? <DrawerSearch onPick={() => setDrawer(null)} /> : <div style={{ overflowY: "auto", flex: 1 }}><Notifications inDrawer /></div>}
        </div>
      )}
      {drawer && <div style={{ position: "fixed", inset: 0, zIndex: 38 }} onClick={() => setDrawer(null)} />}

      <nav className="bottombar">
        <button className="icon-btn" onClick={() => go("/")} aria-label="Home"><I.Home on={route.name === "home"} /></button>
        <button className="icon-btn" onClick={() => go("/explore")} aria-label="Explore"><I.Search on={route.name === "explore"} /></button>
        <button className="icon-btn" onClick={() => requireAuth(() => open("create", { kind: "post" }))} aria-label="Create"><I.Plus /></button>
        <button className="icon-btn" onClick={() => go("/reels")} aria-label="Reels"><I.Reels on={route.name === "reels"} /></button>
        {route.name === "direct" || !me ? (
          <button className="icon-btn" onClick={() => requireAuth(() => go("/direct/inbox"))} aria-label="Messages"><I.Messenger on={route.name === "direct"} />{me?.unread_messages > 0 && <span className="badge" style={{ top: 2, right: 6 }}>{me.unread_messages}</span>}</button>
        ) : (
          <button className="icon-btn" onClick={() => go(`/${me.username}`)} aria-label="Profile">
            <div style={{ borderRadius: "50%", border: route.name === "profile" && route.username === me.username ? "2px solid var(--text)" : "2px solid transparent" }}><Avatar user={me} size={24} /></div>
          </button>
        )}
      </nav>

      <ViewerHost />
      <ModalHost />
      {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
    </div>
  );
}

function DrawerSearch({ onPick }) {
  const [q, setQ] = useState("");
  return (
    <>
      <div style={{ padding: "0 16px 20px", borderBottom: "1px solid var(--border)" }}>
        <div className="search-input">
          <input autoFocus placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
          {q && <button className="icon-btn" style={{ padding: 0 }} onClick={() => setQ("")}><I.Close size={14} /></button>}
        </div>
      </div>
      <div style={{ overflowY: "auto", flex: 1 }}><SearchResults q={q} onPick={onPick} /></div>
    </>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
