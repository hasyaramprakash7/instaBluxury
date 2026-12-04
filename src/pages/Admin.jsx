import React, { useEffect, useState } from "react";
import { useApp } from "../lib/store";
import { api } from "../lib/api";
import { compact, money, timeAgo } from "../lib/format";
import { Avatar, Spinner, Empty, Name, PostTile } from "../components/ui";
import { AdRow } from "./Ads";
import * as I from "../components/Icons";

function StreamCard() {
  const { toast } = useApp();
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = () => api("/admin/stream").then(setSt).catch(() => {});
  useEffect(() => { load(); }, []);
  if (!st) return null;
  const c = st.counts || {};
  const backfill = async () => {
    setBusy(true);
    try {
      const r = await api("/admin/stream/backfill", { method: "POST" });
      toast(r.errors?.length ? `Stream error: ${r.errors[0]}` : `Queued ${r.queued} videos, ${r.remaining} left`);
      load();
    } catch (e) { toast(e.message); }
    setBusy(false);
  };
  return (
    <div className="card" style={{ padding: 16, marginBottom: 16 }}>
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <div>
          <div className="bold">HLS video streaming (Cloudflare Stream)</div>
          <div className="small muted" style={{ marginTop: 4 }}>
            {st.enabled
              ? `Ready ${c.ready || 0} · Encoding ${c.pending || 0} · Failed ${c.error || 0} · Not sent ${c.none || 0}`
              : "Off. Add the STREAM_API_TOKEN secret to turn on adaptive streaming; videos play from R2 until then."}
          </div>
        </div>
        {st.enabled && <div className="row" style={{ gap: 8 }}>
          <button className="btn sm" onClick={load}>Refresh</button>
          <button className="btn sm primary" disabled={busy || !c.none} onClick={backfill}>{busy ? "Sending…" : "Send older videos"}</button>
        </div>}
      </div>
    </div>
  );
}

function Dashboard() {
  const [s, setS] = useState(null);
  const [msg, setMsg] = useState("");
  const { toast } = useApp();
  useEffect(() => {
    api("/admin/stats").then(setS);
  }, []);
  if (!s) return <Spinner />;
  const max = Math.max(1, ...s.signups.map((x) => x.count));
  const K = ({ k, v, tone }) => (
    <div className="card kpi"><div className="k">{k}</div><div className="v" style={tone ? { color: tone } : null}>{v}</div></div>
  );
  const broadcast = async () => {
    if (!msg.trim() || !confirm("Send this announcement to every user?")) return;
    const r = await api("/admin/broadcast", { method: "POST", body: { text: msg } });
    toast(`Sent to ${r.sent} users`);
    setMsg("");
  };
  return (
    <>
      <div className="kpis">
        <K k="Users" v={compact(s.users)} />
        <K k="Daily active" v={compact(s.daily_active)} />
        <K k="Posts" v={compact(s.posts)} />
        <K k="Reels" v={compact(s.reels)} />
        <K k="Live stories" v={compact(s.active_stories)} />
        <K k="Messages" v={compact(s.messages)} />
        <K k="Ads awaiting review" v={s.ads_pending} tone={s.ads_pending ? "#b97800" : null} />
        <K k="Ads running" v={s.ads_active} />
        <K k="Ad revenue booked" v={money(s.ad_revenue_booked)} />
        <K k="Ad spend delivered" v={money(s.ad_spend_delivered)} />
        <K k="Open reports" v={s.reports_open} tone={s.reports_open ? "var(--danger)" : null} />
        <K k="Suspended" v={s.banned} />
      </div>
      <div className="card" style={{ padding: 16, marginBottom: 16 }}>
        <div className="bold">New sign-ups (14 days)</div>
        <div className="bars">
          {s.signups.length ? s.signups.map((d) => (
            <div key={d.day} style={{ height: `${(d.count / max) * 100}%` }} title={new Date(d.day).toDateString()}><span>{d.count}</span></div>
          )) : <span className="muted">No sign-ups in this period.</span>}
        </div>
      </div>
      <StreamCard />
      <div className="card" style={{ padding: 16 }}>
        <div className="bold" style={{ marginBottom: 8 }}>Announcement to all users</div>
        <div className="row">
          <input className="input" placeholder="e.g. New feature: Collab posts are live!" value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={200} />
          <button className="btn primary" onClick={broadcast}>Send</button>
        </div>
      </div>
    </>
  );
}

