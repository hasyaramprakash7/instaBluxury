import React, { useEffect, useState } from "react";
import { useApp, patchPost } from "../lib/store";
import { api } from "../lib/api";
import { postUrl, compact } from "../lib/format";
import { Avatar, Modal, MenuSheet, Spinner, Switch } from "./ui";
import * as I from "./Icons";

// ---------- Share to friends, groups, other apps ----------
export function ShareSheet({ post, profile, onClose }) {
  const { me, toast, requireAuth } = useApp();
  const [convs, setConvs] = useState([]);
  const [results, setResults] = useState(null);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState({});
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const url = profile ? `${location.origin}/${profile.username}` : postUrl(post);

  useEffect(() => {
    if (me) api("/conversations").then((r) => setConvs(r.conversations)).catch(() => {});
  }, [me]);
  useEffect(() => {
    if (!q.trim()) return setResults(null);
    const t = setTimeout(() => api(`/search?q=${encodeURIComponent(q)}`).then((r) => setResults(r.users.filter((u) => u.id !== me?.id))), 250);
    return () => clearTimeout(t);
  }, [q]);

  const items = results
    ? results.map((u) => ({ key: "u:" + u.id, label: u.username, user: u }))
    : [
        ...convs.map((c) => ({ key: "c:" + c.id, label: c.name, user: c.is_group ? { username: c.name, avatar_url: c.avatar_url } : c.others[0], group: c.is_group, others: c.others })),
      ];
  const chosen = Object.keys(sel).filter((k) => sel[k]);

  const send = () =>
    requireAuth(async () => {
      setBusy(true);
      try {
        if (post) {
          await api(`/posts/${post.id}/share`, {
            method: "POST",
            body: {
              conversation_ids: chosen.filter((k) => k.startsWith("c:")).map((k) => k.slice(2)),
              user_ids: chosen.filter((k) => k.startsWith("u:")).map((k) => k.slice(2)),
              text: msg,
            },
          });
          patchPost(post.id, (p) => ({ share_count: (p.share_count || 0) + chosen.length }));
        } else {
          for (const k of chosen) {
            let cid = k.slice(2);
            if (k.startsWith("u:")) cid = (await api("/conversations", { method: "POST", body: { user_ids: [cid] } })).conversation.id;
            await api(`/conversations/${cid}/messages`, { method: "POST", body: { text: `${msg ? msg + "\n" : ""}${url}` } });
          }
        }
        toast(`Sent to ${chosen.length} chat${chosen.length > 1 ? "s" : ""}`);
        onClose();
      } catch (e) {
        toast(e.message);
      }
      setBusy(false);
    });

  const copy = async () => {
    await navigator.clipboard?.writeText(url).catch(() => {});
    if (post) api(`/posts/${post.id}/share-external`, { method: "POST" }).catch(() => {});
    toast("Link copied to clipboard");
  };
  const nativeShare = async () => {
    try {
      await navigator.share({ title: "BLuxury", text: post?.caption?.slice(0, 100) || "", url });
      if (post) api(`/posts/${post.id}/share-external`, { method: "POST" }).catch(() => {});
    } catch {}
  };
  const ext = (base) => () => {
    window.open(base + encodeURIComponent(url), "_blank", "noopener");
    if (post) api(`/posts/${post.id}/share-external`, { method: "POST" }).catch(() => {});
  };

  return (
    <Modal title="Share" onClose={onClose}>
      <div style={{ padding: "8px 14px 0" }}>
        <div className="search-input" style={{ height: 36 }}>
          <I.Search size={16} />
          <input placeholder="Search people" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <div className="modal-body" style={{ minHeight: 220 }}>
        {!me ? (
          <div className="muted" style={{ padding: 30, textAlign: "center" }}>Log in to send to friends and groups.</div>
        ) : (
          <div className="share-grid">
            {items.length === 0 && <div className="muted" style={{ gridColumn: "1/-1", textAlign: "center", padding: 20 }}>{results ? "No accounts found." : "Search for people to send to."}</div>}
            {items.map((it) => (
              <button key={it.key} onClick={() => setSel((s) => ({ ...s, [it.key]: !s[it.key] }))}>
                {it.group ? (
                  <div style={{ position: "relative", width: 64, height: 64 }}>
                    <div style={{ position: "absolute", top: 0, left: 0 }}><Avatar user={it.others[0]} size={44} /></div>
                    <div style={{ position: "absolute", bottom: 0, right: 0, border: "2px solid var(--elev)", borderRadius: "50%" }}><Avatar user={it.others[1] || it.others[0]} size={44} /></div>
                  </div>
                ) : (
                  <Avatar user={it.user} size={64} />
                )}
                <span className="ellipsis" style={{ maxWidth: 80 }}>{it.label}</span>
                {sel[it.key] && <span className="sel"><I.Check size={13} sw={3} /></span>}
              </button>
            ))}
          </div>
        )}
      </div>
      {chosen.length > 0 ? (
        <div style={{ padding: 12, borderTop: "1px solid var(--sep)" }}>
          <input className="input" placeholder="Write a message…" value={msg} onChange={(e) => setMsg(e.target.value)} style={{ border: 0, background: "none", padding: "6px 2px" }} />
          <button className="btn primary block" onClick={send} disabled={busy} style={{ marginTop: 8 }}>
            {busy ? <Spinner small /> : chosen.length > 1 ? "Send separately" : "Send"}
          </button>
        </div>
      ) : (
        <div className="share-ext">
          <button onClick={copy}><span className="ci"><I.LinkIc /></span>Copy link</button>
          {navigator.share && <button onClick={nativeShare}><span className="ci"><I.Send /></span>Share to…</button>}
          {post && me && (
            <button onClick={() => { onClose(); window.dispatchEvent(new CustomEvent("bl:open", { detail: { type: "create", kind: "story", sharePost: post } })); }}>
              <span className="ci"><I.Plus /></span>Add to story
            </button>
          )}
          <button onClick={ext("https://wa.me/?text=")}><span className="ci" style={{ background: "#25d366", color: "#fff" }}><I.Phone /></span>WhatsApp</button>
          <button onClick={ext("https://www.facebook.com/sharer/sharer.php?u=")}><span className="ci" style={{ background: "#1877f2", color: "#fff", fontWeight: 800, fontSize: 22 }}>f</span>Facebook</button>
          <button onClick={ext("https://twitter.com/intent/tweet?url=")}><span className="ci" style={{ background: "#000", color: "#fff", fontWeight: 800 }}>X</span>X</button>
          <button onClick={ext("https://t.me/share/url?url=")}><span className="ci" style={{ background: "#29a9eb", color: "#fff" }}><I.Send /></span>Telegram</button>
          <button onClick={() => (location.href = `mailto:?body=${encodeURIComponent(url)}`)}><span className="ci">@</span>Email</button>
        </div>
      )}
    </Modal>
  );
}

