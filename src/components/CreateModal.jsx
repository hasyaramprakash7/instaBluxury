import React, { useEffect, useRef, useState } from "react";
import { useApp } from "../lib/store";
import { api } from "../lib/api";
import { FILTERS, RATIOS, filterCss, canCompressVideo } from "../lib/media";
import { startUpload } from "../lib/uploads";
import { Avatar, Modal, Spinner, Switch } from "./ui";
import { SoundPicker } from "./Sound";
import { CameraCapture, FxPreview, FaceStrip, EffectStrip } from "./Camera";
import * as I from "./Icons";

const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED"];

const COLORS = ["#ffffff", "#000000", "#ff3040", "#ffcc00", "#22c55e", "#0a84ff", "#a855f7", "#f97316"];

export default function CreateModal({ kind: initialKind = "post", sharePost, sound: initialSound = null, onClose }) {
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
  const [err, setErr] = useState("");
  const [over, setOver] = useState(false);
  const [sound, setSound] = useState(initialSound);
  const [picker, setPicker] = useState(false);
  const [camera, setCamera] = useState(false);
  const [editTab, setEditTab] = useState("filters");
  const [products, setProducts] = useState([]);
  const [collabUser, setCollabUser] = useState(null);
  const [collabOpen, setCollabOpen] = useState(false);
  const [following, setFollowing] = useState(null);
  const [collabRes, setCollabRes] = useState([]);
  const fileRef = useRef();
  const shared = useRef(false);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  // Object URLs are still needed by the background uploader after a share, so only free them on discard
  useEffect(() => () => { if (!shared.current) itemsRef.current.forEach((i) => URL.revokeObjectURL(i.url)); }, []);

  // Collaborator suggestions: people you follow first, then search results
  useEffect(() => {
    if (!collabOpen || following) return;
    api(`/users/${me.id}/following`).then((r) => setFollowing(r.users || [])).catch(() => setFollowing([]));
  }, [collabOpen]);
  useEffect(() => {
    const q = collab.trim().replace(/^@/, "").toLowerCase();
    const base = (following || []).filter((u) => !q || u.username.includes(q) || (u.full_name || "").toLowerCase().includes(q));
    if (!q) return setCollabRes(base.slice(0, 8));
    const t = setTimeout(async () => {
      const r = await api(`/search?q=${encodeURIComponent(q)}`).catch(() => ({ users: [] }));
      const extra = r.users.filter((u) => u.id !== me.id && !base.some((b) => b.id === u.id));
      setCollabRes([...base, ...extra].slice(0, 8));
    }, 200);
    setCollabRes(base.slice(0, 8));
    return () => clearTimeout(t);
  }, [collab, following]);
  const setProduct = (i, patch) => setProducts(products.map((p, j) => (j === i ? { ...p, ...patch } : p)));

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
    const next = files.slice(0, max - (kind === "post" ? items.length : 0)).map((f) => ({ file: f, url: URL.createObjectURL(f), type: f.type.startsWith("video/") ? "video" : "image", filter: "normal", effect: "none", face: "none" }));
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

  // Hand the job to the background uploader, then go Home where progress shows at the top of the feed
  const share = () => {
    if (!items.length) return;
    let collabName = collabUser?.username || collab.trim().replace(/^@/, "");
    startUpload({
      kind,
      items,
      ratio,
      overlay,
      optimize,
      sound,
      body: {
        caption,
        location,
        music,
        sound_start: 0,
        alt_text: alt,
        tag_user_ids: tags.map((t) => t.id),
        collab_username: collabName || undefined,
        hide_likes: hideLikes,
        comments_off: commentsOff,
        close_friends: closeFriends,
        products: products.filter((p) => p.name.trim()),
        story_meta:
          kind === "story"
            ? { ...(items[0]?.type === "video" && overlay.text ? overlay : {}), link: link ? (/^https?:/.test(link) ? link : "https://" + link) : undefined, shared_post: sharePost?.id }
            : undefined,
      },
    });
    shared.current = true;
    onClose();
    go("/");
    toast(kind === "story" ? "Adding to your story…" : "Uploading — keep scrolling, we'll let you know");
  };

  const item = items[cur];
  const AudioRow = () => (
    <button className="audio-row" onClick={() => setPicker(true)}>
      <I.Music size={18} />
      <span className="grow ellipsis" style={{ textAlign: "left" }}>{sound ? `${sound.title} · ${sound.user?.username || ""}` : "Add audio"}</span>
      {sound ? <span className="muted small">Change</span> : <I.ChevronR size={16} />}
    </button>
  );
  const previewStyle = { filter: item ? filterCss(item.filter) : undefined, aspectRatio: RATIOS[ratio] ? String(RATIOS[ratio]) : undefined, objectFit: RATIOS[ratio] ? "cover" : "contain", maxHeight: "100%", maxWidth: "100%" };
  const title = { select: `Create new ${kind}`, edit: "Edit", details: kind === "story" ? "Story options" : `New ${kind}` }[step];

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
    ) : null;

  const close = () => {
    if ((step === "edit" || step === "details") && !confirm("Discard post? If you leave, your edits won't be saved.")) return;
    onClose();
  };

  return (
    <Modal title={title} onClose={close} left={leftBtn} right={rightBtn || undefined} className={"create" + (step === "select" ? " small" : "")} sheet={false}>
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
            <div className="row" style={{ gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
              <button className="btn primary" onClick={() => fileRef.current.click()}>Select from device</button>
              <button className="btn" onClick={() => setCamera(true)}><I.CameraIc size={18} /> Camera & face filters</button>
            </div>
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
            ) : item.effect !== "none" || item.face !== "none" ? (
              <FxPreview item={item} style={previewStyle} />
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
                <div className="seg" style={{ marginBottom: 12 }}>
                  <button className={editTab === "filters" ? "on" : ""} onClick={() => setEditTab("filters")}>Colour</button>
                  <button className={editTab === "effects" ? "on" : ""} onClick={() => setEditTab("effects")}>Effects</button>
                  <button className={editTab === "face" ? "on" : ""} onClick={() => setEditTab("face")}>Face</button>
                </div>
                {editTab === "effects" && <EffectStrip value={item.effect} onChange={(v) => setItems(items.map((it, i) => (i === cur ? { ...it, effect: v } : it)))} />}
                {editTab === "face" && (
                  <>
                    <FaceStrip value={item.face} onChange={(v) => setItems(items.map((it, i) => (i === cur ? { ...it, face: v } : it)))} />
                    <p className="hint">Face filters follow every face in the photo or video.</p>
                  </>
                )}
                <div className="filters" style={editTab === "filters" ? null : { display: "none" }}>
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
                      {collabUser ? (
                        <span className="chip on" onClick={() => { setCollabUser(null); setCollab(""); }}>@{collabUser.username} ✕</span>
                      ) : (
                        <input className="grow" style={{ border: 0, outline: 0, background: "none", padding: 4 }} placeholder="Invite collaborator" value={collab}
                          onFocus={() => setCollabOpen(true)} onBlur={() => setTimeout(() => setCollabOpen(false), 200)} onChange={(e) => setCollab(e.target.value)} />
                      )}
                    </div>
                    {collabOpen && !collabUser && (
                      <div className="suggest">
                        <div className="muted small" style={{ padding: "4px 2px" }}>{collab.trim() ? "Suggestions" : "People you follow"}</div>
                        {!following ? <Spinner /> : !collabRes.length ? <div className="muted small" style={{ padding: 6 }}>No matches</div> : collabRes.map((u) => (
                          <div key={u.id} className="user-row" style={{ cursor: "pointer", padding: "5px 0" }} onMouseDown={(e) => e.preventDefault()} onClick={() => { setCollabUser(u); setCollab(u.username); setCollabOpen(false); }}>
                            <Avatar user={u} size={32} /> <div><div className="bold">{u.username}</div><div className="muted small">{u.full_name}</div></div>
                          </div>
                        ))}
                      </div>
                    )}
                    <AudioRow />
                    {!sound && items.some((i) => i.type === "video") && (
                      <div className="adv-row" style={{ borderTop: "1px solid var(--sep)" }}>
                        <I.AudioWave size={18} />
                        <input className="grow" style={{ border: 0, outline: 0, background: "none", padding: 4 }} placeholder="Name your original audio (optional)" value={music} onChange={(e) => setMusic(e.target.value)} maxLength={100} />
                      </div>
                    )}
                    <div className="sect-hd"><I.Bag size={18} /> <b>Products</b><span className="muted small">Tag what you're selling</span></div>
                    {products.map((pr, i) => (
                      <div key={i} className="product-edit">
                        <input className="input" placeholder="Product name" value={pr.name} onChange={(e) => setProduct(i, { name: e.target.value })} maxLength={80} />
                        <div className="row" style={{ gap: 6 }}>
                          <select className="input" style={{ width: 86 }} value={pr.currency} onChange={(e) => setProduct(i, { currency: e.target.value })}>
                            {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
                          </select>
                          <input className="input" inputMode="decimal" placeholder="Price" value={pr.price} onChange={(e) => setProduct(i, { price: e.target.value.replace(/[^0-9.]/g, "") })} />
                        </div>
                        <input className="input" type="url" inputMode="url" placeholder="Link (https://your-store.com/item)" value={pr.url} onChange={(e) => setProduct(i, { url: e.target.value.trim() })} />
                        <button className="btn ghost sm" style={{ color: "var(--danger)" }} onClick={() => setProducts(products.filter((_, j) => j !== i))}>Remove product</button>
                      </div>
                    ))}
                    {products.length < 5 && <button className="btn block" style={{ marginBottom: 8 }} onClick={() => setProducts([...products, { name: "", price: "", currency: "INR", url: "" }])}><I.PlusThin size={16} /> Add product</button>}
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
                    <AudioRow />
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

      {camera && <CameraCapture allowVideo onClose={() => setCamera(false)} onCapture={(f) => { setCamera(false); addFiles([f]); }} />}
      {picker && <SoundPicker value={sound} onPick={(x) => { setSound(x); setPicker(false); }} onClose={() => setPicker(false)} />}
      {sound && (step === "edit" || step === "details") && <audio src={sound.audio_url} autoPlay loop />}
    </Modal>
  );
}

export { Spinner };
