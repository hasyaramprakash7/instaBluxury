import React, { useEffect, useRef, useState } from "react";
import { useApp, usePost, usePostActions } from "../lib/store";
import { api } from "../lib/api";
import { compact, RichText } from "../lib/format";
import { Avatar, Name, FollowButton, Spinner, Modal } from "../components/ui";
import { useMuted, useVideoSource } from "../components/Media";
import { CommentsPanel } from "../components/PostDetail";
import { useSoundTrack, soundLabel, ProductStrip } from "../components/Sound";
import * as I from "../components/Icons";

// One full-screen item (reel, video post, photo or carousel) in the vertical player.
export function Reel({ post: initial, active, onVisible, root }) {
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
  const [slide, setSlide] = useState(0);
  const watch = useRef(0);
  const lastTap = useRef(0);
  const media = post.media || [];
  const m = media[slide] || media[0] || {};
  const isVideo = m.type === "video";
  const external = useSoundTrack(post, active && !paused, muted);
  useVideoSource(ref, isVideo ? m.url : null, isVideo ? m.hls_url : null);

  useEffect(() => {
    const io = new IntersectionObserver(([e]) => e.isIntersecting && e.intersectionRatio > 0.6 && onVisible(), { threshold: [0.6], root: root?.current || null });
    io.observe(wrap.current);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!active) return;
    setPaused(false);
    const t0 = Date.now();
    return () => {
      watch.current = Date.now() - t0;
      if (watch.current > 1000) api(`/posts/${post.id}/view`, { method: "POST", body: { watch_ms: watch.current } }).catch(() => {});
    };
  }, [active]);

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (active && !paused) {
      v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
    } else v.pause();
  }, [active, paused, slide, m.url]);

  useEffect(() => {
    if (ref.current) ref.current.muted = muted || external;
  }, [muted, external, slide]);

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
      if (lastTap.current === t) setPaused((p) => !p);
    }, 290);
  };
  const toAudio = (e) => {
    e?.stopPropagation();
    if (post.sound) go(`/audio/${post.sound.id}`);
  };

  if (post.removed) return null;
  return (
    <div className="reel-wrap" ref={wrap}>
      <div className="reel">
        {isVideo ? (
          <video key={m.url} ref={ref} poster={m.thumb_url || undefined} loop playsInline muted={muted || external} preload={active ? "auto" : "metadata"} onClick={tap}
            onTimeUpdate={(e) => setPct(e.currentTarget.currentTime / (e.currentTarget.duration || 1))} />
        ) : (
          <img src={m.url} alt={post.alt_text || ""} onClick={tap} />
        )}
        {media.length > 1 && (
          <>
            {slide > 0 && <button className="car-btn l" onClick={() => setSlide(slide - 1)} aria-label="Previous"><I.ChevronL size={18} /></button>}
            {slide < media.length - 1 && <button className="car-btn r" onClick={() => setSlide(slide + 1)} aria-label="Next"><I.ChevronR size={18} /></button>}
            <div className="car-dots" style={{ bottom: 6 }}>{media.map((_, i) => <i key={i} className={i === slide ? "on" : ""} />)}</div>
          </>
        )}
        <div className="shade" />
        {paused && (
          <div className="play-ind">
            {(post.sound || post.music) && (
              <button className="audio-chip" onClick={toAudio}><I.Music size={13} /><span className="ellipsis">{soundLabel(post)}</span>{post.sound && <I.ChevronR size={13} />}</button>
            )}
            <div onClick={() => setPaused(false)}><I.Play size={30} /></div>
          </div>
        )}
        {burst > 0 && (
          <div className="heart-burst" key={burst}>
            <svg width="100" height="100" viewBox="0 0 24 24"><path fill="#fff" d="M16.8 2.8c-2 0-3.8 1-4.8 2.7-1-1.7-2.8-2.7-4.8-2.7C4 2.8 1.6 5.3 1.6 8.6c0 3.4 2.9 5.9 7.3 9.8l2.5 2.2c.3.3.8.3 1.2 0l2.5-2.2c4.4-3.9 7.3-6.4 7.3-9.8 0-3.3-2.4-5.8-5.6-5.8Z" /></svg>
          </div>
        )}
        {(isVideo || external) && (
          <button className="mute-pill" style={{ top: 14, bottom: "auto", right: 14 }} onClick={() => setMuted(!muted)} aria-label={muted ? "Unmute" : "Mute"}>
            {muted ? <I.VolumeOff size={14} /> : <I.VolumeOn size={14} />}
          </button>
        )}
        <div className="reel-info">
          <div className="row" style={{ gap: 8 }}>
            <Avatar user={post.user} size={32} onClick={() => go(`/${post.user.username}`)} />
            <Name user={post.user} className="bold" onClick={() => go(`/${post.user.username}`)} />
            {post.collab && <span>& <Name user={post.collab} className="bold" onClick={() => go(`/${post.collab?.username}`)} /></span>}
            {!post.is_mine && !post.following && <FollowButtonInline user={post.user} />}
          </div>
          {post.sponsored && <div className="small" style={{ marginTop: 4 }}>Sponsored</div>}
          {post.caption && (
            <div className={"reel-cap" + (capOpen ? " open" : "")} onClick={() => setCapOpen(!capOpen)}>
              <RichText text={post.caption} go={go} />
            </div>
          )}
          <ProductStrip post={post} dark />
          <div className="music-row" onClick={toAudio} style={{ cursor: post.sound ? "pointer" : "default" }}>
            <I.Music size={13} />
            <div className="marq"><span>{soundLabel(post)}</span></div>
            {post.location && <span style={{ opacity: 0.85 }}>• {post.location}</span>}
          </div>
          {post.sponsored && (
            <button className="btn sm" style={{ marginTop: 10, background: "rgba(255,255,255,.92)", color: "#00573a", width: "100%" }}
              onClick={async () => { const r = await api(`/ads/${post.sponsored?.ad_id}/click`, { method: "POST" }).catch(() => ({})); const u = r.url || post.sponsored?.cta_url; u ? window.open(u, "_blank", "noopener") : go(`/${post.user.username}`); }}>
              {post.sponsored?.cta_label}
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
        <button className={"disc" + (active && !paused ? " spin" : "")} onClick={toAudio} aria-label="Audio" title={soundLabel(post)}>
          {post.sound?.cover_url ? <img src={post.sound.cover_url} alt="" /> : <Avatar user={post.user} size={26} />}
        </button>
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

function useArrowKeys(boxRef) {
  useEffect(() => {
    const k = (e) => {
      if (["INPUT", "TEXTAREA"].includes(e.target.tagName)) return;
      const box = boxRef.current;
      if (!box) return;
      if (e.key === "ArrowDown") { e.preventDefault(); box.scrollBy({ top: box.clientHeight, behavior: "smooth" }); }
      if (e.key === "ArrowUp") { e.preventDefault(); box.scrollBy({ top: -box.clientHeight, behavior: "smooth" }); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
}

// Full-screen vertical viewer opened from Home, Profile, Explore, hashtag and audio grids.
// `items` are shown first starting at `index`; when `more` is set, ranked reels continue after them.
export function ReelViewer({ items: initial, index = 0, title, more = false, onClose }) {
  const box = useRef(null);
  const [items, setItems] = useState(initial);
  const [active, setActive] = useState(index);
  const [page, setPage] = useState(0);
  const [done, setDone] = useState(!more);
  const loading = useRef(false);
  useArrowKeys(box);
  useEffect(() => {
    const el = box.current?.children[index];
    if (el) box.current.scrollTop = el.offsetTop;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const esc = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", esc); };
  }, []);
  useEffect(() => {
    if (done || loading.current || active < items.length - 3) return;
    loading.current = true;
    api(`/reels?page=${page}`).then((r) => {
      setItems((prev) => [...prev, ...r.items.filter((x) => !prev.some((y) => y.id === x.id))]);
      setPage(page + 1);
      if (!r.has_more) setDone(true);
    }).catch(() => setDone(true)).finally(() => (loading.current = false));
  }, [active, items.length]);
  return (
    <div className="viewer">
      <div className="viewer-top">
        <button className="icon-btn" onClick={onClose} aria-label="Back"><I.Back size={26} /></button>
        <b className="ellipsis">{title || "Reels"}</b>
      </div>
      <div className="reels" ref={box}>
        {items.map((p, i) => (
          <Reel key={p.id + (p.sponsored ? "ad" + i : "")} post={p} active={i === active} onVisible={() => setActive(i)} root={box} />
        ))}
      </div>
    </div>
  );
}

export default function Reels({ startId }) {
  const { open, requireAuth } = useApp();
  const box = useRef(null);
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
  useArrowKeys(box);

  return (
    <div className="reels" ref={box}>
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