// ---------- "…" menu on posts ----------
export function PostMenu({ post, onClose }) {
  const { me, go, open, toast, requireAuth } = useApp();
  const mine = post.user?.id === me?.id;
  const patch = async (body, msg) => {
    try {
      const p = await api(`/posts/${post.id}`, { method: "PATCH", body });
      patchPost(post.id, p);
      if (msg) toast(msg);
    } catch (e) {
      toast(e.message);
    }
  };
  const del = async () => {
    if (!confirm(`Delete ${post.type}? This removes it and its media permanently.`)) return;
    try {
      await api(`/posts/${post.id}`, { method: "DELETE" });
      patchPost(post.id, { removed: true });
      toast(`${post.type === "reel" ? "Reel" : post.type === "story" ? "Story" : "Post"} deleted`);
    } catch (e) {
      toast(e.message);
    }
  };
  const copy = async () => {
    await navigator.clipboard?.writeText(postUrl(post)).catch(() => {});
    toast("Link copied");
  };
  const items = mine || me?.is_admin
    ? [
        mine && post.type !== "story" && { label: "Boost post", tone: "blue", onClick: () => go(`/ads/boost/${post.id}`) },
        mine && { label: "View insights", onClick: () => open("insights", { post }) },
        { label: "Delete", tone: "red", onClick: del },
        mine && post.type !== "story" && { label: "Edit", onClick: () => open("editPost", { post }) },
        mine && post.type !== "story" && { label: post.archived ? "Show on profile" : "Archive", onClick: () => patch({ archived: !post.archived }, post.archived ? "Restored to profile" : "Archived") },
        mine && post.type !== "story" && { label: post.pinned ? "Unpin from profile" : "Pin to your profile", onClick: () => patch({ pinned: !post.pinned }, post.pinned ? "Unpinned" : "Pinned to profile") },
        mine && { label: post.hide_likes ? "Unhide like count to others" : "Hide like count to others", onClick: () => patch({ hide_likes: !post.hide_likes }) },
        mine && { label: post.comments_off ? "Turn on commenting" : "Turn off commenting", onClick: () => patch({ comments_off: !post.comments_off }) },
        { label: "Go to post", onClick: () => go(`/p/${post.id}`) },
        { label: "Share to…", onClick: () => open("share", { post }) },
        { label: "Copy link", onClick: copy },
      ]
    : [
        { label: "Report", tone: "red", onClick: () => requireAuth(() => open("report", { type: "post", id: post.id })) },
        post.following && {
          label: "Unfollow",
          tone: "red",
          onClick: async () => {
            await api(`/users/${post.user.id}/follow`, { method: "POST" });
            patchPost(post.id, { following: false });
            toast(`Unfollowed ${post.user.username}`);
          },
        },
        me && {
          label: "Not interested",
          onClick: async () => {
            await api(`/posts/${post.id}/not-interested`, { method: "POST" }).catch(() => {});
            patchPost(post.id, { removed: true });
            toast("We'll show fewer posts like this");
          },
        },
        { label: "Add to favourites", onClick: () => requireAuth(() => api(`/users/${post.user.id}/close-friend`, { method: "POST" }).then((r) => toast(r.on ? "Added to close friends" : "Removed from close friends"))) },
        { label: "Go to post", onClick: () => go(`/p/${post.id}`) },
        { label: "Share to…", onClick: () => open("share", { post }) },
        { label: "Copy link", onClick: copy },
        { label: "About this account", onClick: () => go(`/${post.user.username}`) },
        post.sponsored && { label: "Why you're seeing this ad", onClick: () => alert("This ad matches interests you've shown on BLuxury (topics you like, save and watch). Advertisers never see who you are.") },
      ];
  return <MenuSheet items={items} onClose={onClose} />;
}