function AdsQueue() {
  const { toast } = useApp();
  const [status, setStatus] = useState("pending");
  const [ads, setAds] = useState(null);
  const load = () => api(`/admin/ads?status=${status}`).then((r) => setAds(r.ads));
  useEffect(() => {
    setAds(null);
    load();
  }, [status]);
  const act = async (ad, a) => {
    let body = {};
    if (a === "reject") {
      const reason = prompt("Reason for rejection (sent to the advertiser):", "Ad doesn't meet BLuxury advertising guidelines");
      if (reason === null) return;
      body = { reason };
    }
    await api(`/admin/ads/${ad.id}/${a}`, { method: "POST", body }).catch((e) => toast(e.message));
    toast(a === "approve" ? "Approved — ad is now live" : `Ad ${a}d`);
    load();
  };
  return (
    <>
      <div className="seg" style={{ marginBottom: 14 }}>
        {["pending", "approved", "paused", "rejected", "completed", "all"].map((s) => (
          <button key={s} className={status === s ? "on" : ""} onClick={() => setStatus(s)} style={{ textTransform: "capitalize" }}>{s}</button>
        ))}
      </div>
      <div className="card">
        {!ads ? <Spinner /> : !ads.length ? <Empty icon={<I.Megaphone size={26} />} title="Nothing here" text={status === "pending" ? "No ads waiting for review." : null} /> : ads.map((a) => (
          <AdRow
            key={a.id}
            ad={a}
            actions={
              <>
                {a.status === "pending" && <button className="btn primary sm" onClick={() => act(a, "approve")}><I.Check size={16} /> Approve</button>}
                {a.status === "pending" && <button className="btn danger sm" onClick={() => act(a, "reject")}>Reject</button>}
                {a.status === "approved" && <button className="btn sm" onClick={() => act(a, "pause")}>Pause</button>}
                {a.status === "paused" && <button className="btn sm" onClick={() => act(a, "resume")}>Resume</button>}
                {a.post && <a className="btn sm" href={`/p/${a.post.id}`} target="_blank" rel="noreferrer">Open post</a>}
              </>
            }
          />
        ))}
      </div>
    </>
  );
}

