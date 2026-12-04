import React, { useEffect, useRef, useState } from "react";
import { useApp } from "../lib/store";
import { api, setToken } from "../lib/api";
import { compact } from "../lib/format";
import { processImage } from "../lib/media";
import { Avatar, Spinner, Switch, UserRow, PostTile } from "../components/ui";
import * as I from "../components/Icons";

function EditProfile() {
  const { me, setMe, toast } = useApp();
  const [f, setF] = useState({ full_name: me.full_name, username: me.username, bio: me.bio, website: me.website, category: me.category, interests: me.interests });
  const [busy, setBusy] = useState(false);
  const fileRef = useRef();
  const save = async (extra) => {
    setBusy(true);
    const fd = new FormData();
    Object.entries({ ...f, ...(extra || {}) }).forEach(([k, v]) => (v instanceof Blob ? fd.append(k, v, "avatar.webp") : fd.append(k, v ?? "")));
    try {
      setMe(await api("/profile", { method: "POST", form: fd }));
      toast("Profile saved");
    } catch (e) {
      toast(e.message);
    }
    setBusy(false);
  };
  const pickAvatar = async (file) => {
    if (!file) return;
    const out = await processImage(file, { ratio: 1, maxDim: 400, quality: 0.85 });
    save({ avatar: out.blob });
  };
  const F = (k, label, props = {}) => (
    <>
      <label className="label">{label}</label>
      {props.area ? <textarea className="input" value={f[k] || ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} maxLength={props.max} /> : <input className="input" value={f[k] || ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} maxLength={props.max} placeholder={props.ph} />}
      {props.hint && <div className="hint">{props.hint}</div>}
    </>
  );
  return (
    <>
      <h2>Edit profile</h2>
      <div className="card row" style={{ padding: 16, borderRadius: 20 }}>
        <Avatar user={me} size={56} />
        <div className="grow"><div className="bold">{me.username}</div><div className="muted">{me.full_name}</div></div>
        <button className="btn primary sm" onClick={() => fileRef.current.click()} disabled={busy}>Change photo</button>
        {me.avatar_url && <button className="btn sm" onClick={() => save({ remove_avatar: "1" })}>Remove</button>}
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => pickAvatar(e.target.files[0])} />
      </div>
      {F("full_name", "Name", { max: 80 })}
      {F("username", "Username", { max: 30, hint: "Letters, numbers, periods and underscores." })}
      {F("website", "Website", { ph: "https://", max: 200 })}
      {F("bio", "Bio", { area: true, max: 300 })}
      <div className="hint">{(f.bio || "").length}/300</div>
      {F("category", "Category", { ph: "e.g. Interior designer, Creator, Shopping & retail", max: 40 })}
      {F("interests", "Interests (helps personalise your feed)", { ph: "luxury, travel, interior, food", max: 300 })}
      <button className="btn primary" style={{ marginTop: 20, minWidth: 140 }} onClick={() => save()} disabled={busy}>{busy ? "Saving…" : "Submit"}</button>
    </>
  );
}

function Privacy() {
  const { me, setMe, toast } = useApp();
  const toggle = async (v) => {
    const fd = new FormData();
    fd.append("is_private", v ? "1" : "0");
    setMe(await api("/profile", { method: "POST", form: fd }));
    toast(v ? "Your account is now private" : "Your account is now public");
  };
  return (
    <>
      <h2>Account privacy</h2>
      <div className="set-row">
        <div><div className="bold">Private account</div><div className="hint" style={{ maxWidth: 480 }}>When your account is private, only people you approve can see your photos, videos and followers. Requests appear in notifications.</div></div>
        <Switch on={me.is_private} onChange={toggle} />
      </div>
    </>
  );
}

