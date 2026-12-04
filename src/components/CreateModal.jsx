import React, { useEffect, useRef, useState } from "react";
import { useApp } from "../lib/store";
import { api, uploadFile } from "../lib/api";
import { FILTERS, RATIOS, filterCss, processImage, compressVideo, videoThumbnail, videoMeta, canCompressVideo, fmtBytes } from "../lib/media";
import { Avatar, Modal, Spinner, Switch } from "./ui";
import * as I from "./Icons";

const COLORS = ["#ffffff", "#000000", "#ff3040", "#ffcc00", "#22c55e", "#0a84ff", "#a855f7", "#f97316"];

export default function CreateModal({ kind: initialKind = "post", sharePost, onClose, onCreated }) {
  const { me, toast, go } = useApp();
  const [kind, setKind] = useState(initialKind);
  const [items, setItems] = useState([]); // {file, url, type, filter}
  const [cur, setCur] = useState(0);
  const [step, setStep] = useState("select"); // select | edit | details | sharing | done
  const [ratio, setRatio] = useState("original");
  const [caption, setCaption] = useState("");
  const [location, setLocation] = useState("");
  const [music, setMusic] = useState("");
  const [alt, setAlt] = useState("");
  const [collab, setCollab] = useState("");
  const [tagQ, setTagQ] = useState("");
  const [tagRes, setTagRes] = useState([]);
  const [tags, setTags] = useState([]);
  const [hideLikes, setHideLikes] = useState(false);
  const [commentsOff, setCommentsOff] = useState(false);
  const [closeFriends, setCloseFriends] = useState(false);
  const [optimize, setOptimize] = useState(true);
  const [overlay, setOverlay] = useState({ text: "", color: "#ffffff", bg: "", y: 0.5 });
  const [link, setLink] = useState("");
  const [progress, setProgress] = useState({ label: "", pct: 0 });
  const [err, setErr] = useState("");
  const [over, setOver] = useState(false);
  const fileRef = useRef();
  const abort = useRef(new AbortController());

  useEffect(() => () => items.forEach((i) => URL.revokeObjectURL(i.url)), []);
  useEffect(() => () => abort.current.abort(), []);

  // "Add to story" from the share sheet: use the post's first image as the story background
  useEffect(() => {
    if (!sharePost) return;
    const m = sharePost.media[0];
    const src = m.type === "image" ? m.url : m.thumb_url;
    if (!src) return;
    fetch(src)
      .then((r) => r.blob())
      .then((b) => {
        addFiles([new File([b], "shared.jpg", { type: b.type || "image/jpeg" })]);
        setOverlay((o) => ({ ...o, text: `@${sharePost.user.username}`, y: 0.85, bg: "rgba(0,0,0,.55)" }));
      });
  }, [sharePost]);

  const accept = kind === "reel" ? "video/*" : "image/*,video/*";
  const max = kind === "post" ? 10 : 1;

  const addFiles = (list) => {
    setErr("");
    const files = [...list].filter((f) => /^image\/|^video\//.test(f.type));
    if (!files.length) return setErr("Please choose photos or videos");
    if (kind === "reel" && !files[0].type.startsWith("video/")) return setErr("Reels need a video");
    const next = files.slice(0, max - (kind === "post" ? items.length : 0)).map((f) => ({ file: f, url: URL.createObjectURL(f), type: f.type.startsWith("video/") ? "video" : "image", filter: "normal" }));
    setItems((it) => (kind === "post" ? [...it, ...next] : next));
    setStep("edit");
    if (kind === "story" || kind === "reel") setRatio("9:16");
  };

  const searchTag = async (q) => {
    setTagQ(q);
    if (!q.trim()) return setTagRes([]);
    const r = await api(`/search?q=${encodeURIComponent(q)}`).catch(() => ({ users: [] }));
    setTagRes(r.users.filter((u) => u.id !== me.id && !tags.some((t) => t.id === u.id)).slice(0, 6));
  };

  const share = async () => {
    setStep("sharing");
    setErr("");
    try {
      const media = [];
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const tag = items.length > 1 ? ` ${i + 1}/${items.length}` : "";
        if (it.type === "image") {
          setProgress({ label: `Optimizing photo${tag}…`, pct: 0.05 });
          const out = await processImage(it.file, {
            ratio: RATIOS[ratio] || null,
            filter: it.filter,
            maxDim: kind === "story" ? 1920 : 1440,
            overlay: kind === "story" && overlay.text ? overlay : null,
          });
          setProgress({ label: `Uploading photo${tag} (${fmtBytes(out.blob.size)})…`, pct: 0.1 });
          const up = await uploadFile(out.blob, (p) => setProgress((s) => ({ ...s, pct: 0.1 + p * 0.85 })));
          media.push({ key: up.key, media_type: "image", width: out.width, height: out.height });
        } else {
          let out = { blob: it.file };
          const meta = await videoMeta(it.file);
          URL.revokeObjectURL(meta.el.src);
          if (kind === "story" && meta.duration > 60) throw new Error("Story videos can be up to 60 seconds");
          if (optimize && canCompressVideo()) {
            setProgress({ label: `Compressing video${tag} on your device…`, pct: 0 });
            out = await compressVideo(it.file, {
              maxDim: 1080,
              bitrate: kind === "post" ? 3_000_000 : 2_600_000,
              maxDuration: kind === "reel" ? 180 : 600,
              filter: it.filter,
              signal: abort.current.signal,
              onProgress: (p) => setProgress((s) => ({ ...s, pct: p * 0.5 })),
            });
          }
          setProgress({ label: `Creating cover${tag}…`, pct: 0.5 });
          const poster = await videoThumbnail(it.file).catch(() => null);
          const thumb = poster ? await uploadFile(poster) : null;
          setProgress({ label: `Uploading video${tag} (${fmtBytes(out.blob.size)}${out.blob !== it.file ? `, was ${fmtBytes(it.file.size)}` : ""})…`, pct: 0.52 });
          const up = await uploadFile(out.blob, (p) => setProgress((s) => ({ ...s, pct: 0.52 + p * 0.45 })));
          media.push({ key: up.key, media_type: "video", thumb_key: thumb?.key, width: out.width || meta.width, height: out.height || meta.height, duration: out.duration || meta.duration });
        }
      }
      setProgress({ label: "Publishing…", pct: 0.98 });
      const post = await api("/posts", {
        method: "POST",
        body: {
          type: kind,
          media,
          caption,
          location,
          music,
          alt_text: alt,
          tag_user_ids: tags.map((t) => t.id),
          collab_username: collab,
          hide_likes: hideLikes,
          comments_off: commentsOff,
          close_friends: closeFriends,
          story_meta:
            kind === "story"
              ? { ...(items[0]?.type === "video" && overlay.text ? overlay : {}), link: link ? (/^https?:/.test(link) ? link : "https://" + link) : undefined, shared_post: sharePost?.id }
              : undefined,
        },
      });
      setStep("done");
      onCreated && onCreated(post);
      setTimeout(() => {
        onClose();
        toast(kind === "story" ? "Added to your story" : kind === "reel" ? "Your reel has been shared" : "Your post has been shared");
        if (kind === "reel") go(`/reel/${post.id}`);
      }, 900);
    } catch (e) {
      setErr(e.message || "Something went wrong");
      setStep("details");
    }
  };

  const item = items[cur];
  const previewStyle = { filter: item ? filterCss(item.filter) : undefined, aspectRatio: RATIOS[ratio] ? String(RATIOS[ratio]) : undefined, objectFit: RATIOS[ratio] ? "cover" : "contain", maxHeight: "100%", maxWidth: "100%" };
  const title = { select: `Create new ${kind}`, edit: "Edit", details: kind === "story" ? "Story options" : `New ${kind}`, sharing: "Sharing", done: kind === "story" ? "Story shared" : `${kind === "reel" ? "Reel" : "Post"} shared` }[step];

  const leftBtn =
    step === "edit" ? (
      <button className="icon-btn" onClick={() => { setItems([]); setStep("select"); }} aria-label="Back"><I.Back /></button>
    ) : step === "details" ? (
      <button className="icon-btn" onClick={() => setStep("edit")} aria-label="Back"><I.Back /></button>
    ) : null;
  const rightBtn =
    step === "edit" ? (
      <button className="btn ghost" onClick={() => setStep("details")}>Next</button>
    ) : step === "details" ? (
      <button className="btn ghost" onClick={share}>Share</button>
    ) : step === "sharing" ? (
      <span />
    ) : null;

  const close = () => {
    if (step === "sharing" && !confirm("Discard? Your upload will stop.")) return;
    if ((step === "edit" || step === "details") && !confirm("Discard post? If you leave, your edits won't be saved.")) return;
    onClose();
  };

  return (
    <Modal title={title} onClose={close} left={leftBtn} right={rightBtn || undefined} className={"create" + (step === "select" || step === "sharing" || step === "done" ? " small" : "")} sheet={false}>
      {step === "select" && (
        <>
          <div className="seg" style={{ margin: "12px auto 0" }}>
            {["post", "story", "reel"].map((k) => (
              <button key={k} className={kind === k ? "on" : ""} onClick={() => setKind(k)} style={{ textTransform: "capitalize" }}>{k}</button>
            ))}
          </div>
          <div
            className={"drop" + (over ? " over" : "")}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); addFiles(e.dataTransfer.files); }}
          >
            {kind === "reel" ? <I.Reels size={80} sw={1} /> : <I.ImageIc size={80} sw={1} />}
            <div style={{ fontSize: 20 }}>{kind === "reel" ? "Drag a video here" : "Drag photos and videos here"}</div>
            <div className="muted small">
              {kind === "post" && "Up to 10 photos/videos in one carousel. "}
              Media is compressed on your device before upload.
            </div>
            {err && <div className="err">{err}</div>}
            <button className="btn primary" onClick={() => fileRef.current.click()}>Select from device</button>
            <input ref={fileRef} type="file" accept={accept} multiple={kind === "post"} hidden onChange={(e) => addFiles(e.target.files)} />
          </div>
        </>
      )}

      {(step === "edit" || step === "details") && item && (
        <div className="create-stage">
          <div className="create-preview">
            {kind === "story" ? (
              <div className="story-compose">
                {item.type === "video" ? <video src={item.url} autoPlay muted loop playsInline style={{ filter: filterCss(item.filter) }} /> : <img src={item.url} style={{ filter: filterCss(item.filter) }} />}
                {overlay.text && (
                  <div className="sv-text" style={{ top: `${overlay.y * 100}%`, transform: "translateY(-50%)", color: overlay.color }}>
                    <span style={{ background: overlay.bg || "none", padding: overlay.bg ? "2px 10px" : 0, borderRadius: 8, boxDecorationBreak: "clone", WebkitBoxDecorationBreak: "clone" }}>{overlay.text}</span>
                  </div>
                )}
              </div>
            ) : item.type === "video" ? (
              <video src={item.url} autoPlay muted loop playsInline style={previewStyle} />
            ) : (
              <img src={item.url} style={previewStyle} alt="" />
            )}
            {kind === "post" && step === "edit" && (
              <div className="ratio-bar">
                {Object.keys(RATIOS).filter((r) => r !== "9:16").map((r) => (
                  <button key={r} className={ratio === r ? "on" : ""} onClick={() => setRatio(r)}>{r === "original" ? "Original" : r}</button>
                ))}
              </div>
            )}
            {kind === "post" && step === "edit" && (
              <div className="thumbs" style={{ left: "auto", right: 12, bottom: 50, borderRadius: 8 }}>
                {items.map((it, i) => (
                  <div key={i} className={"t" + (i === cur ? " on" : "")} onClick={() => setCur(i)}>
                    {it.type === "video" ? <video src={it.url} muted /> : <img src={it.url} />}
                    <button className="rm" onClick={(e) => { e.stopPropagation(); const n = items.filter((_, j) => j !== i); setItems(n); setCur(0); if (!n.length) setStep("select"); }}>✕</button>
                  </div>
                ))}
                {items.length < 10 && (
                  <div className="t" style={{ display: "grid", placeItems: "center", background: "rgba(255,255,255,.15)", color: "#fff" }} onClick={() => fileRef.current.click()}>
                    <I.PlusThin />
                  </div>
                )}
                <input ref={fileRef} type="file" accept={accept} multiple hidden onChange={(e) => addFiles(e.target.files)} />
              </div>
            )}
          </div>

          <div className="create-side">
            {step === "edit" && (
              <>
                <div className="bold" style={{ marginBottom: 12 }}>Filters</div>
                <div className="filters">
                  {FILTERS.map((f) => (
                    <button key={f.id} className={item.filter === f.id ? "on" : ""} onClick={() => setItems(items.map((it, i) => (i === cur ? { ...it, filter: f.id } : it)))}>
                      {item.type === "video" ? <video src={item.url} muted style={{ width: 88, height: 88, objectFit: "cover", borderRadius: 4, filter: f.css }} /> : <img src={item.url} style={{ filter: f.css }} />}
                      {f.name}
                    </button>
                  ))}
                </div>
                {kind === "story" && (
                  <>
                    <label className="label">Text</label>
                    <input className="input" placeholder="Type something…" value={overlay.text} onChange={(e) => setOverlay({ ...overlay, text: e.target.value })} maxLength={140} />
                    <label className="label">Text colour</label>
                    <div className="color-dots">
                      {COLORS.map((c) => <button key={c} className={overlay.color === c ? "on" : ""} style={{ background: c }} onClick={() => setOverlay({ ...overlay, color: c })} />)}
                    </div>
                    <div className="adv-row"><span>Background highlight</span><Switch on={!!overlay.bg} onChange={(v) => setOverlay({ ...overlay, bg: v ? "rgba(0,0,0,.55)" : "" })} /></div>
                    <label className="label">Position</label>
                    <input type="range" min="0.1" max="0.9" step="0.01" value={overlay.y} onChange={(e) => setOverlay({ ...overlay, y: Number(e.target.value) })} />
                  </>
                )}
                {items.some((i) => i.type === "video") && (
                  <div className="adv-row" style={{ marginTop: 12 }}>
                    <div>
                      <div className="bold">Optimize video</div>
                      <div className="hint">{canCompressVideo() ? "Re-encode to 1080p H.264/VP9 on this device for fast streaming." : "Your browser can't re-encode video; original will be uploaded."}</div>
                    </div>
                    <Switch on={optimize && canCompressVideo()} onChange={setOptimize} />
                  </div>
                )}
              </>
            )}
            {step === "details" && (
              <>
                <div className="row" style={{ marginBottom: 12 }}>
                  <Avatar user={me} size={28} />
                  <span className="bold">{me.username}</span>
                </div>
                {err && <div className="err" style={{ marginBottom: 10 }}>{err}</div>}
                {kind !== "story" ? (
                  <>
                    <textarea className="input" rows={6} placeholder="Write a caption… use #hashtags and @mentions" value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={2200} style={{ border: 0, background: "none", padding: 0 }} />
                    <div className="muted small" style={{ textAlign: "right" }}>{caption.length}/2,200</div>
                    <div className="adv-row" style={{ borderTop: "1px solid var(--sep)" }}>
                      <I.Location size={18} />
                      <input className="grow" style={{ border: 0, outline: 0, background: "none", padding: 4 }} placeholder="Add location" value={location} onChange={(e) => setLocation(e.target.value)} />
                    </div>
                    <div className="adv-row" style={{ borderTop: "1px solid var(--sep)" }}>
                      <I.UserIc size={18} />
                      <input className="grow" style={{ border: 0, outline: 0, background: "none", padding: 4 }} placeholder="Tag people" value={tagQ} onChange={(e) => searchTag(e.target.value)} />
                    </div>
                    {tagRes.map((u) => (
                      <div key={u.id} className="user-row" style={{ cursor: "pointer", padding: "4px 0" }} onClick={() => { setTags([...tags, u]); setTagRes([]); setTagQ(""); }}>
                        <Avatar user={u} size={28} /> <span className="bold">{u.username}</span>
                      </div>
                    ))}
                    {tags.length > 0 && (
                      <div className="chips" style={{ marginBottom: 8 }}>
                        {tags.map((t) => <span key={t.id} className="chip" onClick={() => setTags(tags.filter((x) => x.id !== t.id))}>@{t.username} ✕</span>)}
                      </div>
                    )}
                    <div className="adv-row" style={{ borderTop: "1px solid var(--sep)" }}>
                      <I.Users size={18} />
                      <input className="grow" style={{ border: 0, outline: 0, background: "none", padding: 4 }} placeholder="Invite collaborator (username)" value={collab} onChange={(e) => setCollab(e.target.value)} />
                    </div>
                    <div className="adv-row" style={{ borderTop: "1px solid var(--sep)" }}>
                      <I.Music size={18} />
                      <input className="grow" style={{ border: 0, outline: 0, background: "none", padding: 4 }} placeholder="Add music / audio name" value={music} onChange={(e) => setMusic(e.target.value)} />
                    </div>
                    <details style={{ borderTop: "1px solid var(--sep)", padding: "10px 0" }}>
                      <summary className="bold" style={{ cursor: "pointer" }}>Accessibility</summary>
                      <input className="input" style={{ marginTop: 8 }} placeholder="Write alt text" value={alt} onChange={(e) => setAlt(e.target.value)} />
                    </details>
                    <details style={{ borderTop: "1px solid var(--sep)", padding: "10px 0" }} open>
                      <summary className="bold" style={{ cursor: "pointer" }}>Advanced settings</summary>
                      <div className="adv-row"><span>Hide like and view counts on this post</span><Switch on={hideLikes} onChange={setHideLikes} /></div>
                      <div className="adv-row"><span>Turn off commenting</span><Switch on={commentsOff} onChange={setCommentsOff} /></div>
                    </details>
                  </>
                ) : (
                  <>
                    <div className="adv-row">
                      <div><div className="bold">Close friends only</div><div className="hint">Shown with a green ring to people on your list.</div></div>
                      <Switch on={closeFriends} onChange={setCloseFriends} />
                    </div>
                    <label className="label">Link sticker (optional)</label>
                    <input className="input" placeholder="https://your-store.com" value={link} onChange={(e) => setLink(e.target.value)} />
                    <p className="hint">Stories disappear from the tray after 24 hours but stay in your archive and can be added to highlights.</p>
                    <button className="btn primary block" style={{ marginTop: 16 }} onClick={share}>Share to story</button>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {(step === "sharing" || step === "done") && (
        <div className="drop">
          {step === "done" ? (
            <>
              <div className="ring" style={{ width: 96, height: 96 }}><div className="av" style={{ width: 88, height: 88, background: "var(--elev)" }}><I.Check size={44} /></div></div>
              <div style={{ fontSize: 20 }}>{title}</div>
            </>
          ) : (
            <>
              <div className="ring" style={{ width: 96, height: 96, animation: "spin 1.4s linear infinite" }}><div className="av" style={{ width: 88, height: 88, background: "var(--elev)" }} /></div>
              <div style={{ width: "80%" }}>
                <div style={{ marginBottom: 10 }}>{progress.label}</div>
                <div className="progress"><i style={{ width: `${Math.round(progress.pct * 100)}%` }} /></div>
              </div>
              {err && <div className="err">{err}</div>}
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

export { Spinner };
