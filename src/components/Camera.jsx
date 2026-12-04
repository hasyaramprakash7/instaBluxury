// In-app camera with live AR face filters + effects, and a live canvas preview for edited media.
import React, { useEffect, useRef, useState } from "react";
import { renderFx, detectFaces, getLandmarker, EFFECTS, FACE_FILTERS } from "../lib/fx";
import { FILTERS, filterCss } from "../lib/media";
import * as I from "./Icons";

// Live preview of a chosen photo/video with colour filter + effect + face filter (what will be uploaded).
export function FxPreview({ item, style }) {
  const canvas = useRef(null);
  useEffect(() => {
    let raf, dead = false, src, faces = [], tick = 0;
    const css = filterCss(item.filter);
    const c = canvas.current;
    const ctx = c.getContext("2d");
    const start = async () => {
      if (item.type === "video") {
        src = document.createElement("video");
        src.src = item.url; src.muted = true; src.loop = true; src.playsInline = true;
        await src.play().catch(() => {});
        await new Promise((r) => (src.readyState >= 2 ? r() : (src.onloadeddata = r)));
      } else {
        src = new Image();
        src.src = item.url;
        await src.decode().catch(() => {});
        if (item.face && item.face !== "none") faces = await detectFaces(src, "IMAGE");
      }
      if (dead) return;
      const w = src.videoWidth || src.naturalWidth, h = src.videoHeight || src.naturalHeight;
      const scale = Math.min(1, 900 / Math.max(w, h));
      c.width = Math.round(w * scale); c.height = Math.round(h * scale);
      const loop = async () => {
        if (dead) return;
        if (item.type === "video" && item.face !== "none" && tick++ % 2 === 0) faces = await detectFaces(src, "VIDEO");
        renderFx(ctx, src, { W: c.width, H: c.height, css, effect: item.effect || "none", face: item.face || "none", faces, t: performance.now() / 1000 });
        raf = requestAnimationFrame(loop);
      };
      loop();
    };
    start();
    return () => { dead = true; cancelAnimationFrame(raf); if (src?.pause) { src.pause(); src.src = ""; } };
  }, [item.url, item.filter, item.effect, item.face]);
  return <canvas ref={canvas} className="fx-preview" style={style} />;
}

// Horizontal pickers shared by the camera and the edit screen
export function FaceStrip({ value, onChange, loading }) {
  return (
    <div className="fx-strip">
      {FACE_FILTERS.map((f) => (
        <button key={f.id} className={"fx-chip" + (value === f.id ? " on" : "")} onClick={() => onChange(f.id)} title={f.name}>
          <span className="fx-ic">{f.icon}</span>
          <span className="fx-nm">{f.name}</span>
        </button>
      ))}
      {loading && <span className="muted small" style={{ alignSelf: "center" }}>Loading face tracking…</span>}
    </div>
  );
}
export function EffectStrip({ value, onChange }) {
  return (
    <div className="fx-strip">
      {EFFECTS.map((e) => (
        <button key={e.id} className={"fx-chip" + (value === e.id ? " on" : "")} onClick={() => onChange(e.id)}>
          <span className="fx-ic fx-eff" data-e={e.id} />
          <span className="fx-nm">{e.name}</span>
        </button>
      ))}
    </div>
  );
}