function PeopleList({ title, url, toggle, empty }) {
  const { toast } = useApp();
  const [users, setUsers] = useState(null);
  const [q, setQ] = useState("");
  const [res, setRes] = useState([]);
  const load = () => api(url).then((r) => setUsers(r.users));
  useEffect(() => {
    load();
  }, [url]);
  useEffect(() => {
    if (!toggle.add || !q.trim()) return setRes([]);
    const t = setTimeout(() => api(`/search?q=${encodeURIComponent(q)}`).then((r) => setRes(r.users)), 220);
    return () => clearTimeout(t);
  }, [q]);
  const flip = async (u) => {
    await api(toggle.path(u), { method: "POST" }).catch((e) => toast(e.message));
    setQ("");
    load();
  };
  return (
    <>
      <h2>{title}</h2>
      {toggle.add && <input className="input" placeholder="Search to add" value={q} onChange={(e) => setQ(e.target.value)} />}
      {res.map((u) => <UserRow key={u.id} user={u} right={<button className="btn primary sm" onClick={() => flip(u)}>Add</button>} />)}
      <div style={{ marginTop: 10 }}>
        {!users ? <Spinner /> : !users.length ? <p className="muted">{empty}</p> : users.map((u) => <UserRow key={u.id} user={u} right={<button className="btn sm" onClick={() => flip(u)}>{toggle.label}</button>} />)}
      </div>
    </>
  );
}

function Password() {
  const { toast } = useApp();
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const save = async () => {
    if (next !== again) return toast("New passwords don't match");
    try {
      await api("/auth/password", { method: "POST", body: { current: cur, next } });
      toast("Password changed. Other devices were logged out.");
      setCur(""); setNext(""); setAgain("");
    } catch (e) {
      toast(e.message);
    }
  };
  return (
    <>
      <h2>Change password</h2>
      <div style={{ maxWidth: 400 }}>
        <label className="label">Current password</label><input className="input" type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" />
        <label className="label">New password</label><input className="input" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
        <label className="label">Re-type new password</label><input className="input" type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
        <button className="btn primary" style={{ marginTop: 16 }} onClick={save} disabled={!cur || next.length < 6}>Change password</button>
      </div>
    </>
  );
}

function Interests() {
  const [list, setList] = useState(null);
  const load = () => api("/me/interests").then((r) => setList(r.interests));
  useEffect(() => {
    load();
  }, []);
  const max = Math.max(1, ...(list || []).map((x) => x.score));
  return (
    <>
      <h2>Your algorithm</h2>
      <p className="muted" style={{ maxWidth: 560 }}>
        Your feed, Reels and Explore are ranked from what you engage with: who you interact with (affinity), topics you like, save, share and watch to the end (interests),
        how much engagement a post is getting, and how recent it is. Remove topics you don't want to see more of.
      </p>
      {!list ? <Spinner /> : !list.length ? <p className="muted">Like, save and watch content to train your feed.</p> : list.map((t) => (
        <div key={t.tag} className="set-row">
          <div className="grow">
            <b>#{t.tag}</b>
            <div className="progress" style={{ marginTop: 6, maxWidth: 360 }}><i style={{ width: `${Math.max(4, (t.score / max) * 100)}%` }} /></div>
          </div>
          <button className="btn sm" onClick={async () => { await api(`/me/interests/${encodeURIComponent(t.tag)}`, { method: "DELETE" }); load(); }}>Remove</button>
        </div>
      ))}
    </>
  );
}

function Appearance() {
  const { theme, setTheme, install, isStandalone } = useApp();
  return (
    <>
      <h2>Appearance & app</h2>
      <div className="set-row">
        <div className="row"><I.Moon /> <span className="bold">Dark mode</span></div>
        <Switch on={theme === "dark"} onChange={(v) => setTheme(v ? "dark" : "light")} />
      </div>
      <div className="set-row">
        <div><div className="bold">Install BLuxury web app</div><div className="hint">Full-screen app on your home screen with offline caching.</div></div>
        <button className="btn primary sm" onClick={install} disabled={isStandalone}>{isStandalone ? "Installed" : "Install"}</button>
      </div>
    </>
  );
}

