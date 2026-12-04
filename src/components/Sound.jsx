// Audio library UI: soundtrack playback for posts, the audio picker, audio page and product tags.
import React, { useEffect, useRef, useState } from "react";
import { useApp } from "../lib/store";
import { api } from "../lib/api";
import { compact } from "../lib/format";
import { Modal, Spinner, PostTile, Empty } from "./ui";
import * as I from "./Icons";

// A post whose sound came from the library (not its own recording) plays that track alongside the media.
export const usesExternalSound = (post) => !!(post?.sound && post.sound.source_post_id !== post.id && post.sound.audio_url);

let current = null; // only one soundtrack plays at a time
export function useSoundTrack(post, playing, muted) {
  const ref = useRef(null);
  const external = usesExternalSound(post);
  useEffect(() => {
    if (!external) return;
    const a = new Audio(post.sound.audio_url);
    a.loop = true;
    a.preload = "auto";
    a.currentTime = post.sound_start || 0;
    ref.current = a;
    return () => {
      a.pause();
      a.src = "";
      if (current === a) current = null;
    };
  }, [external, post?.sound?.audio_url]);
  useEffect(() => {
    const a = ref.current;
    if (!a) return;
    a.muted = muted;
    if (playing) {
      if (current && current !== a) current.pause();
      current = a;
      a.play().catch(() => {});
    } else a.pause();
  }, [playing, muted, external]);
  return external;
}

export function soundLabel(post) {
  if (post.sound) return `${post.sound.username} · ${post.sound.title}`;
  return post.music || `${post.user?.username} · Original audio`;
}

