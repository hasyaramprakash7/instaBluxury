import React from "react";

export function timeAgo(ts, long = false) {
  const s = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  const units = [
    [31536000, "y", "year"],
    [604800, "w", "week"],
    [86400, "d", "day"],
    [3600, "h", "hour"],
    [60, "m", "minute"],
  ];
  for (const [n, short, word] of units) {
    if (s >= n) {
      const v = Math.floor(s / n);
      return long ? `${v} ${word}${v > 1 ? "s" : ""} ago` : `${v}${short}`;
    }
  }
  return long ? "Just now" : `${s}s`;
}

export function compact(n) {
  n = Number(n) || 0;
  if (n < 10000) return n.toLocaleString();
  if (n < 1e6) return (n / 1000).toFixed(n < 1e5 ? 1 : 0).replace(/\.0$/, "") + "K";
  return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
}

export const money = (n) => "₹" + (Math.round((Number(n) || 0) * 100) / 100).toLocaleString("en-IN");

export function dayLabel(ts) {
  const d = new Date(ts);
  const today = new Date();
  const diff = (today.setHours(0, 0, 0, 0) - new Date(ts).setHours(0, 0, 0, 0)) / 864e5;
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (diff === 0) return time;
  if (diff === 1) return `Yesterday ${time}`;
  if (diff < 7) return `${d.toLocaleDateString([], { weekday: "short" })} ${time}`;
  return d.toLocaleDateString([], { month: "short", day: "numeric", year: d.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined }) + ` ${time}`;
}

// Turns #tags, @mentions and links in text into navigable links.
export function RichText({ text, go }) {
  if (!text) return null;
  const parts = String(text).split(/((?:#|@)[\p{L}\p{N}_.]+|https?:\/\/[^\s]+)/gu);
  return parts.map((p, i) => {
    if (/^#[\p{L}\p{N}_]+/u.test(p)) {
      const tag = p.slice(1).replace(/[.]+$/, "");
      return (
        <a key={i} className="ht" onClick={(e) => { e.stopPropagation(); go(`/explore/tags/${encodeURIComponent(tag.toLowerCase())}`); }}>
          {p}
        </a>
      );
    }
    if (/^@[a-z0-9._]+/i.test(p)) {
      const u = p.slice(1).replace(/[.]+$/, "");
      return (
        <a key={i} className="mn" onClick={(e) => { e.stopPropagation(); go(`/${u.toLowerCase()}`); }}>
          {p}
        </a>
      );
    }
    if (/^https?:\/\//.test(p)) {
      return (
        <a key={i} className="mn" href={p} target="_blank" rel="noopener noreferrer nofollow" onClick={(e) => e.stopPropagation()}>
          {p.replace(/^https?:\/\//, "").slice(0, 40)}
        </a>
      );
    }
    return <React.Fragment key={i}>{p}</React.Fragment>;
  });
}

export const postUrl = (p) => `${location.origin}/${p.type === "reel" ? "reel" : "p"}/${p.id}`;
