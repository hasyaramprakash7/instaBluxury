// Background upload queue: the create screen hands over a job and closes; the user lands on Home
// and keeps scrolling while media is optimized, uploaded and published. Home shows a progress card
// at the top, then "Uploaded" with the new post first in the feed.
import { useEffect, useState } from "react";
import { api, uploadFile } from "./api";
import { RATIOS, processImage, compressVideo, extractAudio, videoThumbnail, videoMeta, canCompressVideo, fmtBytes } from "./media";

const bus = new EventTarget();
let jobs = []; // {id, kind, thumb, label, pct, status: 'working'|'done'|'error', error, post, retry}

const emit = () => bus.dispatchEvent(new Event("u"));
const update = (id, patch) => {
  jobs = jobs.map((j) => (j.id === id ? { ...j, ...patch } : j));
  emit();
};

export function useUploads() {
  const [list, setList] = useState(jobs);
  useEffect(() => {
    const h = () => setList(jobs);
    bus.addEventListener("u", h);
    return () => bus.removeEventListener("u", h);
  }, []);
  return list;
}

export const onPublished = (fn) => {
  const h = (e) => fn(e.detail);
  bus.addEventListener("published", h);
  return () => bus.removeEventListener("published", h);
};

export const dismissUpload = (id) => {
  jobs = jobs.filter((j) => j.id !== id);
  emit();
};

const busy = () => jobs.some((j) => j.status === "working");
if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", (e) => {
    if (busy()) {
      e.preventDefault();
      e.returnValue = "Your post is still uploading.";
    }
  });
}

// job: { kind, items:[{file,type,filter,url}], ratio, overlay, optimize, sound, body }
export function startUpload(job) {
  const id = "up" + Date.now();
  const first = job.items[0];
  jobs = [{ id, kind: job.kind, thumb: first?.url, isVideo: first?.type === "video", label: "Preparing…", pct: 0.02, status: "working" }, ...jobs];
  emit();
  run(id, job);
  return id;
}

async function run(id, job) {
  const { kind, items, ratio, overlay, optimize, sound } = job;
  const set = (label, pct) => update(id, { label, pct });
  try {
    const media = [];
    let originalAudio = null;
    const n = items.length;
    for (let i = 0; i < n; i++) {
      const it = items[i];
      const tag = n > 1 ? ` ${i + 1}/${n}` : "";
      const base = i / n;
      const span = 1 / n;
      if (it.type === "image") {
        set(`Optimizing photo${tag}`, base + span * 0.05);
        const out = await processImage(it.file, {
          ratio: RATIOS[ratio] || null,
          filter: it.filter,
          effect: it.effect || "none",
          face: it.face || "none",
          maxDim: kind === "story" ? 1920 : 1440,
          overlay: kind === "story" && overlay?.text ? overlay : null,
        });
        const up = await uploadFile(out.blob, (p) => set(`Uploading photo${tag} · ${fmtBytes(out.blob.size)}`, base + span * (0.1 + p * 0.85)));
        media.push({ key: up.key, media_type: "image", width: out.width, height: out.height });
      } else {
        const meta = await videoMeta(it.file);
        URL.revokeObjectURL(meta.el.src);
        if (kind === "story" && meta.duration > 60) throw new Error("Story videos can be up to 60 seconds");
        // The first video's own soundtrack becomes this post's "original audio" unless a library sound was chosen
        // The video's own soundtrack is always stored separately (even when a library sound replaces it)
        const wantAudio = !originalAudio;
        let out = { blob: it.file };
        const styled = (it.effect && it.effect !== "none") || (it.face && it.face !== "none") || it.filter !== "normal";
        if ((optimize || styled) && canCompressVideo()) {
          set(`Compressing video${tag} on your device`, base);
          out = await compressVideo(it.file, {
            maxDim: 1080,
            bitrate: kind === "post" ? 3_000_000 : 2_600_000,
            maxDuration: kind === "reel" ? 180 : 600,
            filter: it.filter,
            effect: it.effect || "none",
            face: it.face || "none",
            extract: wantAudio,
            onProgress: (p) => set(`Compressing video${tag} on your device`, base + span * p * 0.45),
          });
        }
        let audioFile = out.audio || null;
        if (wantAudio && !audioFile) {
          set(`Extracting audio${tag}`, base + span * 0.45);
          audioFile = await extractAudio(it.file, { maxDuration: Math.min(90, meta.duration) }).catch(() => null);
        }
        set(`Creating cover${tag}`, base + span * 0.47);
        const poster = await videoThumbnail(it.file).catch(() => null);
        const thumb = poster ? await uploadFile(poster) : null;
        const up = await uploadFile(out.blob, (p) => set(`Uploading video${tag} · ${fmtBytes(out.blob.size)}`, base + span * (0.5 + p * 0.42)));
        if (wantAudio) {
          if (audioFile) {
            set("Saving original audio", base + span * 0.94);
            const a = await uploadFile(audioFile).catch(() => null);
            originalAudio = a ? { key: a.key, duration: Math.min(meta.duration, 90) } : null;
          }
          // Fallback: the uploaded video itself serves as the audio source
          if (!originalAudio) originalAudio = { key: up.key, duration: meta.duration };
        }
        media.push({ key: up.key, media_type: "video", thumb_key: thumb?.key, width: out.width || meta.width, height: out.height || meta.height, duration: out.duration || meta.duration });
      }
    }
    set("Publishing", 0.97);
    const post = await api("/posts", {
      method: "POST",
      body: { ...job.body, type: kind, media, sound_id: sound?.id || undefined, original_audio: originalAudio || undefined },
    });
    update(id, { status: "done", pct: 1, label: kind === "story" ? "Added to your story" : "Uploaded", post });
    bus.dispatchEvent(new CustomEvent("published", { detail: post }));
    setTimeout(() => dismissUpload(id), 6000);
  } catch (e) {
    update(id, { status: "error", error: e.message || "Upload failed", label: "Upload failed", retry: () => { dismissUpload(id); startUpload(job); } });
  }
}