// ---------- Audio picker (create flow) ----------
export function SoundPicker({ value, onPick, onClose }) {
  const [tab, setTab] = useState("trending");
  const [q, setQ] = useState("");
  const [list, setList] = useState(null);
  const [playing, setPlaying] = useState(null);
  const audio = useRef(null);
  useEffect(() => {
    setList(null);
    const t = setTimeout(() => {
      const url = tab === "saved" && !q ? "/sounds/saved" : `/sounds${q ? `?q=${encodeURIComponent(q)}` : ""}`;
      api(url).then((r) => setList(r.sounds)).catch(() => setList([]));
    }, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [tab, q]);
  useEffect(() => () => audio.current?.pause(), []);
  const preview = (s) => {
    if (playing === s.id) {
      audio.current?.pause();
      return setPlaying(null);
    }
    audio.current?.pause();
    audio.current = new Audio(s.audio_url);
    audio.current.play().catch(() => {});
    audio.current.onended = () => setPlaying(null);
    setPlaying(s.id);
  };
  return (
    <Modal title="Add audio" onClose={onClose} className="sound-picker">
      <div style={{ padding: "10px 16px 0" }}>
        <input className="input" placeholder="Search audio or creators" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        <div className="seg" style={{ margin: "10px 0 4px" }}>
          <button className={tab === "trending" ? "on" : ""} onClick={() => setTab("trending")}>For you</button>
          <button className={tab === "saved" ? "on" : ""} onClick={() => setTab("saved")}>Saved</button>
        </div>
      </div>
      <div className="modal-body" style={{ padding: "4px 8px 12px", minHeight: 260 }}>
        {value && (
          <button className="sound-row" onClick={() => { audio.current?.pause(); onPick(null); }}>
            <div className="sound-cover"><I.Close size={18} /></div>
            <div className="grow"><div className="bold">Remove audio</div><div className="muted small">Use the video's original sound</div></div>
          </button>
        )}
        {!list ? <Spinner /> : !list.length ? (
          <div className="muted" style={{ textAlign: "center", padding: 30 }}>{tab === "saved" ? "Save audio from any reel to use it here." : "No audio found."}</div>
        ) : list.map((s) => (
          <div key={s.id} className={"sound-row" + (value?.id === s.id ? " on" : "")}>
            <button className="sound-cover" onClick={() => preview(s)} aria-label="Preview">
              {s.cover_url && <img src={s.cover_url} alt="" />}
              <span>{playing === s.id ? <I.Pause size={16} /> : <I.Play size={16} />}</span>
            </button>
            <div className="grow" onClick={() => { audio.current?.pause(); onPick(s); }} style={{ cursor: "pointer", minWidth: 0 }}>
              <div className="bold ellipsis">{s.title}</div>
              <div className="muted small ellipsis">{s.user?.username} · {compact(s.use_count)} {s.use_count === 1 ? "use" : "uses"}</div>
            </div>
            <button className="btn sm primary" onClick={() => { audio.current?.pause(); onPick(s); }}>{value?.id === s.id ? "Selected" : "Use"}</button>
          </div>
        ))}
      </div>
    </Modal>
  );
}

// ---------- Audio page: /audio/:id ----------
export function AudioPage({ id }) {
  const { go, open, openViewer, requireAuth, toast } = useApp();
  const [d, setD] = useState(null);
  const [err, setErr] = useState("");
  const [playing, setPlaying] = useState(false);
  const audio = useRef(null);
  useEffect(() => {
    setD(null);
    api(`/sounds/${id}`).then(setD).catch((e) => setErr(e.message));
    return () => audio.current?.pause();
  }, [id]);
  if (err) return <div className="page" style={{ textAlign: "center" }}><h2>Audio not available</h2><p className="muted">{err}</p></div>;
  if (!d) return <Spinner />;
  const s = d.sound;
  const toggle = () => {
    if (!audio.current) {
      audio.current = new Audio(s.audio_url);
      audio.current.onended = () => setPlaying(false);
    }
    if (playing) audio.current.pause();
    else audio.current.play().catch(() => {});
    setPlaying(!playing);
  };
  const save = () => requireAuth(async () => {
    const r = await api(`/sounds/${s.id}/save`, { method: "POST" });
    setD({ ...d, sound: { ...s, saved: r.saved } });
    toast(r.saved ? "Audio saved" : "Removed from saved audio");
  });
  const use = () => requireAuth(() => { audio.current?.pause(); setPlaying(false); open("create", { kind: "reel", sound: s }); });
  return (
    <div className="page audio-page">
      <div className="audio-hd">
        <button className="audio-cover" onClick={toggle} aria-label={playing ? "Pause" : "Play"}>
          {s.cover_url && <img src={s.cover_url} alt="" />}
          <span>{playing ? <I.Pause size={26} /> : <I.Play size={26} />}</span>
        </button>
        <div className="grow" style={{ minWidth: 0 }}>
          <h2 className="audio-title">{s.title}</h2>
          <div className="link" onClick={() => go(`/${s.user?.username}`)}>{s.user?.username}</div>
          <div className="muted small" style={{ marginTop: 4 }}>{compact(s.post_count)} {s.post_count === 1 ? "reel" : "reels"}{s.duration ? ` · ${Math.round(s.duration)}s` : ""}</div>
          <div className="row" style={{ gap: 8, marginTop: 12 }}>
            <button className="btn" onClick={save}><I.Bookmark on={s.saved} size={16} /> {s.saved ? "Saved" : "Save audio"}</button>
            <button className="btn primary" onClick={use}><I.Reels size={16} /> Use audio</button>
          </div>
        </div>
      </div>
      {!d.items.length ? <Empty icon={<I.Music size={28} />} title="No reels yet" text="Be the first to use this audio." /> : (
        <div className="grid3 reels-grid">
          {d.items.map((p, i) => <PostTile key={p.id} post={p} reel onClick={() => { audio.current?.pause(); setPlaying(false); openViewer({ items: d.items, index: i, title: s.title }); }} />)}
        </div>
      )}
    </div>
  );
}

// ---------- Products ----------
export const priceText = (p) => {
  if (!p.price) return "";
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: p.currency || "INR", maximumFractionDigits: p.price % 1 ? 2 : 0 }).format(p.price);
  } catch {
    return `${p.currency || "INR"} ${p.price}`;
  }
};
export const openLink = (url) => {
  if (!url) return;
  const u = /^https?:\/\//i.test(url) ? url : "https://" + url;
  window.open(u, "_blank", "noopener,noreferrer");
};

export function ProductsSheet({ post, onClose }) {
  return (
    <Modal title="Products" onClose={onClose}>
      <div className="modal-body" style={{ padding: 12 }}>
        {(post.products || []).map((p, i) => (
          <div key={i} className="product-row">
            <div className="product-ic"><I.Bag size={22} /></div>
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="bold ellipsis">{p.name}</div>
              <div className="price">{priceText(p) || "See price on site"}</div>
              {p.url && <div className="muted small ellipsis">{p.url.replace(/^https?:\/\//, "")}</div>}
            </div>
            {p.url ? <a className="btn primary sm" href={p.url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>Shop now</a> : null}
          </div>
        ))}
      </div>
    </Modal>
  );
}

export function ProductStrip({ post, dark }) {
  const { open } = useApp();
  if (!post.products?.length) return null;
  const p = post.products[0];
  return (
    <button className={"product-strip" + (dark ? " dark" : "")} onClick={(e) => { e.stopPropagation(); open("products", { post }); }}>
      <I.Bag size={16} />
      <span className="ellipsis">{post.products.length > 1 ? `${post.products.length} products` : p.name}</span>
      {post.products.length === 1 && priceText(p) && <b>{priceText(p)}</b>}
      <I.ChevronR size={14} />
    </button>
  );
}