// Full-screen camera: tap the button for a photo, tap again while recording to stop (max 60s).
export function CameraCapture({ onCapture, onClose, allowVideo = true }) {
  const video = useRef(null);
  const canvas = useRef(null);
  const stream = useRef(null);
  const rec = useRef(null);
  const [facing, setFacing] = useState("user");
  const [face, setFace] = useState("crown");
  const [effect, setEffect] = useState("none");
  const [filter, setFilter] = useState("normal");
  const [panel, setPanel] = useState("face");
  const [mode, setMode] = useState("photo");
  const [recording, setRecording] = useState(0);
  const [err, setErr] = useState("");
  const [tracking, setTracking] = useState(true);
  const state = useRef({ face, effect, filter });
  state.current = { face, effect, filter };

  useEffect(() => {
    getLandmarker("VIDEO").then(() => setTracking(false)).catch(() => setTracking(false));
  }, []);

  useEffect(() => {
    let raf, dead = false;
    (async () => {
      try {
        stream.current?.getTracks().forEach((t) => t.stop());
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1080 }, height: { ideal: 1920 } }, audio: allowVideo });
        if (dead) return s.getTracks().forEach((t) => t.stop());
        stream.current = s;
        const v = video.current;
        v.srcObject = s;
        v.muted = true;
        await v.play();
        const c = canvas.current;
        const ctx = c.getContext("2d");
        let faces = [], n = 0;
        const loop = async () => {
          if (dead) return;
          if (v.videoWidth) {
            if (c.width !== v.videoWidth) { c.width = v.videoWidth; c.height = v.videoHeight; }
            const st = state.current;
            if (st.face !== "none" && n++ % 2 === 0) faces = await detectFaces(v, "VIDEO");
            renderFx(ctx, v, { W: c.width, H: c.height, css: filterCss(st.filter), effect: st.effect, face: st.face, faces, t: performance.now() / 1000, mirror: facing === "user" });
          }
          raf = requestAnimationFrame(loop);
        };
        loop();
      } catch (e) {
        setErr(e.name === "NotAllowedError" ? "Camera permission was denied. Allow camera access in your browser settings." : "No camera available on this device.");
      }
    })();
    return () => { dead = true; cancelAnimationFrame(raf); };
  }, [facing]);
  useEffect(() => () => stream.current?.getTracks().forEach((t) => t.stop()), []);

  const photo = () => {
    canvas.current.toBlob((b) => b && onCapture(new File([b], "camera.jpg", { type: "image/jpeg" })), "image/jpeg", 0.92);
  };
  const startRec = () => {
    const out = canvas.current.captureStream(30);
    stream.current?.getAudioTracks().forEach((t) => out.addTrack(t));
    const mime = ["video/mp4;codecs=avc1.42E01F,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m));
    const r = new MediaRecorder(out, { mimeType: mime, videoBitsPerSecond: 3_000_000 });
    const chunks = [];
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    r.onstop = () => {
      const type = mime.split(";")[0];
      onCapture(new File(chunks, `camera.${type === "video/mp4" ? "mp4" : "webm"}`, { type }));
    };
    r.start(500);
    rec.current = r;
    const t0 = Date.now();
    setRecording(1);
    const iv = setInterval(() => {
      const s = (Date.now() - t0) / 1000;
      if (!rec.current || rec.current.state !== "recording") return clearInterval(iv);
      setRecording(Math.max(1, s));
      if (s >= 60) stopRec();
    }, 200);
  };
  const stopRec = () => {
    if (rec.current?.state === "recording") rec.current.stop();
    rec.current = null;
    setRecording(0);
  };
  const shutter = () => (mode === "photo" ? photo() : recording ? stopRec() : startRec());

  return (
    <div className="camera">
      <video ref={video} playsInline muted style={{ display: "none" }} />
      <canvas ref={canvas} className="cam-canvas" />
      {err && <div className="cam-err">{err}</div>}
      <div className="cam-top">
        <button className="icon-btn" onClick={() => { stopRec(); onClose(); }} aria-label="Close camera"><I.Close size={26} /></button>
        {recording > 0 && <span className="cam-rec">● {Math.floor(recording)}s</span>}
        <button className="icon-btn" onClick={() => setFacing(facing === "user" ? "environment" : "user")} aria-label="Flip camera"><I.Flip size={24} /></button>
      </div>
      <div className="cam-bottom">
        <div className="seg cam-tabs">
          <button className={panel === "face" ? "on" : ""} onClick={() => setPanel("face")}>Face</button>
          <button className={panel === "effect" ? "on" : ""} onClick={() => setPanel("effect")}>Effects</button>
          <button className={panel === "color" ? "on" : ""} onClick={() => setPanel("color")}>Colour</button>
        </div>
        {panel === "face" && <FaceStrip value={face} onChange={setFace} loading={tracking} />}
        {panel === "effect" && <EffectStrip value={effect} onChange={setEffect} />}
        {panel === "color" && (
          <div className="fx-strip">
            {FILTERS.map((f) => <button key={f.id} className={"fx-chip" + (filter === f.id ? " on" : "")} onClick={() => setFilter(f.id)}><span className="fx-ic" style={{ filter: f.css, background: "linear-gradient(135deg,#e9cd7e,#00573a)" }} /><span className="fx-nm">{f.name}</span></button>)}
          </div>
        )}
        <div className="cam-row">
          {allowVideo ? (
            <div className="seg">
              <button className={mode === "photo" ? "on" : ""} onClick={() => !recording && setMode("photo")}>Photo</button>
              <button className={mode === "video" ? "on" : ""} onClick={() => setMode("video")}>Video</button>
            </div>
          ) : <span />}
          <button className={"shutter" + (mode === "video" ? " vid" : "") + (recording ? " rec" : "")} onClick={shutter} aria-label={mode === "photo" ? "Take photo" : recording ? "Stop recording" : "Start recording"} />
          <span style={{ width: 120 }} />
        </div>
      </div>
    </div>
  );
}
