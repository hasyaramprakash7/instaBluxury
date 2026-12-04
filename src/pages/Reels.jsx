import React, { useEffect, useRef, useState } from "react";
import { useApp, usePost, usePostActions } from "../lib/store";
import { api } from "../lib/api";
import { compact, RichText } from "../lib/format";
import { Avatar, Name, FollowButton, Spinner, Modal } from "../components/ui";
import { useMuted, useVideoSource } from "../components/Media";
import { CommentsPanel } from "../components/PostDetail";
import * as I from "../components/Icons";

function Reel({ post: initial, active, onVisible }) {
  const [post] = usePost(initial);
  const { go, open } = useApp();
  const { like, save } = usePostActions();
  const ref = useRef();
  const wrap = useRef();
  const [muted, setMuted] = useMuted();
  const [paused, setPaused] = useState(false);
  const [pct, setPct] = useState(0);
  const [capOpen, setCapOpen] = useState(false);
  const [comments, setComments] = useState(false);
  const [burst, setBurst] = useState(0);
  const watch = useRef(0);
  const lastTap = useRef(0);
  const m = post.media?.[0] || {};
  useVideoSource(ref, m.type === "video" ? m.url : null, m.type === "video" ? m.hls_url : null);

  useEffect(() => {
    const io = new IntersectionObserver(([e]) => e.isIntersecting && e.intersectionRatio > 0.7 && onVisible(), { threshold: [0.7] });
    io.observe(wrap.current);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (active) {
      v.currentTime = 0;
      v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
      setPaused(false);
      const t0 = Date.now();
      return () => {
        watch.current = Date.now() - t0;
        if (watch.current > 1000) api(`/posts/${post.id}/view`, { method: "POST", body: { watch_ms: watch.current } }).catch(() => {});
      };
    } else v.pause();
  }, [active]);

  useEffect(() => {
    if (ref.current) ref.current.muted = muted;
  }, [muted]);

  const tap = () => {
    const t = Date.now();
    if (t - lastTap.current < 280) {
      like(post, true);
      setBurst((b) => b + 1);
      lastTap.current = 0;
      return;
    }
    lastTap.current = t;
    setTimeout(() => {
      if (lastTap.current === t) {
        const v = ref.current;
        if (!v) return;
        if (v.paused) { v.play(); setPaused(false); } else { v.pause(); setPaused(true); }
      }
    }, 290);
  };

  if (post.removed) return null;
  return (
    <div className="reel-wrap" ref={wrap}>
      <div className="reel">
        {m.type === "video" ? (
          <video ref={ref} poster={m.thumb_url || undefined} loop playsInline muted={muted} preload={active ? "auto" : "metadata"} onClick={tap}
            onTimeUpdate={(e) => setPct(e.currentTarget.currentTime / (e.currentTarget.duration || 1))} />
        ) : (
          <img src={m.url} alt="" onClick={tap} />
        )}
        <div className="shade" />
        {paused && <div className="play-ind"><div><I.Play size={30} /></div></div>}
        {burst > 0 && (
          <div className="heart-burst" key={burst}>
            <svg width="100" height="100" viewBox="0 0 24 24"><path fill="#fff" d="M16.8 2.8c-2 0-3.8 1-4.8 2.7-1-1.7-2.8-2.7-4.8-2.7C4 2.8 1.6 5.3 1.6 8.6c0 3.4 2.9 5.9 7.3 9.8l2.5 2.2c.3.3.8.3 1.2 0l2.5-2.2c4.4-3.9 7.3-6.4 7.3-9.8 0-3.3-2.4-5.8-5.6-5.8Z" /></svg>
          </div>
        )}
        <button className="mute-pill" style={{ top: 14, bottom: "auto", right: 14 }} onClick={() => setMuted(!muted)} aria-label={muted ? "Unmute" : "Mute"}>
          {muted ? <I.VolumeOff size={14} /> : <I.VolumeOn size={14} />}
        </button>
        <div className="reel-info">
          <div className="row" style={{ gap: 8 }}>
            <Avatar user={post.user} size={32} onClick={() => go(`/${post.user.username}`)} />
            <Name user={post.user} className="bold" onClick={() => go(`/${post.user.username}`)} />
            {post.collab && <span>& <Name user={post.collab} className="bold" onClick={() => go(`/${post.collab?.username}`)} /></span>}
            {!post.is_mine && !post.following && (
              <FollowButtonInline user={post.user} />
            )}
          </div>
          {post.sponsored && <div className="small" style={{ marginTop: 4 }}>Sponsored</div>}
          {post.caption && (
            <div className={"reel-cap" + (capOpen ? " open" : "")} onClick={() => setCapOpen(!capOpen)}>
              <RichText text={post.caption} go={go} />
            </div>
          )}
          <div className="music-row">
            <I.Music size={13} />
            <div className="marq"><span>{post.music || `${post.user.username} • Original audio`}</span></div>
            {post.location && <span style={{ opacity: 0.85 }}>• {post.location}</span>}
          </div>
          {post.sponsored && (
            <button className="btn sm" style={{ marginTop: 10, background: "rgba(255,255,255,.9)", color: "#000", width: "100%" }}
              onClick={async () => { const r = await api(`/ads/${post.sponsored?.ad_id}/click`, { method: "POST" }).catch(() => ({})); const u = r.url || post.sponsored?.cta_url; u ? window.open(u, "_blank", "noopener") : go(`/${post.user.username}`); }}>
              {post.sponsored.cta_label}
            </button>
          )}
        </div>
        <div className="reel-progress"><i style={{ width: `${pct * 100}%` }} /></div>
      </div>
      <div className="reel-side">
        <button onClick={() => like(post)} aria-label="Like">
          {post.liked ? <span className="liked-heart"><I.Heart on size={28} /></span> : <I.Heart size={28} />}
          {!post.hide_likes && compact(post.like_count)}
        </button>
        {!post.comments_off && (
          <button onClick={() => setComments(true)} aria-label="Comments"><I.Comment size={28} />{compact(post.comment_count)}</button>
        )}
        <button onClick={() => open("share", { post })} aria-label="Share"><I.Send size={28} />{post.share_count ? compact(post.share_count) : ""}</button>
        <button onClick={() => save(post)} aria-label="Save"><I.Bookmark on={post.saved} size={26} /></button>
        <button onClick={() => open("postMenu", { post })} aria-label="More"><I.More size={24} /></button>
        <div className="disc"><Avatar user={post.user} size={24} /></div>
      </div>
      {comments && (
        <Modal title="Comments" onClose={() => setComments(false)} className="reel-comments">
          <div style={{ display: "flex", flexDirection: "column", minHeight: "60dvh", maxHeight: "75dvh" }}>
            <CommentsPanel post={post} />
          </div>
        </Modal>
      )}
    </div>
  );
}

