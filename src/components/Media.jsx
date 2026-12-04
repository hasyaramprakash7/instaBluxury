import React, { useEffect, useRef, useState } from "react";
import * as I from "./Icons";
import { useSoundTrack, usesExternalSound } from "./Sound";

// Global mute preference shared by all videos (like the app's sound toggle)
// Browsers block sound until the user interacts, so videos start muted and switch to sound
// on the first tap anywhere (like the app). The user's own mute choice is remembered after that.
let globalMuted = true;
let userChose = false;
const muteBus = new EventTarget();
export const setGlobalMuted = (m, byUser = true) => {
  if (byUser) userChose = true;
  globalMuted = m;
  muteBus.dispatchEvent(new Event("m"));
};
if (typeof window !== "undefined") {
  const unlock = () => {
    window.removeEventListener("pointerdown", unlock, true);
    window.removeEventListener("keydown", unlock, true);
    if (!userChose) setGlobalMuted(false, false);
  };
  window.addEventListener("pointerdown", unlock, true);
  window.addEventListener("keydown", unlock, true);
}
export function useMuted() {
  const [m, setM] = useState(globalMuted);
  useEffect(() => {
    const h = () => setM(globalMuted);
    muteBus.addEventListener("m", h);
    return () => muteBus.removeEventListener("m", h);
  }, []);
  return [m, setGlobalMuted];
}

// Adaptive HLS (Cloudflare Stream) with MP4 fallback: native HLS on Safari/iOS,
// hls.js (lazy-loaded) elsewhere, and the R2 MP4 if HLS is missing or fails.
export function useVideoSource(ref, src, hls) {
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    let player = null;
    let dead = false;
    const mp4 = () => { if (v.getAttribute("src") !== src) { v.src = src; v.load(); } };
    if (!hls) { mp4(); return; }
    if (v.canPlayType("application/vnd.apple.mpegurl")) {
      const fail = () => { v.removeEventListener("error", fail); mp4(); };
      v.addEventListener("error", fail);
      v.src = hls;
      return () => v.removeEventListener("error", fail);
    }
    import("hls.js").then(({ default: Hls }) => {
      if (dead) return;
      if (!Hls.isSupported()) return mp4();
      player = new Hls({ capLevelToPlayerSize: true, startLevel: -1, maxBufferLength: 20 });
      player.on(Hls.Events.ERROR, (_, d) => {
        if (d.fatal) { player.destroy(); player = null; mp4(); }
      });
      player.loadSource(hls);
      player.attachMedia(v);
    }).catch(mp4);
    return () => { dead = true; player?.destroy(); };
  }, [src, hls]);
}

// Plays only while ≥60% visible; reports watch time for the ranking signal.
export function AutoVideo({ src, hls, poster, className, loop = true, onWatch, active = true, onClick, fit, controlsRef, onTime, forceMute = false }) {
  const ref = useRef(null);
  const [muted] = useMuted();
  const watch = useRef({ start: 0, total: 0 });
  useVideoSource(ref, src, hls);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (controlsRef) controlsRef.current = v;
    const flush = () => {
      if (watch.current.start) {
        watch.current.total += Date.now() - watch.current.start;
        watch.current.start = 0;
      }
    };
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.intersectionRatio >= 0.6 && active) {
          v.play().catch(() => {
            v.muted = true;
            v.play().catch(() => {});
          });
          watch.current.start = Date.now();
        } else {
          v.pause();
          flush();
          if (watch.current.total > 800 && onWatch) onWatch(watch.current.total);
        }
      },
      { threshold: [0, 0.6, 1] }
    );
    io.observe(v);
    return () => {
      io.disconnect();
      flush();
      if (watch.current.total > 800 && onWatch) onWatch(watch.current.total);
    };
  }, [src, active]);
  useEffect(() => {
    if (ref.current) ref.current.muted = muted || forceMute;
  }, [muted, forceMute]);
  return (
    <video
      ref={ref}
      className={className}
      poster={poster || undefined}
      muted={muted || forceMute}
      loop={loop}
      playsInline
      preload="metadata"
      onClick={onClick}
      onTimeUpdate={onTime ? (e) => onTime(e.currentTarget.currentTime / (e.currentTarget.duration || 1)) : undefined}
      style={fit ? { objectFit: fit } : undefined}
    />
  );
}

