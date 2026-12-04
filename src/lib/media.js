// Client-side media pipeline: every photo/video is processed on the phone/browser before upload.
//  • Photos: EXIF-aware decode → crop to aspect → filter → resize (max 1440px) → WebP/JPEG (q≈0.85)
//  • Videos: hardware encoder via MediaRecorder (H.264/AAC MP4 where supported, else VP9/Opus WebM),
//            downscaled to 720p/1080p at a capped bitrate, with a JPEG poster thumbnail.
//  Results are typically 5–15× smaller than camera originals, which keeps R2 egress & load time low.

import { renderFx, getLandmarker } from "./fx";

export const FILTERS = [
  { id: "normal", name: "Normal", css: "none" },
  { id: "lux", name: "Lux", css: "contrast(1.1) saturate(1.25) brightness(1.04)" },
  { id: "gold", name: "Golden", css: "sepia(0.28) saturate(1.35) contrast(1.05) brightness(1.05)" },
  { id: "noir", name: "Noir", css: "grayscale(1) contrast(1.25) brightness(0.95)" },
  { id: "coast", name: "Coast", css: "hue-rotate(-12deg) saturate(1.2) contrast(1.05)" },
  { id: "fade", name: "Fade", css: "contrast(0.88) brightness(1.1) saturate(0.85)" },
  { id: "vivid", name: "Vivid", css: "saturate(1.6) contrast(1.12)" },
  { id: "dusk", name: "Dusk", css: "sepia(0.2) hue-rotate(-20deg) saturate(1.4) brightness(0.96)" },
  { id: "frost", name: "Frost", css: "hue-rotate(15deg) saturate(0.85) brightness(1.08) contrast(1.05)" },
];
export const filterCss = (id) => FILTERS.find((f) => f.id === id)?.css || "none";

export const RATIOS = { original: null, "1:1": 1, "4:5": 4 / 5, "16:9": 16 / 9, "9:16": 9 / 16 };

const canvasToBlob = (canvas, type, q) => new Promise((res) => canvas.toBlob(res, type, q));

async function loadBitmap(file) {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    await img.decode();
    URL.revokeObjectURL(url);
    return img;
  }
}

function cropRect(w, h, ratio) {
  if (!ratio) return { sx: 0, sy: 0, sw: w, sh: h };
  if (w / h > ratio) {
    const sw = Math.round(h * ratio);
    return { sx: Math.round((w - sw) / 2), sy: 0, sw, sh: h };
  }
  const sh = Math.round(w / ratio);
  return { sx: 0, sy: Math.round((h - sh) / 2), sw: w, sh };
}

