// Creative effects + AR face filters (original BLuxury designs), drawn on canvas.
// Used by the camera, the edit preview, photo processing and on-device video re-encoding,
// so what you see in the preview is exactly what gets uploaded.
// Face tracking: MediaPipe Face Landmarker, self-hosted under /mediapipe and /models (loaded on demand).

// ---------------- Effects (whole-frame, not just colour) ----------------
let noise = null;
function noiseCanvas() {
  if (noise) return noise;
  noise = document.createElement("canvas");
  noise.width = noise.height = 256;
  const g = noise.getContext("2d");
  const d = g.createImageData(256, 256);
  for (let i = 0; i < d.data.length; i += 4) {
    const v = Math.random() * 255;
    d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
    d.data[i + 3] = 38;
  }
  g.putImageData(d, 0, 0);
  return noise;
}
let scratch = null;
const scratchOf = (W, H) => {
  scratch ||= document.createElement("canvas");
  if (scratch.width !== W || scratch.height !== H) { scratch.width = W; scratch.height = H; }
  return scratch;
};

export const EFFECTS = [
  { id: "none", name: "None" },
  {
    id: "vignette", name: "Vignette",
    draw(ctx, W, H) {
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(1, "rgba(0,0,0,.62)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    },
  },
  {
    id: "glow", name: "Gold glow",
    draw(ctx, W, H, t) {
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      const x = W * (0.15 + 0.1 * Math.sin(t * 0.6));
      const g = ctx.createRadialGradient(x, H * 0.12, 0, x, H * 0.12, Math.max(W, H) * 0.8);
      g.addColorStop(0, "rgba(255,214,120,.75)");
      g.addColorStop(0.4, "rgba(212,150,55,.25)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    },
  },
  {
    id: "grain", name: "Film grain",
    draw(ctx, W, H, t) {
      ctx.save();
      const n = noiseCanvas();
      const ox = Math.floor((t * 997) % 256), oy = Math.floor((t * 571) % 256);
      ctx.globalCompositeOperation = "overlay";
      ctx.fillStyle = ctx.createPattern(n, "repeat");
      ctx.translate(-ox, -oy);
      ctx.fillRect(ox, oy, W, H);
      ctx.restore();
      EFFECTS[1].draw(ctx, W, H);
    },
  },
  {
    id: "glitch", name: "Glitch",
    draw(ctx, W, H, t) {
      const c = scratchOf(W, H);
      const s = c.getContext("2d");
      s.clearRect(0, 0, W, H);
      s.drawImage(ctx.canvas, 0, 0);
      const k = Math.max(2, Math.round(W * 0.008 * (1 + Math.sin(t * 9))));
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha = 0.55;
      ctx.drawImage(c, k, 0);
      ctx.drawImage(c, -k, 0);
      ctx.restore();
      // a couple of sliced bands
      for (let i = 0; i < 3; i++) {
        const y = ((t * 173 + i * 311) % 1) * H;
        const h = H * 0.03;
        ctx.drawImage(c, 0, y, W, h, (Math.sin(t * 13 + i) * W) / 30, y, W, h);
      }
    },
  },
  {
    id: "mirror", name: "Mirror",
    draw(ctx, W, H) {
      ctx.save();
      ctx.translate(W, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(ctx.canvas, 0, 0, W / 2, H, 0, 0, W / 2, H);
      ctx.restore();
    },
  },
  {
    id: "pixel", name: "Pixel",
    draw(ctx, W, H) {
      const c = scratchOf(Math.max(1, Math.round(W / 14)), Math.max(1, Math.round(H / 14)));
      const s = c.getContext("2d");
      s.imageSmoothingEnabled = true;
      s.drawImage(ctx.canvas, 0, 0, c.width, c.height);
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(c, 0, 0, W, H);
      ctx.restore();
    },
  },
  {
    id: "frame", name: "Gold frame",
    draw(ctx, W, H) {
      const m = Math.min(W, H);
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, "#8a6a1f"); g.addColorStop(0.5, "#f6e09a"); g.addColorStop(1, "#b8912f");
      ctx.save();
      ctx.strokeStyle = g;
      ctx.lineWidth = m * 0.022;
      ctx.strokeRect(m * 0.035, m * 0.035, W - m * 0.07, H - m * 0.07);
      ctx.lineWidth = m * 0.006;
      ctx.strokeRect(m * 0.06, m * 0.06, W - m * 0.12, H - m * 0.12);
      ctx.restore();
    },
  },
  {
    id: "sparkle", name: "Sparkle",
    draw(ctx, W, H, t) {
      ctx.save();
      for (let i = 0; i < 26; i++) {
        const x = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1 * W;
        const y = ((Math.sin(i * 78.233) * 12543.123) % 1 + 1) % 1 * H;
        const a = 0.5 + 0.5 * Math.sin(t * 3 + i);
        star(ctx, x, y, Math.min(W, H) * (0.008 + 0.012 * a), `rgba(255,226,150,${0.35 + 0.6 * a})`);
      }
      ctx.restore();
    },
  },
  {
    id: "dream", name: "Dreamy",
    draw(ctx, W, H) {
      const c = scratchOf(W, H);
      const s = c.getContext("2d");
      s.filter = `blur(${Math.round(Math.min(W, H) / 60)}px) brightness(1.15)`;
      s.clearRect(0, 0, W, H);
      s.drawImage(ctx.canvas, 0, 0);
      s.filter = "none";
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha = 0.5;
      ctx.drawImage(c, 0, 0);
      ctx.restore();
    },
  },
];

function star(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - r * 2.2);
  ctx.quadraticCurveTo(x, y, x + r * 2.2, y);
  ctx.quadraticCurveTo(x, y, x, y + r * 2.2);
  ctx.quadraticCurveTo(x, y, x - r * 2.2, y);
  ctx.quadraticCurveTo(x, y, x, y - r * 2.2);
  ctx.fill();
}

// ---------------- Face tracking ----------------
let loader = null;
const landmarkers = {};
async function vision() {
  loader ||= import("@mediapipe/tasks-vision").then(async (m) => ({ m, fs: await m.FilesetResolver.forVisionTasks("/mediapipe") }));
  return loader;
}
export async function getLandmarker(mode = "VIDEO") {
  if (landmarkers[mode]) return landmarkers[mode];
  landmarkers[mode] = (async () => {
    const { m, fs } = await vision();
    const make = (delegate) => m.FaceLandmarker.createFromOptions(fs, {
      baseOptions: { modelAssetPath: "/models/face_landmarker.task", delegate },
      runningMode: mode,
      numFaces: 3,
    });
    try { return await make("GPU"); } catch { return await make("CPU"); }
  })();
  return landmarkers[mode];
}
// Detect faces in a frame. Returns landmark arrays (normalized 0..1) or [].
let lastTs = 0;
export async function detectFaces(source, mode = "VIDEO") {
  try {
    const lm = await getLandmarker(mode);
    if (mode === "IMAGE") return lm.detect(source).faceLandmarks || [];
    const ts = Math.max(lastTs + 1, Math.round(performance.now()));
    lastTs = ts;
    return lm.detectForVideo(source, ts).faceLandmarks || [];
  } catch {
    return [];
  }
}

// ---------------- Face filters ----------------
export const FACE_FILTERS = [
  { id: "none", name: "None", icon: "∅" },
  { id: "crown", name: "Royal crown", icon: "👑" },
  { id: "shades", name: "Gold shades", icon: "🕶️" },
  { id: "puppy", name: "Puppy", icon: "🐶" },
  { id: "bunny", name: "Bunny", icon: "🐰" },
  { id: "hearts", name: "Heart eyes", icon: "😍" },
  { id: "halo", name: "Star halo", icon: "✨" },
  { id: "gent", name: "Gentleman", icon: "🎩" },
  { id: "blush", name: "Rosy blush", icon: "🌸" },
  { id: "beauty", name: "Beauty glow", icon: "💫" },
];

const P = (f, i, W, H, mirror) => ({ x: (mirror ? 1 - f[i].x : f[i].x) * W, y: f[i].y * H });

function faceGeo(f, W, H, mirror) {
  const le = P(f, 33, W, H, mirror), re = P(f, 263, W, H, mirror);
  const top = P(f, 10, W, H, mirror), chin = P(f, 152, W, H, mirror);
  const nose = P(f, 1, W, H, mirror);
  const lc = P(f, 234, W, H, mirror), rc = P(f, 454, W, H, mirror);
  const ul = P(f, 13, W, H, mirror), ll = P(f, 14, W, H, mirror);
  const lp = P(f, 61, W, H, mirror), rp = P(f, 291, W, H, mirror);
  const angle = Math.atan2(re.y - le.y, re.x - le.x);
  const faceW = Math.hypot(rc.x - lc.x, rc.y - lc.y);
  const faceH = Math.hypot(chin.x - top.x, chin.y - top.y);
  const mouthOpen = Math.hypot(ll.x - ul.x, ll.y - ul.y) / Math.max(1, faceH);
  const eyeMid = { x: (le.x + re.x) / 2, y: (le.y + re.y) / 2 };
  const lEye = { x: (P(f, 33, W, H, mirror).x + P(f, 133, W, H, mirror).x) / 2, y: (P(f, 159, W, H, mirror).y + P(f, 145, W, H, mirror).y) / 2 };
  const rEye = { x: (P(f, 362, W, H, mirror).x + P(f, 263, W, H, mirror).x) / 2, y: (P(f, 386, W, H, mirror).y + P(f, 374, W, H, mirror).y) / 2 };
  return { le, re, top, chin, nose, lc, rc, ul, ll, lp, rp, angle, faceW, faceH, mouthOpen, eyeMid, lEye, rEye };
}

const goldGrad = (ctx, x0, y0, x1, y1) => {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, "#8a6a1f"); g.addColorStop(0.45, "#f6e09a"); g.addColorStop(0.7, "#d4af37"); g.addColorStop(1, "#8a6a1f");
  return g;
};
function heart(ctx, x, y, s, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.35);
  ctx.bezierCurveTo(x - s * 1.1, y - s * 0.4, x - s * 0.45, y - s * 1.1, x, y - s * 0.45);
  ctx.bezierCurveTo(x + s * 0.45, y - s * 1.1, x + s * 1.1, y - s * 0.4, x, y + s * 0.35);
  ctx.fill();
}

function drawOne(ctx, g, id, t) {
  const { faceW: fw, faceH: fh, angle } = g;
  ctx.save();
  switch (id) {
    case "crown": {
      ctx.translate(g.top.x, g.top.y);
      ctx.rotate(angle);
      ctx.translate(0, -fh * 0.12);
      const w = fw * 0.95, h = fh * 0.38;
      ctx.fillStyle = goldGrad(ctx, -w / 2, -h, w / 2, 0);
      ctx.strokeStyle = "#6b4f12";
      ctx.lineWidth = Math.max(1, fw * 0.012);
      ctx.beginPath();
      ctx.moveTo(-w / 2, 0);
      ctx.lineTo(-w / 2, -h * 0.55);
      ctx.lineTo(-w * 0.3, -h * 0.25);
      ctx.lineTo(-w * 0.15, -h);
      ctx.lineTo(0, -h * 0.35);
      ctx.lineTo(w * 0.15, -h);
      ctx.lineTo(w * 0.3, -h * 0.25);
      ctx.lineTo(w / 2, -h * 0.55);
      ctx.lineTo(w / 2, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#0b7a50";
      for (const x of [-0.3, 0, 0.3]) { ctx.beginPath(); ctx.arc(x * w, -h * 0.13, fw * 0.035, 0, 7); ctx.fill(); }
      ctx.fillStyle = "#fff6d5";
      for (const x of [-0.15, 0.15]) { ctx.beginPath(); ctx.arc(x * w, -h, fw * 0.03, 0, 7); ctx.fill(); }
      break;
    }
    case "shades": {
      ctx.translate(g.eyeMid.x, g.eyeMid.y);
      ctx.rotate(angle);
      const w = fw * 0.36, h = fh * 0.13, gap = fw * 0.2;
      ctx.fillStyle = goldGrad(ctx, -fw / 2, 0, fw / 2, 0);
      ctx.fillRect(-gap * 0.55, -h * 0.55, gap * 1.1, fw * 0.03);
      ctx.fillRect(-fw * 0.5, -h * 0.5, fw * 0.1, fw * 0.025);
      ctx.fillRect(fw * 0.4, -h * 0.5, fw * 0.1, fw * 0.025);
      for (const s of [-1, 1]) {
        const cx = s * (gap / 2 + w / 2);
        ctx.beginPath();
        ctx.ellipse(cx, 0, w / 2, h, 0, 0, 7);
        const lens = ctx.createLinearGradient(cx, -h, cx, h);
        lens.addColorStop(0, "rgba(10,40,28,.92)"); lens.addColorStop(1, "rgba(0,87,58,.78)");
        ctx.fillStyle = lens;
        ctx.fill();
        ctx.lineWidth = fw * 0.022;
        ctx.strokeStyle = goldGrad(ctx, cx - w / 2, -h, cx + w / 2, h);
        ctx.stroke();
        ctx.fillStyle = "rgba(255,255,255,.35)";
        ctx.beginPath(); ctx.ellipse(cx - w * 0.18, -h * 0.35, w * 0.12, h * 0.18, -0.5, 0, 7); ctx.fill();
      }
      break;
    }
    case "puppy": {
      ctx.translate(g.top.x, g.top.y);
      ctx.rotate(angle);
      for (const s of [-1, 1]) {
        ctx.save();
        ctx.translate(s * fw * 0.42, fh * 0.02);
        ctx.rotate(s * 0.45);
        ctx.fillStyle = "#8b5a2b";
        ctx.beginPath(); ctx.ellipse(0, 0, fw * 0.15, fh * 0.3, 0, 0, 7); ctx.fill();
        ctx.fillStyle = "#d9a679";
        ctx.beginPath(); ctx.ellipse(0, fh * 0.03, fw * 0.08, fh * 0.2, 0, 0, 7); ctx.fill();
        ctx.restore();
      }
      ctx.restore(); ctx.save();
      ctx.translate(g.nose.x, g.nose.y);
      ctx.rotate(angle);
      ctx.fillStyle = "#2a1a10";
      ctx.beginPath(); ctx.ellipse(0, 0, fw * 0.1, fw * 0.07, 0, 0, 7); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.4)";
      ctx.beginPath(); ctx.ellipse(-fw * 0.03, -fw * 0.025, fw * 0.03, fw * 0.015, 0, 0, 7); ctx.fill();
      if (g.mouthOpen > 0.06) {
        ctx.restore(); ctx.save();
        ctx.translate(g.ll.x, g.ll.y);
        ctx.rotate(angle);
        ctx.fillStyle = "#ff7a9a";
        ctx.beginPath(); ctx.ellipse(0, fh * 0.08, fw * 0.09, fh * 0.12 * Math.min(1.6, g.mouthOpen * 8), 0, 0, 7); ctx.fill();
        ctx.strokeStyle = "#d94f72"; ctx.lineWidth = fw * 0.01;
        ctx.beginPath(); ctx.moveTo(0, fh * 0.02); ctx.lineTo(0, fh * 0.14); ctx.stroke();
      }
      break;
    }
    case "bunny": {
      ctx.translate(g.top.x, g.top.y);
      ctx.rotate(angle);
      for (const s of [-1, 1]) {
        ctx.save();
        ctx.translate(s * fw * 0.2, -fh * 0.05);
        ctx.rotate(s * (0.18 + 0.05 * Math.sin(t * 3)));
        ctx.fillStyle = "#fffaf2";
        ctx.strokeStyle = "#e9dcc4"; ctx.lineWidth = fw * 0.01;
        ctx.beginPath(); ctx.ellipse(0, -fh * 0.38, fw * 0.11, fh * 0.38, 0, 0, 7); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#ffc2d1";
        ctx.beginPath(); ctx.ellipse(0, -fh * 0.36, fw * 0.055, fh * 0.28, 0, 0, 7); ctx.fill();
        ctx.restore();
      }
      ctx.restore(); ctx.save();
      ctx.translate(g.nose.x, g.nose.y); ctx.rotate(angle);
      ctx.fillStyle = "#ff9fb5";
      ctx.beginPath(); ctx.moveTo(-fw * 0.05, -fw * 0.02); ctx.lineTo(fw * 0.05, -fw * 0.02); ctx.lineTo(0, fw * 0.04); ctx.closePath(); ctx.fill();
      break;
    }
    case "hearts": {
      const s = fw * (0.13 + 0.015 * Math.sin(t * 8));
      for (const e of [g.lEye, g.rEye]) heart(ctx, e.x, e.y + s * 0.2, s, "#ff2d55");
      for (let i = 0; i < 4; i++) {
        const k = (t * 0.5 + i / 4) % 1;
        heart(ctx, g.top.x + Math.sin(i * 2 + t * 2) * fw * 0.6, g.top.y - k * fh * 0.6, fw * 0.06 * (1 - k), `rgba(255,45,85,${1 - k})`);
      }
      break;
    }
    case "halo": {
      ctx.translate(g.top.x, g.top.y - fh * 0.12);
      ctx.rotate(angle);
      ctx.strokeStyle = goldGrad(ctx, -fw / 2, 0, fw / 2, 0);
      ctx.lineWidth = fw * 0.04;
      ctx.beginPath(); ctx.ellipse(0, 0, fw * 0.42, fh * 0.08, 0, 0, 7); ctx.stroke();
      for (let i = 0; i < 6; i++) {
        const a = t * 1.6 + (i * Math.PI) / 3;
        star(ctx, Math.cos(a) * fw * 0.42, Math.sin(a) * fh * 0.08, fw * 0.022, "#fff1b8");
      }
      break;
    }
    case "gent": {
      ctx.translate(g.top.x, g.top.y);
      ctx.rotate(angle);
      const w = fw * 0.7, h = fh * 0.55;
      ctx.fillStyle = "#111";
      ctx.fillRect(-w / 2, -h - fh * 0.05, w, h);
      ctx.beginPath(); ctx.ellipse(0, -fh * 0.05, fw * 0.62, fh * 0.07, 0, 0, 7); ctx.fill();
      ctx.fillStyle = "#00573a";
      ctx.fillRect(-w / 2, -fh * 0.05 - h * 0.28, w, h * 0.16);
      ctx.fillStyle = goldGrad(ctx, -w / 2, 0, w / 2, 0);
      ctx.fillRect(-w / 2, -fh * 0.05 - h * 0.3, w, h * 0.03);
      ctx.restore(); ctx.save();
      const mx = (g.nose.x + g.ul.x) / 2, my = (g.nose.y + g.ul.y) / 2;
      ctx.translate(mx, my); ctx.rotate(angle);
      ctx.fillStyle = "#2b1d12";
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(s * fw * 0.12, -fh * 0.05, s * fw * 0.25, fh * 0.02, s * fw * 0.3, -fh * 0.04);
        ctx.bezierCurveTo(s * fw * 0.22, fh * 0.07, s * fw * 0.1, fh * 0.04, 0, fh * 0.02);
        ctx.fill();
      }
      break;
    }
    case "blush": {
      for (const [c, e] of [[g.lc, g.lEye], [g.rc, g.rEye]]) {
        const x = c.x + (e.x - c.x) * 0.45, y = e.y + fh * 0.16;
        const r = ctx.createRadialGradient(x, y, 0, x, y, fw * 0.14);
        r.addColorStop(0, "rgba(255,105,140,.55)"); r.addColorStop(1, "rgba(255,105,140,0)");
        ctx.fillStyle = r;
        ctx.beginPath(); ctx.arc(x, y, fw * 0.14, 0, 7); ctx.fill();
      }
      for (let i = 0; i < 5; i++) star(ctx, g.lc.x - fw * 0.1 + i * fw * 0.3, g.top.y - fh * 0.05 + Math.sin(t * 2 + i) * fh * 0.04, fw * 0.015, "#fff2c4");
      break;
    }
    case "beauty": {
      // soft-focus skin glow inside the face oval
      const cx = (g.lc.x + g.rc.x) / 2, cy = (g.top.y + g.chin.y) / 2;
      const c = scratchOf(ctx.canvas.width, ctx.canvas.height);
      const s = c.getContext("2d");
      s.filter = `blur(${Math.max(2, Math.round(fw / 40))}px) brightness(1.08) saturate(1.1)`;
      s.clearRect(0, 0, c.width, c.height);
      s.drawImage(ctx.canvas, 0, 0);
      s.filter = "none";
      ctx.beginPath();
      ctx.ellipse(cx, cy, fw * 0.5, fh * 0.58, angle, 0, 7);
      ctx.clip();
      ctx.globalAlpha = 0.6;
      ctx.drawImage(c, 0, 0);
      break;
    }
  }
  ctx.restore();
}

