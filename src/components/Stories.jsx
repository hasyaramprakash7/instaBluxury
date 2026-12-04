import React, { useEffect, useRef, useState } from "react";
import { useApp } from "../lib/store";
import { api } from "../lib/api";
import { timeAgo } from "../lib/format";
import { Avatar, Modal, Spinner, Name } from "./ui";
import * as I from "./Icons";
import { useSoundTrack, soundLabel } from "./Sound";

export function StoryTray({ groups, onReload }) {
  const { me, open, requireAuth } = useApp();
  const mine = groups.find((g) => g.is_me);
  const others = groups.filter((g) => !g.is_me);
  const list = mine ? [mine, ...others] : others;
  return (
    <div className="stories" role="list">
      {!mine && (
        <button className="story-bubble" onClick={() => requireAuth(() => open("create", { kind: "story" }))}>
          <div style={{ position: "relative", padding: 4 }}>
            <Avatar user={me || { username: "+" }} size={58} />
            <span className="story-add">+</span>
          </div>
          <span className="nm ellipsis muted">Your story</span>
        </button>
      )}
      {list.map((g, i) => (
        <button key={g.user.id} className="story-bubble" onClick={() => open("stories", { groups: list, start: i, onDone: onReload })}>
          <div style={{ position: "relative" }}>
            <Avatar user={g.user} size={58} ring seen={g.all_seen} cf={g.has_close_friends} />
            {g.is_me && (
              <span className="story-add" onClick={(e) => { e.stopPropagation(); open("create", { kind: "story" }); }}>+</span>
            )}
          </div>
          <span className="nm ellipsis">{g.is_me ? "Your story" : g.user.username}</span>
        </button>
      ))}
    </div>
  );
}

const DURATION = 5500;
const REACTIONS = ["😂", "😮", "😍", "😢", "👏", "🔥", "🎉", "💯"];

