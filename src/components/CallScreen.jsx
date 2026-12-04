// Full-screen call UI (incoming ring, outgoing, active) with a minimised floating window.
import React, { useEffect, useRef, useState } from "react";
import { useCall, acceptCall, declineCall, hangUp, toggleMute, toggleCamera, flipCamera, setMinimized } from "../lib/calls";
import { Avatar } from "./ui";
import * as I from "./Icons";

const Mic = ({ off, size = 24 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" />{off && <path d="M3 3l18 18" />}
  </svg>
);
const Cam = ({ off, size = 24 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="6" width="13" height="12" rx="2" /><path d="m16 10 5-3v10l-5-3z" />{off && <path d="M3 3l18 18" />}
  </svg>
);
const Phone = ({ size = 26, down }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" style={down ? { transform: "rotate(135deg)" } : null}>
    <path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1z" />
  </svg>
);

function Video({ stream, muted, mirror, className }) {
  const ref = useRef(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (v.srcObject !== stream) v.srcObject = stream || null;
    v.play?.().catch(() => {});
  }, [stream, stream?.getTracks().length]);
  return <video ref={ref} className={className} autoPlay playsInline muted={muted} style={mirror ? { transform: "scaleX(-1)" } : null} />;
}
function Audio({ stream }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream || null;
    ref.current?.play?.().catch(() => {});
  }, [stream, stream?.getTracks().length]);
  return <audio ref={ref} autoPlay />;
}

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const REASONS = {
  declined: "Call declined", busy: "On another call", unavailable: "Unavailable right now", no_answer: "No answer",
  missed: "Missed call", remote_ended: "Call ended", ended: "Call ended", cancelled: "Call cancelled",
  permission: "Allow microphone/camera access to call", nodevice: "No microphone or camera found", error: "Couldn't start the call",
  answered_elsewhere: "Answered on another device", declined_by_me: "Call declined",
};

export default function CallScreen() {
  const c = useCall();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (c.status !== "active") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [c.status]);
  if (c.status === "idle" || !c.peer) return null;
  const video = c.media === "video";
  const elapsed = c.startedAt ? (now - c.startedAt) / 1000 : 0;
  const label =
    c.status === "incoming" ? `Incoming ${video ? "video" : "audio"} call` :
    c.status === "outgoing" ? (c.ringing ? "Ringing…" : "Calling…") :
    c.status === "connecting" ? "Connecting…" :
    c.status === "ended" ? REASONS[c.reason] || "Call ended" :
    c.reconnecting ? "Reconnecting…" : fmt(elapsed);

  if (c.minimized && c.status === "active") {
    return (
      <div className="call-mini" onClick={() => setMinimized(false)}>
        {video && c.remoteVideo ? <Video stream={c.remoteStream} className="cm-v" /> : <Avatar user={c.peer} size={44} />}
        {!video && <Audio stream={c.remoteStream} />}
        <div className="cm-t"><b className="ellipsis">{c.peer.username}</b><span>{label}</span></div>
        <button className="cm-end" onClick={(e) => { e.stopPropagation(); hangUp(); }} aria-label="End call"><Phone size={18} down /></button>
      </div>
    );
  }

  return (
    <div className={"call" + (video ? " is-video" : "")} role="dialog" aria-label="Call">
      {video && c.remoteStream && c.remoteVideo && c.status === "active" ? (
        <Video stream={c.remoteStream} className="call-remote" />
      ) : (
        <div className="call-bg" style={c.peer.avatar_url ? { backgroundImage: `url(${c.peer.avatar_url})` } : null} />
      )}
      {!video && c.remoteStream && <Audio stream={c.remoteStream} />}
      {video && c.localStream && <Video stream={c.localStream} muted mirror={c.facing === "user"} className={"call-local" + (c.status === "active" ? "" : " big")} />}

      <div className="call-top">
        {c.status === "active" && <button className="icon-btn" onClick={() => setMinimized(true)} aria-label="Minimise"><I.ChevronD size={26} /></button>}
        <div className="grow" />
        {c.status === "active" && c.stats && (
          <span className={"call-q " + c.quality} title={`${c.stats.rtt ?? "–"} ms · ${c.stats.lossPct}% loss · ${c.stats.kbps} kbps · ${c.stats.relay ? "relay" : "direct"}`}>
            <i /><i /><i /> {c.stats.rtt != null ? `${c.stats.rtt} ms` : ""}
          </span>
        )}
      </div>

      {(!video || c.status !== "active" || !c.remoteVideo) && (
        <div className="call-id">
          <div className={"call-av" + (c.status === "incoming" || c.status === "outgoing" ? " pulse" : "")}><Avatar user={c.peer} size={112} /></div>
          <h2>{c.peer.full_name || c.peer.username}</h2>
          <div className="call-label">{label}</div>
        </div>
      )}
      {video && c.status === "active" && c.remoteVideo && <div className="call-chip">{c.peer.username} · {label}</div>}

      <div className="call-ctrls">
        {c.status === "incoming" ? (
          <>
            <button className="cbtn red" onClick={declineCall} aria-label="Decline"><Phone down /></button>
            {video && <button className="cbtn" onClick={() => acceptCall(true)} aria-label="Answer with audio only"><Mic /></button>}
            <button className="cbtn green" onClick={() => acceptCall(false)} aria-label="Accept">{video ? <Cam /> : <Phone />}</button>
          </>
        ) : c.status === "ended" ? null : (
          <>
            <button className={"cbtn" + (c.muted ? " on" : "")} onClick={toggleMute} aria-label={c.muted ? "Unmute" : "Mute"}><Mic off={c.muted} /></button>
            {video && <button className={"cbtn" + (c.cameraOff ? " on" : "")} onClick={toggleCamera} aria-label={c.cameraOff ? "Turn camera on" : "Turn camera off"}><Cam off={c.cameraOff} /></button>}
            {video && <button className="cbtn" onClick={flipCamera} aria-label="Flip camera"><I.Flip /></button>}
            <button className="cbtn red" onClick={hangUp} aria-label="End call"><Phone down /></button>
          </>
        )}
      </div>
    </div>
  );
}