function Users() {
  const { toast, go, me } = useApp();
  const [q, setQ] = useState("");
  const [users, setUsers] = useState(null);
  const load = () => api(`/admin/users?q=${encodeURIComponent(q)}`).then((r) => setUsers(r.users));
  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [q]);
  const act = async (u, a) => {
    if (a === "ban" && !confirm(`Suspend @${u.username}? They will be logged out and hidden.`)) return;
    await api(`/admin/users/${u.id}/${a}`, { method: "POST" }).catch((e) => toast(e.message));
    load();
  };
  return (
    <>
      <input className="input" style={{ marginBottom: 12, maxWidth: 400 }} placeholder="Search name, username, email, phone" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="card" style={{ overflowX: "auto" }}>
        {!users ? <Spinner /> : (
          <table className="table admin-users">
            <thead><tr><th>User</th><th>Contact</th><th>Posts</th><th>Followers</th><th>Joined</th><th>Last active</th><th>Actions</th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} style={u.banned ? { opacity: 0.55 } : null}>
                  <td>
                    <div className="row" style={{ cursor: "pointer" }} onClick={() => go(`/${u.username}`)}>
                      <Avatar user={u} size={32} />
                      <div><Name user={u} className="bold" />{u.is_admin && <span className="status approved" style={{ marginLeft: 6 }}>admin</span>}{u.banned && <span className="status rejected" style={{ marginLeft: 6 }}>suspended</span>}<div className="muted small">{u.full_name}</div></div>
                    </div>
                  </td>
                  <td className="small" data-l="Contact">{u.email}<div className="muted">{u.phone}</div></td>
                  <td data-l="Posts">{u.posts}</td>
                  <td data-l="Followers">{u.followers}</td>
                  <td className="small" data-l="Joined">{new Date(u.created).toLocaleDateString()}</td>
                  <td className="small" data-l="Last active">{u.last_active ? timeAgo(u.last_active, true) : "—"}</td>
                  <td className="acts">
                    <div className="row" style={{ gap: 4, flexWrap: "wrap" }}>
                      <button className="btn sm" onClick={() => act(u, u.verified ? "unverify" : "verify")}>{u.verified ? "Unverify" : "Verify"}</button>
                      {u.id !== me.id && <button className={"btn sm" + (u.banned ? "" : " danger")} onClick={() => act(u, u.banned ? "unban" : "ban")}>{u.banned ? "Restore" : "Suspend"}</button>}
                      {u.id !== me.id && <button className="btn sm" onClick={() => act(u, u.is_admin ? "unadmin" : "admin")}>{u.is_admin ? "Remove admin" : "Make admin"}</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

function Reports() {
  const { open, toast } = useApp();
  const [list, setList] = useState(null);
  const load = () => api("/admin/reports").then((r) => setList(r.reports));
  useEffect(() => {
    load();
  }, []);
  const act = async (r, a) => {
    await api(`/admin/reports/${r.id}/${a}`, { method: "POST" }).catch((e) => toast(e.message));
    load();
  };
  return (
    <div className="card">
      {!list ? <Spinner /> : !list.length ? <Empty icon={<I.Flag size={26} />} title="No reports" text="Reports from users show up here." /> : list.map((r) => (
        <div key={r.id} className="ad-row">
          {r.post ? <div style={{ width: 92 }}><PostTile post={r.post} onClick={() => open("post", { post: r.post })} /></div> : r.user ? <Avatar user={r.user} size={64} /> : <div className="ad-thumb" />}
          <div className="grow">
            <div className="row" style={{ gap: 8 }}>
              <span className={"status " + (r.status === "open" ? "pending" : "completed")}>{r.status}</span>
              <b style={{ textTransform: "capitalize" }}>{r.target_type}</b>
              <span className="muted small">{timeAgo(r.created, true)}</span>
            </div>
            <div style={{ marginTop: 6 }}><b>{r.reason}</b> — reported by @{r.reporter || "unknown"}</div>
            {r.user && <div className="small">Account: @{r.user.username}</div>}
            {!r.post && !r.user && <div className="muted small">Content no longer available</div>}
            {r.status === "open" && (
              <div className="row" style={{ marginTop: 8, gap: 6 }}>
                {r.target_type === "post" && r.post && <button className="btn danger sm" onClick={() => confirm("Remove this post permanently?") && act(r, "remove")}>Remove post</button>}
                {r.target_type === "user" && <button className="btn danger sm" onClick={() => act(r, "ban")}>Suspend account</button>}
                <button className="btn sm" onClick={() => act(r, "dismiss")}>Dismiss</button>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function Content() {
  const { open } = useApp();
  const [type, setType] = useState("");
  const [items, setItems] = useState(null);
  useEffect(() => {
    setItems(null);
    api(`/admin/posts${type ? `?type=${type}` : ""}`).then((r) => setItems(r.items));
  }, [type]);
  return (
    <>
      <div className="seg" style={{ marginBottom: 14 }}>
        {[["", "All"], ["post", "Posts"], ["reel", "Reels"], ["story", "Stories"]].map(([v, l]) => (
          <button key={v} className={type === v ? "on" : ""} onClick={() => setType(v)}>{l}</button>
        ))}
      </div>
      {!items ? <Spinner /> : <div className="grid3">{items.map((p) => <PostTile key={p.id} post={p} onClick={() => open("post", { post: p })} />)}</div>}
      <p className="hint">Open any item and use “…” → Delete to remove it platform-wide.</p>
    </>
  );
}

export default function Admin() {
  const { me } = useApp();
  const [tab, setTab] = useState("dashboard");
  if (!me?.is_admin) return <div className="page"><Empty icon={<I.Lock size={28} />} title="Admins only" text="Log in with the BLuxury admin account to access this panel." /></div>;
  return (
    <div className="dash">
      <div className="row" style={{ gap: 12, marginBottom: 6 }}>
        <I.Shield size={30} />
        <div>
          <h1>Admin console</h1>
          <div className="muted">Ad approvals, moderation and platform health</div>
        </div>
      </div>
      <div className="seg admin-tabs" style={{ margin: "18px 0" }}>
        {[["dashboard", "Dashboard"], ["ads", "Ad approvals"], ["users", "Users"], ["reports", "Reports"], ["content", "Content"]].map(([k, l]) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === "dashboard" && <Dashboard />}
      {tab === "ads" && <AdsQueue />}
      {tab === "users" && <Users />}
      {tab === "reports" && <Reports />}
      {tab === "content" && <Content />}
    </div>
  );
}
