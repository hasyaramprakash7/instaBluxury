import React, { useEffect, useRef, useState } from "react";
import { useApp } from "../lib/store";
import { api } from "../lib/api";
import { compact } from "../lib/format";
import * as I from "./Icons";

export function Avatar({ user, size = 32, ring = false, seen = false, cf = false, onClick, online = false }) {
  const name = user?.username || "?";
  const inner = (
    <div className="av" style={{ width: size, height: size }} onClick={ring ? undefined : onClick}>
      {user?.avatar_url ? (
        <img src={user.avatar_url} alt={`${name}'s profile picture`} loading="lazy" draggable="false" />
      ) : (
        <div className="av-fb" style={{ fontSize: size * 0.42 }}>{name[0]?.toUpperCase()}</div>
      )}
      {online && <span className="online" />}
    </div>
  );
  if (!ring) return inner;
  return (
    <div className={"ring" + (seen ? " seen" : "") + (cf && !seen ? " cf" : "")} onClick={onClick} style={{ width: size + 8, height: size + 8 }}>
      {inner}
    </div>
  );
}

export const Name = ({ user, onClick, className = "" }) => (
  <span className={"un " + className} onClick={onClick} style={{ display: "inline-flex", alignItems: "center" }}>
    {user?.username}
    {user?.verified && <I.Verified size={13} />}
  </span>
);

export function FollowButton({ user, small, onChange, outline }) {
  const { requireAuth, toast, me } = useApp();
  const [state, setState] = useState({ following: !!user.following, requested: !!user.requested });
  const [busy, setBusy] = useState(false);
  useEffect(() => setState({ following: !!user.following, requested: !!user.requested }), [user.id, user.following, user.requested]);
  if (me && me.id === user.id) return null;
  const click = (e) => {
    e.stopPropagation();
    requireAuth(async () => {
      if (state.following && !confirm(`Unfollow @${user.username}?`)) return;
      setBusy(true);
      try {
        const r = await api(`/users/${user.id}/follow`, { method: "POST" });
        setState(r);
        onChange && onChange(r);
      } catch (err) {
        toast(err.message);
      }
      setBusy(false);
    });
  };
  const label = state.following ? "Following" : state.requested ? "Requested" : user.follows_you ? "Follow back" : "Follow";
  if (outline === "link")
    return (
      <button className="btn ghost sm" onClick={click} disabled={busy} style={state.following || state.requested ? { color: "var(--text)" } : null}>
        {label}
      </button>
    );
  return (
    <button className={"btn " + (small ? "sm " : "") + (state.following || state.requested ? "" : "primary")} onClick={click} disabled={busy}>
      {label}
      {state.following && !small && <I.ChevronD size={14} />}
    </button>
  );
}

export function UserRow({ user, sub, right, onClick }) {
  const { go } = useApp();
  const open = onClick || (() => go(`/${user.username}`));
  return (
    <div className="user-row">
      <Avatar user={user} size={44} onClick={open} />
      <div className="grow" style={{ cursor: "pointer" }} onClick={open}>
        <div className="un ellipsis"><Name user={user} /></div>
        <div className="sub ellipsis">{sub ?? user.full_name}</div>
      </div>
      {right}
    </div>
  );
}

export function Modal({ title, onClose, children, wide, sheet = true, left, right, className = "" }) {
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", k);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return (
    <div className={"modal-bg" + (sheet ? " sheet" : "")} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={"modal " + (wide ? "wide " : "") + className} role="dialog" aria-modal="true">
        {title !== undefined && (
          <div className="modal-hd">
            {left && <div className="l">{left}</div>}
            {title}
            <div className="r">{right || <button className="icon-btn" onClick={onClose} aria-label="Close"><I.Close size={20} /></button>}</div>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

export function MenuSheet({ items, onClose }) {
  return (
    <Modal onClose={onClose}>
      <div className="menu-list">
        {items.filter(Boolean).map((it, i) => (
          <button key={i} className={it.tone || ""} onClick={() => { onClose(); it.onClick && it.onClick(); }}>
            {it.label}
          </button>
        ))}
        <button onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}

export const Spinner = ({ small }) => <div className={"spinner" + (small ? " sm" : "")} />;

export const Switch = ({ on, onChange, label }) => (
  <button className={"switch" + (on ? " on" : "")} onClick={() => onChange(!on)} role="switch" aria-checked={on} aria-label={label} />
);

export function Empty({ icon, title, text, action }) {
  return (
    <div className="empty">
      {icon && <div className="em-ic">{icon}</div>}
      {title && <h3>{title}</h3>}
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

// Grid tile used by profile, explore, hashtag pages
export function PostTile({ post, onClick, reel }) {
  const m = post.media?.[0] || {};
  const poster = m.thumb_url || (m.type === "image" ? m.url : null);
  return (
    <div className={"tile" + (reel ? " reel" : "")} onClick={onClick}>
      {poster ? (
        <img src={poster} alt={post.alt_text || post.caption?.slice(0, 80) || "Post"} loading="lazy" />
      ) : (
        <video src={m.url + "#t=0.5"} muted playsInline preload="metadata" />
      )}
      <div className="kind">
        {post.media?.length > 1 ? <I.Carousel size={20} /> : post.type === "reel" || m.type === "video" ? <I.ReelBadge size={20} /> : post.pinned ? <I.Pin size={18} /> : null}
      </div>
      {reel && (
        <div className="views"><I.Play size={14} /> {compact(post.view_count)}</div>
      )}
      <div className="ov">
        {!post.hide_likes && <span><I.Heart on size={20} /> {compact(post.like_count)}</span>}
        <span><I.Comment size={20} /> {compact(post.comment_count)}</span>
      </div>
    </div>
  );
}

// Infinite scroll sentinel
export function useInfinite(cb, deps = []) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current) return;
    const io = new IntersectionObserver((es) => es[0].isIntersecting && cb(), { rootMargin: "600px" });
    io.observe(ref.current);
    return () => io.disconnect();
  }, deps);
  return ref;
}

// Generic "people" list modal (followers, following, likes)
export function UserListModal({ title, url, onClose, extra }) {
  const [users, setUsers] = useState(null);
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => {
    api(url).then((r) => setUsers(r.users)).catch((e) => setErr(e.message));
  }, [url]);
  const list = (users || []).filter((u) => !q || u.username.includes(q.toLowerCase()) || (u.full_name || "").toLowerCase().includes(q.toLowerCase()));
  return (
    <Modal title={title} onClose={onClose}>
      <div style={{ padding: "8px 16px 0" }}>
        <div className="search-input" style={{ height: 36 }}>
          <I.Search size={16} />
          <input placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <div className="modal-body" style={{ padding: "8px 16px", minHeight: 300 }}>
        {err && <div className="err">{err}</div>}
        {!users && !err && <Spinner />}
        {users && !list.length && <div className="muted" style={{ textAlign: "center", padding: 40 }}>No one here yet.</div>}
        {list.map((u) => (
          <UserRow key={u.id} user={u} right={extra ? extra(u, setUsers) : <FollowButton user={u} small />} onClick={() => { onClose(); window.dispatchEvent(new CustomEvent("bl:go", { detail: `/${u.username}` })); }} />
        ))}
      </div>
    </Modal>
  );
}