export function StoryViewer({ groups, start = 0, onClose, onDone }) {
  const { me, go, toast, requireAuth } = useApp();
  const [gi, setGi] = useState(start);
  const [si, setSi] = useState(() => {
    const g = groups[start];
    const firstUnseen = g?.items.findIndex((s) => !s.seen);
    return firstUnseen > 0 ? firstUnseen : 0;
  });
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reply, setReply] = useState("");
  const [quick, setQuick] = useState(false);
  const [viewers, setViewers] = useState(null);
  const [liked, setLiked] = useState({});
  const [hl, setHl] = useState(false);
  const vref = useRef();
  const raf = useRef();
  const startT = useRef(0);
  const elapsed = useRef(0);

  const g = groups[gi];
  const s = g?.items[si];
  const storyAudio = useSoundTrack(s, !!s && !paused, false);
  const isVideo = s?.media?.[0]?.type === "video";

  const next = () => {
    if (si < g.items.length - 1) setSi(si + 1);
    else if (gi < groups.length - 1) {
      setGi(gi + 1);
      setSi(0);
    } else close();
  };
  const prev = () => {
    if (si > 0) setSi(si - 1);
    else if (gi > 0) {
      setGi(gi - 1);
      setSi(groups[gi - 1].items.length - 1);
    }
  };
  const close = () => {
    onDone && onDone();
    onClose();
  };

  useEffect(() => {
    if (!s) return;
    elapsed.current = 0;
    setProgress(0);
    if (me && !g.is_me) api(`/stories/${s.id}/view`, { method: "POST" }).catch(() => {});
    s.seen = true;
  }, [gi, si]);

  useEffect(() => {
    if (!s) return;
    const effectivePause = paused || quick || viewers || hl || reply.length > 0;
    if (effectivePause) {
      vref.current?.pause();
      return;
    }
    if (isVideo) vref.current?.play().catch(() => {});
    startT.current = performance.now() - elapsed.current;
    const tick = (t) => {
      let pct;
      if (isVideo && vref.current?.duration) pct = vref.current.currentTime / vref.current.duration;
      else {
        elapsed.current = t - startT.current;
        pct = elapsed.current / DURATION;
      }
      setProgress(Math.min(1, pct));
      if (pct >= 1) next();
      else raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [gi, si, paused, quick, viewers, hl, reply.length > 0]);

  useEffect(() => {
    const k = (e) => {
      if (e.target.tagName === "INPUT") return;
      if (e.key === "ArrowRight") next();
      if (e.key === "ArrowLeft") prev();
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  if (!s) return null;

  const sendReply = (text, emoji) =>
    requireAuth(async () => {
      try {
        await api(`/stories/${s.id}/reply`, { method: "POST", body: emoji ? { emoji } : { text } });
        toast("Sent");
        setReply("");
        setQuick(false);
      } catch (e) {
        toast(e.message);
      }
    });
  const like = () =>
    requireAuth(async () => {
      setLiked((l) => ({ ...l, [s.id]: !(l[s.id] ?? s.liked) }));
      await api(`/posts/${s.id}/like`, { method: "POST" }).catch(() => {});
    });
  const del = async () => {
    if (!confirm("Delete this story?")) return;
    await api(`/posts/${s.id}`, { method: "DELETE" });
    g.items.splice(si, 1);
    toast("Story deleted");
    if (!g.items.length) close();
    else setSi(Math.min(si, g.items.length - 1));
  };
  const isLiked = liked[s.id] ?? s.liked;
  const meta = s.story_meta || {};

  return (
    <div className="sv-bg" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <button className="x-close" onClick={close} aria-label="Close"><I.Close size={28} /></button>
      {(gi > 0 || si > 0) && <button className="sv-nav" style={{ left: "calc(50% - min(46dvh, 430px) * 0.5625 - 50px)" }} onClick={prev}><I.ChevronL size={18} /></button>}
      <button className="sv-nav" style={{ right: "calc(50% - min(46dvh, 430px) * 0.5625 - 50px)" }} onClick={next}><I.ChevronR size={18} /></button>
      <div className="sv" onMouseDown={() => setPaused(true)} onMouseUp={() => setPaused(false)} onTouchStart={() => setPaused(true)} onTouchEnd={() => setPaused(false)}>
        <div className="sv-bars">
          {g.items.map((it, i) => (
            <div key={it.id}><i style={{ width: `${i < si ? 100 : i === si ? progress * 100 : 0}%` }} /></div>
          ))}
        </div>
        <div className="sv-top">
          <Avatar user={g.user} size={32} onClick={() => go(`/${g.user.username}`)} />
          <Name user={g.user} className="bold" onClick={() => go(`/${g.user.username}`)} />
          <span style={{ opacity: 0.75 }}>{timeAgo(s.created)}</span>
          {s.close_friends && <span className="sv-cf">Close friends</span>}
          {s.sound && <span className="sv-audio ellipsis" onClick={(e) => { e.stopPropagation(); go(`/audio/${s.sound.id}`); }}><I.Music size={11} /> {soundLabel(s)}</span>}
          <div className="grow" />
          {isVideo && (
            <button className="icon-btn" onClick={(e) => { e.stopPropagation(); if (vref.current) vref.current.muted = !vref.current.muted; setPaused((p) => p); }}>
              <I.VolumeOn size={20} />
            </button>
          )}
          <button className="icon-btn" onClick={(e) => { e.stopPropagation(); setPaused(!paused); }}>{paused ? <I.Play size={18} /> : <I.Pause size={18} />}</button>
          {g.is_me && <button className="icon-btn" onClick={del} aria-label="Delete story"><I.Trash size={20} /></button>}
          <button className="icon-btn mobile-only" onClick={(e) => { e.stopPropagation(); close(); }} aria-label="Close"><I.Close size={22} /></button>
        </div>
        {isVideo ? (
          <video ref={vref} className="sv-media" src={s.media[0].url} poster={s.media[0].thumb_url || undefined} playsInline autoPlay muted={storyAudio} onEnded={next} />
        ) : (
          <img className="sv-media" src={s.media[0]?.url} alt="Story" draggable="false" />
        )}
        {meta.text && isVideo && (
          <div className="sv-text" style={{ top: `${(meta.y ?? 0.5) * 100}%`, color: meta.color || "#fff" }}>{meta.text}</div>
        )}
        {meta.shared_post && (
          <button className="btn sm" style={{ position: "absolute", left: "50%", bottom: 90, transform: "translateX(-50%)", zIndex: 6, background: "rgba(255,255,255,.9)", color: "#000" }} onClick={() => { close(); go(`/p/${meta.shared_post}`); }}>
            View post
          </button>
        )}
        {meta.link && (
          <a href={meta.link} target="_blank" rel="noopener noreferrer" className="btn sm" style={{ position: "absolute", left: "50%", bottom: 130, transform: "translateX(-50%)", zIndex: 6, background: "#fff", color: "#0a84ff" }}>
            <I.LinkIc size={14} /> {meta.link.replace(/^https?:\/\//, "").slice(0, 28)}
          </a>
        )}
        <div className="sv-tap l" onClick={prev} />
        <div className="sv-tap r" onClick={next} />
        {quick && (
          <div className="sv-quick" onMouseDown={(e) => e.stopPropagation()}>
            {REACTIONS.map((r) => <button key={r} onClick={() => sendReply(null, r)}>{r}</button>)}
          </div>
        )}
        <div className="sv-bottom" onMouseDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()}>
          {g.is_me ? (
            <>
              <button className="sv-viewers-btn" onClick={() => api(`/stories/${s.id}/viewers`).then((r) => setViewers(r.viewers))}>
                <I.Eye size={20} />
                {s.view_count || 0} viewers
              </button>
              <div className="grow" />
              <button className="sv-viewers-btn" onClick={() => setHl(true)}><I.Star size={20} />Highlight</button>
            </>
          ) : (
            <>
              <input
                placeholder={`Reply to ${g.user.username}…`}
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                onFocus={() => !reply && setQuick(true)}
                onKeyDown={(e) => e.key === "Enter" && reply.trim() && sendReply(reply)}
              />
              {reply.trim() ? (
                <button className="btn ghost" style={{ color: "#fff" }} onClick={() => sendReply(reply)}>Send</button>
              ) : (
                <>
                  <button className="icon-btn" onClick={like} aria-label="Like story">{isLiked ? <span style={{ color: "#ff3040" }}><I.Heart on /></span> : <I.Heart />}</button>
                  <button className="icon-btn" onClick={() => setQuick(!quick)} aria-label="Quick reactions"><I.Send /></button>
                </>
              )}
            </>
          )}
        </div>
      </div>
      {viewers && (
        <Modal title="Viewers" onClose={() => setViewers(null)}>
          <div className="modal-body" style={{ padding: 12, minHeight: 200 }}>
            {!viewers.length && <div className="muted" style={{ textAlign: "center", padding: 30 }}>No viewers yet.</div>}
            {viewers.map((v) => (
              <div key={v.id} className="user-row">
                <Avatar user={v} size={40} />
                <div className="grow"><Name user={v} className="bold" /><div className="muted small">{timeAgo(v.viewed, true)}</div></div>
                {v.liked && <span style={{ color: "#ff3040" }}><I.Heart on size={16} /></span>}
                {v.reaction && <span style={{ fontSize: 20 }}>{v.reaction}</span>}
              </div>
            ))}
          </div>
        </Modal>
      )}
      {hl && <HighlightPicker story={s} onClose={() => setHl(false)} />}
    </div>
  );
}

function HighlightPicker({ story, onClose }) {
  const { me, toast } = useApp();
  const [list, setList] = useState(null);
  const [title, setTitle] = useState("");
  useEffect(() => {
    api(`/users/${me.id}/highlights`).then((r) => setList(r.highlights));
  }, []);
  const add = async (h) => {
    await api("/highlights", { method: "POST", body: { highlight_id: h?.id, title: h?.title || title || "Highlights", story_ids: [story.id] } });
    toast("Added to highlight");
    onClose();
  };
  return (
    <Modal title="Add to highlights" onClose={onClose}>
      <div className="modal-body" style={{ padding: 16 }}>
        {!list ? <Spinner /> : (
          <div className="row" style={{ gap: 16, overflowX: "auto", marginBottom: 16 }}>
            {list.map((h) => (
              <button key={h.id} className="hl" onClick={() => add(h)}>
                <div className="hl-c">{h.cover_url ? <img src={h.cover_url} /> : <div />}</div>
                <span className="ellipsis">{h.title}</span>
              </button>
            ))}
          </div>
        )}
        <div className="row">
          <input className="input" placeholder="New highlight name" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={30} />
          <button className="btn primary" onClick={() => add(null)}>Add</button>
        </div>
      </div>
    </Modal>
  );
}