export function EditPostModal({ post, onClose }) {
  const { toast } = useApp();
  const [caption, setCaption] = useState(post.caption);
  const [location, setLocation] = useState(post.location);
  const [alt, setAlt] = useState(post.alt_text);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const p = await api(`/posts/${post.id}`, { method: "PATCH", body: { caption, location, alt_text: alt } });
      patchPost(post.id, p);
      toast("Post updated");
      onClose();
    } catch (e) {
      toast(e.message);
    }
    setBusy(false);
  };
  return (
    <Modal title="Edit info" onClose={onClose} right={<button className="btn ghost" onClick={save} disabled={busy}>Done</button>} left={<button className="btn ghost" style={{ color: "var(--text)" }} onClick={onClose}>Cancel</button>}>
      <div className="modal-body" style={{ padding: 16 }}>
        <textarea className="input" rows={6} value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={2200} placeholder="Write a caption…" />
        <label className="label">Location</label>
        <input className="input" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Add location" />
        <label className="label">Alt text</label>
        <input className="input" value={alt} onChange={(e) => setAlt(e.target.value)} placeholder="Describe this photo for people with visual impairments" />
      </div>
    </Modal>
  );
}

export function CollectionsModal({ post, onClose }) {
  const { toast } = useApp();
  const [list, setList] = useState(null);
  const [name, setName] = useState("");
  const load = () => api("/collections").then((r) => setList(r.collections));
  useEffect(() => {
    load();
  }, []);
  const add = async (cid) => {
    await api(`/posts/${post.id}/save`, { method: "POST", body: { collection_id: cid } });
    patchPost(post.id, { saved: true });
    toast("Saved to collection");
    onClose();
  };
  const create = async () => {
    if (!name.trim()) return;
    const c = await api("/collections", { method: "POST", body: { name } });
    await add(c.id);
  };
  return (
    <Modal title="Save to collection" onClose={onClose}>
      <div className="modal-body" style={{ padding: 14 }}>
        {!list ? <Spinner /> : list.map((c) => (
          <div key={c.id} className="user-row" style={{ cursor: "pointer" }} onClick={() => add(c.id)}>
            <div style={{ width: 52, height: 52, borderRadius: 8, background: "var(--input)", overflow: "hidden" }}>{c.cover_url && <img src={c.cover_url} style={{ width: "100%", height: "100%", objectFit: "cover" }} />}</div>
            <div className="grow bold">{c.name}<div className="muted small">{c.count} posts</div></div>
          </div>
        ))}
        <div className="row" style={{ marginTop: 12 }}>
          <input className="input" placeholder="New collection name" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn primary" onClick={create}>Add</button>
        </div>
      </div>
    </Modal>
  );
}