function Danger() {
  const { setMe, go, toast } = useApp();
  const del = async () => {
    if (prompt('This permanently deletes your account, posts, reels, stories and messages. Type "DELETE" to confirm.') !== "DELETE") return;
    try {
      await api("/account", { method: "DELETE" });
      setToken("");
      setMe(null);
      go("/");
      toast("Your account was deleted");
    } catch (e) {
      toast(e.message);
    }
  };
  return (
    <>
      <h2>Delete account</h2>
      <p className="muted">Deleting removes your profile, photos, videos, comments, likes and followers permanently. This can't be undone.</p>
      <button className="btn danger" onClick={del}>Delete my account</button>
    </>
  );
}

const SECTIONS = [
  ["edit", "Edit profile", <I.UserIc key="a" />],
  ["privacy", "Account privacy", <I.Lock key="b" />],
  ["close", "Close friends", <I.Star key="c" />],
  ["blocked", "Blocked", <I.Close key="d" />],
  ["algorithm", "Your algorithm", <I.Activity key="e" />],
  ["appearance", "Appearance & app", <I.Moon key="f" />],
  ["password", "Password", <I.Shield key="g" />],
  ["delete", "Delete account", <I.Trash key="h" />],
];

export default function Settings({ section = "edit" }) {
  const { go, logout } = useApp();
  return (
    <div className="settings">
      <nav className="settings-nav">
        <h2 style={{ padding: "0 14px", fontSize: 20 }}>Settings</h2>
        {SECTIONS.map(([k, l, ic]) => (
          <button key={k} className={section === k ? "on" : ""} onClick={() => go(`/settings/${k}`, { replace: true })}>{ic}{l}</button>
        ))}
        <button onClick={logout}><I.Logout />Log out</button>
      </nav>
      <div className="settings-body">
        {section === "edit" && <EditProfile />}
        {section === "privacy" && <Privacy />}
        {section === "close" && <PeopleList title="Close friends" url="/me/close-friends" empty="Add people to share stories with only them." toggle={{ add: true, label: "Remove", path: (u) => `/users/${u.id}/close-friend` }} />}
        {section === "blocked" && <PeopleList title="Blocked accounts" url="/me/blocked" empty="You haven't blocked anyone." toggle={{ label: "Unblock", path: (u) => `/users/${u.id}/block` }} />}
        {section === "algorithm" && <Interests />}
        {section === "appearance" && <Appearance />}
        {section === "password" && <Password />}
        {section === "delete" && <Danger />}
      </div>
    </div>
  );
}

export function Insights() {
  const { open, go } = useApp();
  const [d, setD] = useState(null);
  useEffect(() => {
    api("/me/insights").then(setD);
  }, []);
  if (!d) return <Spinner />;
  const K = ({ k, v }) => <div className="card kpi"><div className="k">{k}</div><div className="v">{compact(v)}</div></div>;
  return (
    <div className="dash">
      <h1>Professional dashboard</h1>
      <div className="muted">Last 30 days and lifetime performance</div>
      <div className="kpis">
        <K k="Accounts reached (30d)" v={d.accounts_reached_30d} />
        <K k="New followers (30d)" v={d.new_followers_30d} />
        <K k="Posts & reels" v={d.posts} />
        <K k="Views" v={d.views} />
        <K k="Likes" v={d.likes} />
        <K k="Comments" v={d.comments} />
        <K k="Saves" v={d.saves} />
        <K k="Shares" v={d.shares} />
      </div>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h3>Top content</h3>
        <button className="btn grad sm" onClick={() => go("/ads")}><I.Megaphone size={16} /> Ad tools</button>
      </div>
      <div className="grid3" style={{ maxWidth: 700 }}>
        {d.top_posts.map((p) => <PostTile key={p.id} post={p} onClick={() => open("insights", { post: p })} />)}
      </div>
    </div>
  );
}