function FollowButtonInline({ user }) {
  const { requireAuth } = useApp();
  const [st, setSt] = useState(null);
  if (st?.following) return null;
  return (
    <button className="follow-out" onClick={() => requireAuth(async () => setSt(await api(`/users/${user.id}/follow`, { method: "POST" })))}>
      {st?.requested ? "Requested" : "Follow"}
    </button>
  );
}

export default function Reels({ startId }) {
  const { open, requireAuth } = useApp();
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const load = async (p) => {
    if (loading) return;
    setLoading(true);
    const r = await api(`/reels?page=${p}${startId && p === 0 ? `&start=${startId}` : ""}`).catch(() => null);
    if (r) {
      setItems((prev) => (p === 0 ? r.items : [...prev, ...r.items.filter((x) => !prev.some((y) => y.id === x.id && !x.sponsored))]));
      setHasMore(r.has_more);
      setPage(p + 1);
    }
    setLoading(false);
  };
  useEffect(() => {
    load(0);
  }, [startId]);
  useEffect(() => {
    if (active >= items.length - 3 && hasMore && !loading) load(page);
  }, [active, items.length]);

  useEffect(() => {
    const k = (e) => {
      if (["INPUT", "TEXTAREA"].includes(e.target.tagName)) return;
      const box = document.querySelector(".reels");
      if (!box) return;
      if (e.key === "ArrowDown") { e.preventDefault(); box.scrollBy({ top: box.clientHeight, behavior: "smooth" }); }
      if (e.key === "ArrowUp") { e.preventDefault(); box.scrollBy({ top: -box.clientHeight, behavior: "smooth" }); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  return (
    <div className="reels">
      {items.map((p, i) => (
        <Reel key={p.id + (p.sponsored ? "ad" + i : "")} post={p} active={i === active} onVisible={() => setActive(i)} />
      ))}
      {loading && <div className="reel-wrap"><Spinner /></div>}
      {!loading && !items.length && (
        <div className="reel-wrap" style={{ flexDirection: "column" }}>
          <I.Reels size={64} sw={1} />
          <h3>No reels yet</h3>
          <button className="btn primary" onClick={() => requireAuth(() => open("create", { kind: "reel" }))}>Create a reel</button>
        </div>
      )}
    </div>
  );
}

export { FollowButton };