const REASONS = ["It's spam", "Nudity or sexual activity", "Hate speech or symbols", "Violence or dangerous organisations", "Bullying or harassment", "Scam or fraud", "False information", "Intellectual property violation", "I just don't like it"];
export function ReportModal({ type, id, onClose }) {
  const { toast } = useApp();
  const send = async (reason) => {
    await api("/reports", { method: "POST", body: { target_type: type, target_id: id, reason } }).catch(() => {});
    toast("Thanks for reporting. Our admin team will review it.");
    onClose();
  };
  return (
    <Modal title="Report" onClose={onClose}>
      <div className="modal-body">
        <div style={{ padding: "14px 16px", fontWeight: 700 }}>Why are you reporting this {type}?</div>
        <div className="menu-list">
          {REASONS.map((r) => (
            <button key={r} style={{ textAlign: "left", display: "flex", justifyContent: "space-between" }} onClick={() => send(r)}>
              {r} <I.ChevronR size={16} />
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
}

export function InsightsModal({ post, onClose }) {
  const [d, setD] = useState(null);
  useEffect(() => {
    api(`/posts/${post.id}/insights`).then(setD).catch(() => setD({ error: true }));
  }, [post.id]);
  const K = ({ k, v }) => (
    <div className="card kpi"><div className="k">{k}</div><div className="v">{compact(v)}</div></div>
  );
  return (
    <Modal title="Insights" onClose={onClose}>
      <div className="modal-body" style={{ padding: 16 }}>
        {!d ? <Spinner /> : d.error ? "Couldn't load insights" : (
          <>
            <div className="kpis" style={{ gridTemplateColumns: "repeat(2,1fr)", margin: 0 }}>
              <K k="Accounts reached" v={d.accounts_reached} />
              <K k="Views" v={d.views} />
              <K k="Likes" v={d.likes} />
              <K k="Comments" v={d.comments} />
              <K k="Saves" v={d.saves} />
              <K k="Shares" v={d.shares} />
            </div>
            <div style={{ marginTop: 16 }}>
              <div className="bold">Audience</div>
              <div className="progress" style={{ height: 10, margin: "10px 0" }}>
                <i style={{ width: `${d.accounts_reached ? (d.from_followers / d.accounts_reached) * 100 : 0}%` }} />
              </div>
              <div className="row muted small" style={{ justifyContent: "space-between" }}>
                <span>Followers {d.from_followers}</span><span>Non-followers {d.non_followers}</span>
              </div>
              {d.avg_watch_ms > 0 && <p className="muted small">Average watch time: {(d.avg_watch_ms / 1000).toFixed(1)}s</p>}
            </div>
            {d.ads.length > 0 && (
              <div style={{ marginTop: 16 }}>
                <div className="bold">Promotions</div>
                {d.ads.map((a) => (
                  <div key={a.id} className="row small" style={{ justifyContent: "space-between", padding: "6px 0" }}>
                    <span className={"status " + a.status}>{a.status}</span>
                    <span>{compact(a.impressions)} impressions • {a.clicks} clicks • ₹{Math.round(a.spend)}/{a.budget}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

export function InstallModal({ onClose }) {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  return (
    <Modal title="Install BLuxury" onClose={onClose}>
      <div className="modal-body" style={{ padding: 20, lineHeight: 1.5 }}>
        <div style={{ display: "grid", placeItems: "center", marginBottom: 12 }}><I.LogoMark size={64} /></div>
        {ios ? (
          <ol>
            <li>Open this site in <b>Safari</b>.</li>
            <li>Tap the <b>Share</b> button (square with arrow).</li>
            <li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li>
          </ol>
        ) : (
          <ol>
            <li>Open the browser menu (⋮).</li>
            <li>Choose <b>Install app</b> or <b>Add to Home screen</b>.</li>
            <li>BLuxury opens full-screen like a native app, with offline shell caching.</li>
          </ol>
        )}
      </div>
    </Modal>
  );
}

export function ProfileMenu({ user, onClose }) {
  const { open, toast, go } = useApp();
  const t = (path, on, off) => async () => {
    const r = await api(path, { method: "POST" }).catch((e) => toast(e.message));
    if (r) toast(r.on ? on : off);
  };
  return (
    <MenuSheet
      onClose={onClose}
      items={[
        { label: user.blocked ? "Unblock" : "Block", tone: "red", onClick: async () => { if (user.blocked || confirm(`Block ${user.username}? They won't be able to find your profile, posts or story.`)) { await t(`/users/${user.id}/block`, "Blocked", "Unblocked")(); go(location.pathname, { replace: true }); window.location.reload(); } } },
        { label: "Report", tone: "red", onClick: () => open("report", { type: "user", id: user.id }) },
        { label: user.muted ? "Unmute" : "Mute posts and stories", onClick: t(`/users/${user.id}/mute`, "Muted", "Unmuted") },
        { label: user.close_friend ? "Remove from close friends" : "Add to close friends", onClick: t(`/users/${user.id}/close-friend`, "Added to close friends", "Removed from close friends") },
        { label: "Share this profile", onClick: () => open("share", { profile: user }) },
        { label: "Copy profile URL", onClick: () => { navigator.clipboard?.writeText(`${location.origin}/${user.username}`); toast("Link copied"); } },
      ]}
    />
  );
}

export { Switch };
