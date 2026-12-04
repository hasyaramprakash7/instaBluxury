import React from "react";
import { useUploads, dismissUpload } from "../lib/uploads";
import * as I from "./Icons";

// Upload progress, pinned on every page and screen size while the user keeps browsing
export default function UploadDock() {
  const jobs = useUploads();
  if (!jobs.length) return null;
  return (
    <div className="uploads upload-dock" role="status" aria-live="polite">
      {jobs.map((j) => (
        <div key={j.id} className={"upload-card " + j.status}>
          <div className="upload-thumb">
            {j.thumb && (j.isVideo ? <video src={j.thumb} muted playsInline /> : <img src={j.thumb} alt="" />)}
            {j.status === "done" && <span className="ok"><I.Check size={18} /></span>}
          </div>
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="bold ellipsis">
              {j.status === "done" ? (j.kind === "story" ? "Added to your story" : "Uploaded") : j.status === "error" ? "Upload failed" : `Posting your ${j.kind}…`}
            </div>
            <div className="muted small ellipsis">{j.status === "error" ? j.error : j.status === "done" ? (j.kind === "story" ? "Your story is live" : "Your post is now at the top of your feed") : j.label}</div>
            {j.status === "working" && <div className="progress" style={{ marginTop: 6 }}><i style={{ width: `${Math.round(j.pct * 100)}%` }} /></div>}
          </div>
          {j.status === "error" && <button className="btn sm primary" onClick={j.retry}>Retry</button>}
          {j.status !== "working" && <button className="icon-btn" onClick={() => dismissUpload(j.id)} aria-label="Dismiss"><I.Close size={16} /></button>}
        </div>
      ))}
    </div>
  );
}