export function drawFaceFilter(ctx, faces, id, W, H, t = 0, mirror = false) {
  if (!faces?.length || !id || id === "none") return;
  for (const f of faces) drawOne(ctx, faceGeo(f, W, H, mirror), id, t);
}

// Full frame render: source → crop → colour filter → face filter → effect.
export function renderFx(ctx, source, { W, H, sx = 0, sy = 0, sw, sh, css = "none", effect = "none", face = "none", faces = [], t = 0, mirror = false }) {
  ctx.save();
  if (mirror) { ctx.translate(W, 0); ctx.scale(-1, 1); }
  if (css !== "none" && "filter" in ctx) ctx.filter = css;
  ctx.drawImage(source, sx, sy, sw ?? (source.videoWidth || source.width), sh ?? (source.videoHeight || source.height), 0, 0, W, H);
  ctx.restore();
  ctx.filter = "none";
  // landmarks are relative to the cropped frame only when no crop is applied; adjust for crop
  if (face !== "none" && faces.length) {
    const fw = source.videoWidth || source.width, fh = source.videoHeight || source.height;
    const cw = sw ?? fw, ch = sh ?? fh;
    const mapped = faces.map((f) => f.map((p) => ({ x: (p.x * fw - sx) / cw, y: (p.y * fh - sy) / ch, z: p.z })));
    drawFaceFilter(ctx, mapped, face, W, H, t, mirror);
  }
  const e = EFFECTS.find((x) => x.id === effect);
  e?.draw?.(ctx, W, H, t);
}