function drawOverlayText(ctx, W, H, overlay) {
  if (!overlay?.text) return;
  const size = Math.round(W * 0.075);
  ctx.font = `700 ${size}px -apple-system, "Segoe UI", Roboto, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const words = overlay.text.split(/\s+/);
  const lines = [];
  let line = "";
  for (const w of words) {
    const t = line ? line + " " + w : w;
    if (ctx.measureText(t).width > W * 0.84 && line) {
      lines.push(line);
      line = w;
    } else line = t;
  }
  if (line) lines.push(line);
  const y0 = H * (overlay.y ?? 0.5) - ((lines.length - 1) * size * 1.2) / 2;
  lines.forEach((l, i) => {
    const y = y0 + i * size * 1.2;
    if (overlay.bg) {
      const tw = ctx.measureText(l).width;
      ctx.fillStyle = overlay.bg;
      ctx.beginPath();
      ctx.roundRect?.(W / 2 - tw / 2 - size * 0.3, y - size * 0.62, tw + size * 0.6, size * 1.24, size * 0.25);
      ctx.fill();
    }
    ctx.fillStyle = overlay.color || "#fff";
    ctx.shadowColor = overlay.bg ? "transparent" : "rgba(0,0,0,.45)";
    ctx.shadowBlur = overlay.bg ? 0 : size * 0.15;
    ctx.fillText(l, W / 2, y);
  });
}

export async function processImage(file, { ratio = null, filter = "normal", maxDim = 1440, quality = 0.85, overlay = null, effect = "none", face = "none" } = {}) {
  const bmp = await loadBitmap(file);
  const w = bmp.width;
  const h = bmp.height;
  const { sx, sy, sw, sh } = cropRect(w, h, ratio);
  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const W = Math.round(sw * scale);
  const H = Math.round(sh * scale);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  const css = filterCss(filter);
  let faces = [];
  if (face !== "none") {
    try { faces = (await getLandmarker("IMAGE")).detect(bmp).faceLandmarks || []; } catch {}
  }
  renderFx(ctx, bmp, { W, H, sx, sy, sw, sh, css, effect, face, faces, t: 0.6 });
  drawOverlayText(ctx, W, H, overlay);
  bmp.close?.();
  let blob = await canvasToBlob(canvas, "image/webp", quality);
  if (!blob || blob.type !== "image/webp") blob = await canvasToBlob(canvas, "image/jpeg", quality);
  // Never upload something bigger than the original if no edits were made
  if (!ratio && filter === "normal" && effect === "none" && face === "none" && !overlay && blob.size > file.size && /jpeg|webp/.test(file.type) && Math.max(w, h) <= maxDim) {
    return { blob: file, width: w, height: h, type: "image" };
  }
  return { blob: new File([blob], `photo.${blob.type === "image/webp" ? "webp" : "jpg"}`, { type: blob.type }), width: W, height: H, type: "image" };
}

export function videoMeta(file) {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    v.playsInline = true;
    v.src = URL.createObjectURL(file);
    v.onloadedmetadata = () => resolve({ duration: v.duration, width: v.videoWidth, height: v.videoHeight, el: v });
    v.onerror = () => reject(new Error("This video format isn't supported by your browser"));
  });
}

export async function videoThumbnail(file, at = 0.6, maxDim = 720) {
  const { el, width, height, duration } = await videoMeta(file);
  await new Promise((r) => {
    el.onseeked = r;
    el.currentTime = Math.min(at, Math.max(0, duration - 0.1));
  });
  const scale = Math.min(1, maxDim / Math.max(width, height));
  const c = document.createElement("canvas");
  c.width = Math.round(width * scale);
  c.height = Math.round(height * scale);
  c.getContext("2d").drawImage(el, 0, 0, c.width, c.height);
  URL.revokeObjectURL(el.src);
  const blob = await canvasToBlob(c, "image/jpeg", 0.8);
  return new File([blob], "poster.jpg", { type: "image/jpeg" });
}

function pickRecorderMime() {
  if (typeof MediaRecorder === "undefined") return null;
  const prefs = [
    "video/mp4;codecs=avc1.4d002a,mp4a.40.2",
    "video/mp4;codecs=avc1.42E01F,mp4a.40.2",
    "video/mp4",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  return prefs.find((m) => MediaRecorder.isTypeSupported(m)) || null;
}

export const canCompressVideo = () => !!pickRecorderMime() && !!HTMLCanvasElement.prototype.captureStream;

// Re-encodes a video in real time through the browser's (usually hardware) encoder.
export async function compressVideo(file, { maxDim = 1080, bitrate = 2_800_000, maxDuration = 180, filter = "normal", effect = "none", face = "none", extract = false, onProgress, signal } = {}) {
  const mime = pickRecorderMime();
  const meta = await videoMeta(file);
  const { width, height, duration } = meta;
  URL.revokeObjectURL(meta.el.src);
  if (!mime || !HTMLCanvasElement.prototype.captureStream) return { blob: file, width, height, duration, type: "video", skipped: true };
  // Small, already-efficient files skip re-encoding
  const bitsPerSec = (file.size * 8) / Math.max(1, duration);
  const plain = filter === "normal" && effect === "none" && face === "none";
  if (plain && bitsPerSec < bitrate * 1.2 && Math.max(width, height) <= maxDim && /mp4/.test(file.type)) {
    return { blob: file, width, height, duration, type: "video", skipped: true };
  }
  const scale = Math.min(1, maxDim / Math.max(width, height));
  const W = Math.round((width * scale) / 2) * 2;
  const H = Math.round((height * scale) / 2) * 2;

  const v = document.createElement("video");
  v.src = URL.createObjectURL(file);
  v.playsInline = true;
  v.crossOrigin = "anonymous";
  await new Promise((r, j) => {
    v.onloadeddata = r;
    v.onerror = () => j(new Error("Could not read video"));
  });

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  const css = filterCss(filter);
  const stream = canvas.captureStream(30);

  // Route audio through WebAudio so it is recorded but not played aloud
  let audioCtx;
  let audioRec = null;
  const audioChunks = [];
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") await audioCtx.resume().catch(() => {});
    const src = audioCtx.createMediaElementSource(v);
    const dest = audioCtx.createMediaStreamDestination();
    src.connect(dest);
    dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
    // Parallel audio-only recording → the reel's "original audio" stored separately for reuse
    const am = extractMime();
    if (extract && am && dest.stream.getAudioTracks().length) {
      audioRec = new MediaRecorder(new MediaStream(dest.stream.getAudioTracks()), { mimeType: am, audioBitsPerSecond: 128000 });
      audioRec.ondataavailable = (e) => e.data.size && audioChunks.push(e.data);
    }
  } catch {}

  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bitrate, audioBitsPerSecond: 128000 });
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise((r) => (rec.onstop = r));

  let raf;
  const lm = face !== "none" ? await getLandmarker("VIDEO").catch(() => null) : null;
  let lastTs = 0;
  const draw = () => {
    let faces = [];
    if (lm) {
      try { lastTs = Math.max(lastTs + 1, Math.round(performance.now())); faces = lm.detectForVideo(v, lastTs).faceLandmarks || []; } catch {}
    }
    renderFx(ctx, v, { W, H, css, effect, face, faces, t: v.currentTime });
    onProgress && onProgress(Math.min(0.99, v.currentTime / Math.min(duration, maxDuration)));
    if (v.currentTime >= maxDuration) v.pause();
    if (!v.paused && !v.ended) raf = (v.requestVideoFrameCallback ? v.requestVideoFrameCallback(draw) : requestAnimationFrame(draw));
  };
  rec.start(1000);
  const audioDone = audioRec ? new Promise((r) => (audioRec.onstop = r)) : null;
  audioRec?.start(1000);
  await v.play();
  draw();
  await new Promise((r) => {
    const end = () => r();
    v.onended = end;
    v.onpause = end;
    signal?.addEventListener("abort", () => v.pause());
  });
  if (v.cancelVideoFrameCallback && raf) v.cancelVideoFrameCallback(raf);
  rec.stop();
  if (audioRec && audioRec.state !== "inactive") audioRec.stop();
  await done;
  if (audioDone) await audioDone;
  stream.getTracks().forEach((t) => t.stop());
  audioCtx?.close();
  URL.revokeObjectURL(v.src);
  if (signal?.aborted) throw new Error("Cancelled");
  const type = mime.split(";")[0];
  const blob = new Blob(chunks, { type });
  onProgress && onProgress(1);
  const audio = audioChunks.length ? audioFile(audioChunks) : null;
  if (blob.size === 0 || (blob.size > file.size && plain)) return { blob: file, width, height, duration, type: "video", skipped: true, audio };
  return {
    audio,
    blob: new File([blob], `video.${type === "video/mp4" ? "mp4" : "webm"}`, { type }),
    width: W,
    height: H,
    duration: Math.min(duration, maxDuration),
    type: "video",
  };
}

function extractMime() {
  if (typeof MediaRecorder === "undefined") return null;
  return ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"].find((m) => MediaRecorder.isTypeSupported(m)) || null;
}
function audioFile(chunks) {
  const type = (chunks[0]?.type || "audio/webm").split(";")[0];
  const blob = new Blob(chunks, { type });
  if (blob.size < 2000) return null;
  return new File([blob], `audio.${type === "audio/mp4" ? "m4a" : type === "audio/ogg" ? "ogg" : "weba"}`, { type });
}

// Extracts a video's soundtrack into a small separate audio file (plays silently in real time).
export async function extractAudio(file, { maxDuration = 90, signal } = {}) {
  const am = extractMime();
  if (!am) return null;
  const v = document.createElement("video");
  v.src = URL.createObjectURL(file);
  v.playsInline = true;
  try {
    await new Promise((r, j) => { v.onloadeddata = r; v.onerror = j; });
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") await ctx.resume().catch(() => {});
    const src = ctx.createMediaElementSource(v);
    const dest = ctx.createMediaStreamDestination();
    src.connect(dest);
    if (!dest.stream.getAudioTracks().length) { ctx.close(); return null; }
    const rec = new MediaRecorder(dest.stream, { mimeType: am, audioBitsPerSecond: 128000 });
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const stopped = new Promise((r) => (rec.onstop = r));
    rec.start(1000);
    v.playbackRate = 1;
    await v.play();
    await new Promise((r) => {
      v.onended = r;
      v.onpause = r;
      const t = setInterval(() => { if (v.currentTime >= maxDuration || signal?.aborted) { clearInterval(t); v.pause(); } }, 250);
    });
    rec.stop();
    await stopped;
    ctx.close();
    return audioFile(chunks);
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(v.src);
  }
}

export const fmtBytes = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.round(n / 1024) + " KB");