export function MediaCarousel({ post, onDoubleTap, onOpen, contain, onWatch, aspect }) {
  const [idx, setIdx] = useState(0);
  const [burst, setBurst] = useState(0);
  const [muted, setMuted] = useMuted();
  const [showTags, setShowTags] = useState(false);
  const lastTap = useRef(0);
  const touch = useRef(null);
  const box = useRef(null);
  const [visible, setVisible] = useState(false);
  const external = usesExternalSound(post);
  useEffect(() => {
    if (!external || !box.current) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.intersectionRatio >= 0.6), { threshold: [0, 0.6, 1] });
    io.observe(box.current);
    return () => io.disconnect();
  }, [external]);
  useSoundTrack(post, external && visible, muted);
  const media = post.media || [];
  const n = media.length;
  const first = media[0] || {};
  const ratio = aspect || (first.width && first.height ? Math.max(0.8, Math.min(1.91, first.width / first.height)) : 1);

  const tap = () => {
    const t = Date.now();
    if (t - lastTap.current < 300) {
      setBurst((b) => b + 1);
      onDoubleTap && onDoubleTap();
      lastTap.current = 0;
    } else {
      lastTap.current = t;
      // Single tap on a video opens it full screen like a reel
      if (onOpen && media[idx]?.type === "video") setTimeout(() => lastTap.current === t && onOpen(), 300);
    }
  };
  const onTouchStart = (e) => (touch.current = e.touches[0].clientX);
  const onTouchEnd = (e) => {
    if (touch.current == null) return;
    const dx = e.changedTouches[0].clientX - touch.current;
    if (dx < -40 && idx < n - 1) setIdx(idx + 1);
    if (dx > 40 && idx > 0) setIdx(idx - 1);
    touch.current = null;
  };
  const cur = media[idx] || {};

  return (
    <div ref={box} className={"media-box" + (contain ? " contain" : "")} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <div className="media-track" style={{ transform: `translateX(-${idx * 100}%)` }} onClick={tap}>
        {media.map((m, i) => (
          <div className="media-slide" key={i} style={contain ? undefined : { aspectRatio: String(ratio) }}>
            {m.type === "video" ? (
              <AutoVideo src={m.url} hls={m.hls_url} poster={m.thumb_url} active={i === idx} onWatch={i === 0 ? onWatch : undefined} forceMute={external} />
            ) : (
              <img src={m.url} alt={post.alt_text || `Photo by ${post.user?.username}`} loading="lazy" draggable="false" />
            )}
          </div>
        ))}
      </div>
      {burst > 0 && (
        <div className="heart-burst" key={burst}>
          <svg width="96" height="96" viewBox="0 0 24 24">
            <defs>
              <linearGradient id={"hb" + post.id} x1="0" y1="1" x2="1" y2="0">
                <stop offset="0" stopColor="#ff3040" />
                <stop offset="1" stopColor="#ff6aa0" />
              </linearGradient>
            </defs>
            <path fill={`url(#hb${post.id})`} d="M16.8 2.8c-2 0-3.8 1-4.8 2.7-1-1.7-2.8-2.7-4.8-2.7C4 2.8 1.6 5.3 1.6 8.6c0 3.4 2.9 5.9 7.3 9.8l2.5 2.2c.3.3.8.3 1.2 0l2.5-2.2c4.4-3.9 7.3-6.4 7.3-9.8 0-3.3-2.4-5.8-5.6-5.8Z" />
          </svg>
        </div>
      )}
      {n > 1 && <div className="car-count">{idx + 1}/{n}</div>}
      {idx > 0 && <button className="car-btn l" onClick={() => setIdx(idx - 1)} aria-label="Previous"><I.ChevronL size={16} /></button>}
      {idx < n - 1 && <button className="car-btn r" onClick={() => setIdx(idx + 1)} aria-label="Next"><I.ChevronR size={16} /></button>}
      {n > 1 && (
        <div className="car-dots">
          {media.map((_, i) => <i key={i} className={i === idx ? "on" : ""} />)}
        </div>
      )}
      {(cur.type === "video" || external) && (
        <button className="mute-pill" onClick={(e) => { e.stopPropagation(); setMuted(!muted); }} aria-label={muted ? "Unmute" : "Mute"}>
          {muted ? <I.VolumeOff size={14} /> : <I.VolumeOn size={14} />}
        </button>
      )}
      {post.tags?.length > 0 && (
        <>
          <button className="tag-pill" onClick={(e) => { e.stopPropagation(); setShowTags(!showTags); }} aria-label="Tagged people"><I.UserIc size={14} /></button>
          {showTags && (
            <div style={{ position: "absolute", left: 12, bottom: 48, display: "flex", flexDirection: "column", gap: 6, zIndex: 4 }}>
              {post.tags.map((t) => (
                <a key={t.id} href={`/${t.username}`} onClick={(e) => { e.preventDefault(); e.stopPropagation(); window.dispatchEvent(new CustomEvent("bl:go", { detail: `/${t.username}` })); }}
                  style={{ background: "rgba(0,0,0,.8)", color: "#fff", padding: "6px 10px", borderRadius: 6, fontWeight: 600, fontSize: 13 }}>
                  {t.username}
                </a>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
