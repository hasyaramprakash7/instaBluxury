import React, { useEffect, useRef, useState } from "react";
import { useApp, useLive } from "../lib/store";
import { api } from "../lib/api";
import { timeAgo, dayLabel, RichText } from "../lib/format";
import { processImage } from "../lib/media";
import { Avatar, Modal, Spinner, Name, Switch } from "../components/ui";
import * as I from "../components/Icons";
import { startCall, usePresence } from "../lib/calls";

// Live status: "Active now" only while they have the app open on screen
function ActiveText({ user, fallback }) {
  const p = usePresence(user?.id);
  if (p.online) return <span className="active-now">Active now</span>;
  if (p.last && Date.now() - p.last < 24 * 3600e3) return `Active ${timeAgo(p.last)} ago`;
  return fallback;
}

const REACTS = ["❤️", "😂", "😮", "😢", "😡", "👍"];

function ConvAvatar({ c, size = 56 }) {
  const online = usePresence(c.is_group ? null : c.others[0]?.id).online;
  if (c.is_group && !c.avatar_url) {
    return (
      <div style={{ position: "relative", width: size, height: size, flex: "none" }}>
        <div style={{ position: "absolute", top: 0, left: 0 }}><Avatar user={c.others[0]} size={size * 0.72} /></div>
        <div style={{ position: "absolute", bottom: 0, right: 0, border: "2px solid var(--bg)", borderRadius: "50%" }}><Avatar user={c.others[1] || c.others[0]} size={size * 0.72} /></div>
      </div>
    );
  }
  const other = c.is_group ? { avatar_url: c.avatar_url, username: c.name } : c.others[0];
  return <Avatar user={other} size={size} online={online} />;
}

function NewChatModal({ onClose, onCreated }) {
  const { me } = useApp();
  const [q, setQ] = useState("");
  const [res, setRes] = useState([]);
  const [sel, setSel] = useState([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => api(q.trim() ? `/search?q=${encodeURIComponent(q)}` : "/suggestions").then((r) => setRes(r.users.filter((u) => u.id !== me.id))), 200);
    return () => clearTimeout(t);
  }, [q]);
  const create = async () => {
    setBusy(true);
    const r = await api("/conversations", { method: "POST", body: { user_ids: sel.map((u) => u.id), group: sel.length > 1, name } });
    setBusy(false);
    onCreated(r.conversation);
  };
  return (
    <Modal title="New message" onClose={onClose}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 16px", borderBottom: "1px solid var(--sep)", flexWrap: "wrap" }}>
        <b>To:</b>
        {sel.map((u) => (
          <span key={u.id} className="chip" style={{ background: "rgba(10,132,255,.12)", color: "var(--primary)", borderColor: "transparent" }} onClick={() => setSel(sel.filter((x) => x.id !== u.id))}>
            {u.username} ✕
          </span>
        ))}
        <input autoFocus style={{ flex: 1, border: 0, outline: 0, background: "none", padding: 6, minWidth: 100 }} placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {sel.length > 1 && (
        <div style={{ padding: "8px 16px" }}>
          <input className="input" placeholder="Group name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
      )}
      <div className="modal-body" style={{ minHeight: 300 }}>
        {res.map((u) => {
          const on = sel.some((x) => x.id === u.id);
          return (
            <div key={u.id} className="result-row" style={{ padding: "8px 16px" }} onClick={() => setSel(on ? sel.filter((x) => x.id !== u.id) : [...sel, u])}>
              <Avatar user={u} size={44} />
              <div className="grow"><div className="bold">{u.full_name}</div><div className="muted small">{u.username}</div></div>
              <div style={{ width: 24, height: 24, borderRadius: "50%", border: on ? 0 : "2px solid var(--text)", background: on ? "var(--primary)" : "none", color: "#fff", display: "grid", placeItems: "center" }}>
                {on && <I.Check size={14} sw={3} />}
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ padding: 16 }}>
        <button className="btn primary block" disabled={!sel.length || busy} onClick={create}>{sel.length > 1 ? "Create group chat" : "Chat"}</button>
      </div>
    </Modal>
  );
}

function ChatDetails({ conv, onClose, onChanged }) {
  const { me, go, toast } = useApp();
  const [name, setName] = useState(conv.name);
  const [adding, setAdding] = useState(false);
  const isAdmin = conv.my_role === "admin";
  const patch = async (body) => {
    await api(`/conversations/${conv.id}`, { method: "PATCH", body }).catch((e) => toast(e.message));
    onChanged();
  };
  return (
    <Modal title="Details" onClose={onClose}>
      <div className="modal-body" style={{ padding: 16 }}>
        <div className="adv-row"><span>Mute messages</span><Switch on={conv.muted} onChange={(v) => patch({ muted: v })} /></div>
        {conv.is_group && (
          <>
            <label className="label">Group name</label>
            <div className="row">
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
              <button className="btn" onClick={() => patch({ name })}>Save</button>
            </div>
          </>
        )}
        <div className="row" style={{ justifyContent: "space-between", margin: "18px 0 6px" }}>
          <span className="bold">Members</span>
          {conv.is_group && <button className="btn ghost sm" onClick={() => setAdding(true)}>Add people</button>}
        </div>
        {conv.members.map((m) => (
          <div key={m.id} className="user-row">
            <Avatar user={m} size={40} onClick={() => go(`/${m.username}`)} />
            <div className="grow"><div className="bold">{m.username}</div><div className="muted small">{m.role === "admin" ? "Admin" : m.full_name}</div></div>
            {conv.is_group && isAdmin && m.id !== me.id && <button className="btn sm" onClick={() => patch({ remove_user_id: m.id })}>Remove</button>}
          </div>
        ))}
        {conv.is_group && (
          <button className="btn danger block" style={{ marginTop: 16 }} onClick={async () => { if (confirm("Leave this group?")) { await api(`/conversations/${conv.id}/leave`, { method: "POST" }); onClose(); go("/direct/inbox"); } }}>
            Leave chat
          </button>
        )}
        {!conv.is_group && (
          <button className="btn block" style={{ marginTop: 16, color: "var(--danger)" }} onClick={async () => { if (confirm(`Block ${conv.others[0].username}?`)) { await api(`/users/${conv.others[0].id}/block`, { method: "POST" }); toast("Blocked"); onClose(); } }}>
            Block
          </button>
        )}
      </div>
      {adding && <AddMembers conv={conv} onClose={() => { setAdding(false); onChanged(); }} />}
    </Modal>
  );
}

function AddMembers({ conv, onClose }) {
  const [q, setQ] = useState("");
  const [res, setRes] = useState([]);
  useEffect(() => {
    const t = setTimeout(() => api(q ? `/search?q=${encodeURIComponent(q)}` : "/suggestions").then((r) => setRes(r.users.filter((u) => !conv.members.some((m) => m.id === u.id)))), 200);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <Modal title="Add people" onClose={onClose}>
      <div style={{ padding: 12 }}><input className="input" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="modal-body" style={{ minHeight: 240 }}>
        {res.map((u) => (
          <div key={u.id} className="result-row" style={{ padding: "8px 16px" }} onClick={async () => { await api(`/conversations/${conv.id}`, { method: "PATCH", body: { add_user_ids: [u.id] } }); onClose(); }}>
            <Avatar user={u} size={40} /><div className="grow bold">{u.username}</div><I.PlusThin size={18} />
          </div>
        ))}
      </div>
    </Modal>
  );
}

function Message({ m, me, conv, onReact, onUnsend, onReply, showAvatar, byId }) {
  const { go, open } = useApp();
  const [pick, setPick] = useState(false);
  const mine = m.sender_id === me.id;
  const sender = conv.members.find((x) => x.id === m.sender_id);
  if (m.kind === "system") return <div className="sys-msg">{m.text}</div>;
  if (m.kind === "call") {
    const [media, outcome] = String(m.call || m.ref_id || "").split(":");
    const missed = outcome && outcome !== "completed";
    const peer = mine ? conv.others?.[0] : sender;
    return (
      <div className={"msg-row" + (mine ? " me" : "")}>
        <button className={"call-bubble" + (missed ? " missed" : "")} onClick={() => peer && startCall(peer, media === "video" ? "video" : "audio")} title="Call back">
          <span className="cb-ic">{media === "video" ? <I.VideoCall size={20} /> : <I.Phone size={20} />}</span>
          <span><b>{m.text}</b><small className="muted">{timeAgo(m.created)} · Tap to call back</small></span>
        </button>
      </div>
    );
  }
  const emojiOnly = m.kind === "text" && /^\p{Extended_Pictographic}{1,3}$/u.test(m.text.trim());
  const replied = m.reply_to ? byId[m.reply_to] : null;
  let body;
  if (m.unsent) body = <div className="bubble unsent">Message unsent</div>;
  else if (m.kind === "post" || m.kind === "story_reply") {
    const r = m.ref || {};
    body = (
      <div>
        {m.kind === "story_reply" && <div className="muted small" style={{ margin: "0 8px 4px", textAlign: mine ? "right" : "left" }}>{mine ? "You replied to their story" : "Replied to your story"}</div>}
        {r.missing || r.expired ? (
          <div className="bubble unsent">{m.kind === "story_reply" ? "Story unavailable" : "Post unavailable"}</div>
        ) : (
          <div className="shared-post" onClick={() => (m.kind === "post" ? (r.type === "reel" ? go(`/reel/${r.id}`) : open("post", { postId: r.id })) : null)} style={m.kind === "story_reply" ? { width: 140 } : null}>
            {m.kind === "post" && <div className="sp-hd"><Avatar user={{ avatar_url: r.avatar_url, username: r.username }} size={24} />{r.username}</div>}
            {r.media_type === "video" ? <video src={r.media_url} muted playsInline preload="metadata" style={m.kind === "story_reply" ? { width: 140, height: 220 } : null} /> : <img src={r.media_url} alt="" style={m.kind === "story_reply" ? { width: 140, height: 220 } : null} />}
            {m.kind === "post" && r.caption && <div className="sp-cap"><b>{r.username}</b> {r.caption}</div>}
          </div>
        )}
        {m.kind === "story_reply" && m.text && <div className={"bubble" + (/^\p{Extended_Pictographic}+$/u.test(m.text) ? " big" : "")} style={{ marginTop: 4 }}>{m.text}</div>}
      </div>
    );
  } else if (m.kind === "image" || m.kind === "video") {
    body = (
      <div className="bubble media">
        {m.kind === "video" ? <video src={m.media_url} controls playsInline /> : <img src={m.media_url} alt="" onClick={() => window.open(m.media_url, "_blank")} />}
        {m.text && <div style={{ padding: "6px 10px" }}>{m.text}</div>}
      </div>
    );
  } else {
    body = <div className={"bubble" + (emojiOnly || m.kind === "like" ? " big" : "")}><RichText text={m.text} go={go} /></div>;
  }
  const grouped = {};
  for (const r of m.reactions) grouped[r.emoji] = (grouped[r.emoji] || 0) + 1;
  return (
    <div className={"msg-row" + (mine ? " me" : "") + (m.reactions.length ? " has-react" : "")} style={{ marginTop: showAvatar ? 8 : 0 }} onDoubleClick={() => !m.unsent && onReact(m, "❤️")}>
      {!mine && <div style={{ width: 28, flex: "none" }}>{showAvatar && <Avatar user={sender} size={28} />}</div>}
      <div style={{ position: "relative", minWidth: 0 }}>
        {conv.is_group && !mine && showAvatar && <div className="muted small" style={{ margin: "0 0 2px 12px" }}>{sender?.username}</div>}
        {replied && <div className="reply-quote" style={{ textAlign: mine ? "right" : "left" }}>↩ {replied.unsent ? "Unsent message" : replied.text || "Attachment"}</div>}
        {body}
        {m.reactions.length > 0 && (
          <div className="reactions" title={m.reactions.map((r) => conv.members.find((x) => x.id === r.user_id)?.username + " " + r.emoji).join(", ")}>
            {Object.entries(grouped).map(([e, n]) => `${e}${n > 1 ? n : ""}`).join(" ")}
          </div>
        )}
        {pick && (
          <div className="react-pick" style={mine ? { right: 0 } : { left: 0 }} onMouseLeave={() => setPick(false)}>
            {REACTS.map((e) => <button key={e} onClick={() => { onReact(m, e); setPick(false); }}>{e}</button>)}
          </div>
        )}
      </div>
      {!m.unsent && (
        <div className="msg-tools">
          <button className="icon-btn" style={{ padding: 4 }} onClick={() => setPick(!pick)} title="React"><I.Smile size={16} /></button>
          <button className="icon-btn" style={{ padding: 4 }} onClick={() => onReply(m)} title="Reply"><I.Reply size={16} /></button>
          {mine && <button className="icon-btn" style={{ padding: 4 }} onClick={() => onUnsend(m)} title="Unsend"><I.Trash size={16} /></button>}
        </div>
      )}
    </div>
  );
}

function ChatView({ id, onBack, onRead }) {
  const { me, go, toast } = useApp();
  const [d, setD] = useState(null);
  const [text, setText] = useState("");
  const [reply, setReply] = useState(null);
  const [details, setDetails] = useState(false);
  const [sending, setSending] = useState(false);
  const stream = useRef();
  const fileRef = useRef();
  const load = async () => {
    try {
      const r = await api(`/conversations/${encodeURIComponent(id)}`);
      setD(r);
      onRead();
    } catch (e) {
      toast(e.message);
      go("/direct/inbox", { replace: true });
    }
  };
  useEffect(() => {
    setD(null);
    load();
  }, [id]);
  useEffect(() => {
    if (stream.current) stream.current.scrollTop = stream.current.scrollHeight;
  }, [d?.messages.length]);
  useLive("message", (ev) => ev.conversation_id === id && load());

  const send = async (body) => {
    setSending(true);
    try {
      await api(`/conversations/${encodeURIComponent(id)}/messages`, { method: "POST", body: { ...body, reply_to: reply?.id } });
      setText("");
      setReply(null);
      await load();
    } catch (e) {
      toast(e.message);
    }
    setSending(false);
  };
  const sendFile = async (f) => {
    if (!f) return;
    setSending(true);
    try {
      const out = f.type.startsWith("image/") ? (await processImage(f, { maxDim: 1440 })).blob : f;
      const fd = new FormData();
      fd.append("file", out, out.name || "file");
      await api(`/conversations/${encodeURIComponent(id)}/messages`, { method: "POST", form: fd });
      await load();
    } catch (e) {
      toast(e.message);
    }
    setSending(false);
  };
  const react = async (m, emoji) => {
    await api(`/messages/${m.id}/react`, { method: "POST", body: { emoji } }).catch(() => {});
    load();
  };
  const unsend = async (m) => {
    if (!confirm("Unsend message? It will be removed for everyone.")) return;
    await api(`/messages/${m.id}`, { method: "DELETE" }).catch(() => {});
    load();
  };

  if (!d) return <div className="dm-chat"><Spinner /></div>;
  const c = d.conversation;
  const byId = Object.fromEntries(d.messages.map((m) => [m.id, m]));
  const lastMine = [...d.messages].reverse().find((m) => m.sender_id === me.id && m.kind !== "system");
  const other = c.others[0];
  return (
    <div className="dm-chat">
      <div className="dm-chat-hd">
        <button className="icon-btn mobile-only" onClick={onBack} aria-label="Back"><I.Back /></button>
        <ConvAvatar c={c} size={44} />
        <div className="grow" style={{ cursor: "pointer" }} onClick={() => (c.is_group ? setDetails(true) : go(`/${other.username}`))}>
          <div className="bold ellipsis">{c.is_group ? c.name || "Group" : other?.full_name || other?.username}</div>
          <div className="muted small">
            {c.is_group ? `${c.members.length} members` : <ActiveText user={other} fallback={other?.username} />}
          </div>
        </div>
        {!c.is_group && other && (
          <>
            <button className="icon-btn" onClick={() => startCall(other, "audio")} aria-label="Audio call"><I.Phone /></button>
            <button className="icon-btn" onClick={() => startCall(other, "video")} aria-label="Video call"><I.VideoCall /></button>
          </>
        )}
        <button className="icon-btn" onClick={() => setDetails(true)} aria-label="Details"><I.Info /></button>
      </div>
      <div className="dm-stream" ref={stream}>
        <div className="dm-intro">
          <div style={{ display: "grid", placeItems: "center", marginBottom: 10 }}><ConvAvatar c={c} size={96} /></div>
          <div className="bold" style={{ fontSize: 20 }}>{c.is_group ? c.name : other?.full_name}</div>
          {!c.is_group && <div className="muted">{other?.username} • BLuxury</div>}
          {!c.is_group && <button className="btn sm" style={{ marginTop: 12 }} onClick={() => go(`/${other.username}`)}>View profile</button>}
        </div>
        {d.messages.map((m, i) => {
          const prev = d.messages[i - 1];
          const gap = !prev || m.created - prev.created > 15 * 60000;
          const showAvatar = !prev || prev.sender_id !== m.sender_id || gap || prev.kind === "system";
          return (
            <React.Fragment key={m.id}>
              {gap && <div className="ts-sep">{dayLabel(m.created)}</div>}
              <Message m={m} me={me} conv={c} byId={byId} onReact={react} onUnsend={unsend} onReply={setReply} showAvatar={showAvatar} />
            </React.Fragment>
          );
        })}
        {lastMine && d.seen_until >= lastMine.created && !c.is_group && <div className="seen-lbl">Seen</div>}
      </div>
      {reply && (
        <div className="reply-bar">
          <span className="ellipsis">Replying to <b>{reply.sender_id === me.id ? "yourself" : c.members.find((x) => x.id === reply.sender_id)?.username}</b>: {reply.text || "attachment"}</span>
          <button className="icon-btn" style={{ padding: 0 }} onClick={() => setReply(null)}><I.Close size={14} /></button>
        </div>
      )}
      <form className="dm-input" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send({ text }); }}>
        <button type="button" className="icon-btn" style={{ padding: 4 }} onClick={() => setText((t) => t + "😊")} aria-label="Emoji"><I.Smile /></button>
        <input placeholder="Message…" value={text} onChange={(e) => setText(e.target.value)} />
        {text.trim() ? (
          <button className="send" disabled={sending}>Send</button>
        ) : (
          <>
            <button type="button" className="icon-btn" style={{ padding: 4 }} onClick={() => fileRef.current.click()} aria-label="Send photo or video"><I.ImageIc /></button>
            <input ref={fileRef} type="file" accept="image/*,video/*" hidden onChange={(e) => { sendFile(e.target.files[0]); e.target.value = ""; }} />
            <button type="button" className="icon-btn" style={{ padding: 4 }} onClick={() => send({ kind: "like", text: "❤️" })} aria-label="Send like"><I.Heart /></button>
          </>
        )}
      </form>
      {details && <ChatDetails conv={c} onClose={() => setDetails(false)} onChanged={load} />}
    </div>
  );
}

export default function Direct({ threadId, newTo }) {
  const { me, go, refreshMe } = useApp();
  const [convs, setConvs] = useState(null);
  const [creating, setCreating] = useState(false);
  const [tab, setTab] = useState("primary");
  const load = () => api("/conversations").then((r) => setConvs(r.conversations)).catch(() => setConvs([]));
  useEffect(() => {
    load();
  }, []);
  useLive("message", () => load());
  useEffect(() => {
    if (newTo) api("/conversations", { method: "POST", body: { user_ids: [newTo] } }).then((r) => go(`/direct/t/${encodeURIComponent(r.conversation.id)}`, { replace: true }));
  }, [newTo]);

  const list = (convs || []).filter((c) => (tab === "groups" ? c.is_group : tab === "requests" ? false : true));
  return (
    <div className={"dm" + (threadId ? " in-chat" : "")}>
      <div className="dm-list">
        <div className="dm-list-hd">
          <h2>{me.username} <I.ChevronD size={16} /></h2>
          <button className="icon-btn" onClick={() => setCreating(true)} aria-label="New message"><I.Edit /></button>
        </div>
        <div className="row" style={{ padding: "0 24px 8px", gap: 18 }}>
          {["primary", "groups", "requests"].map((t) => (
            <button key={t} className="btn ghost sm" style={{ padding: "4px 0", color: tab === t ? "var(--text)" : "var(--text-2)", textTransform: "capitalize", borderBottom: tab === t ? "1px solid var(--text)" : "1px solid transparent", borderRadius: 0 }} onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
        </div>
        <div className="dm-threads">
          {!convs && <Spinner />}
          {convs && !list.length && (
            <div className="muted" style={{ textAlign: "center", padding: 40 }}>{tab === "requests" ? "No message requests." : "No messages yet."}</div>
          )}
          {list.map((c) => (
            <div key={c.id} className={"thread" + (c.id === threadId ? " on" : "") + (c.unread ? " unread" : "")} onClick={() => go(`/direct/t/${encodeURIComponent(c.id)}`)}>
              <ConvAvatar c={c} />
              <div className="grow">
                <div className="nm ellipsis">{c.is_group ? c.name || "Group" : c.others[0]?.full_name || c.others[0]?.username}</div>
                <div className="lm ellipsis">
                  {c.last_message ? `${c.last_message.mine ? "You: " : ""}${c.last_message.text} · ${timeAgo(c.last_message.created)}` : c.is_group ? "Start chatting" : <ActiveText user={c.others[0]} fallback="Start chatting" />}
                </div>
              </div>
              {c.muted && <span className="muted"><I.VolumeOff size={14} /></span>}
              {c.unread > 0 && <span className="ud" />}
            </div>
          ))}
        </div>
      </div>
      {threadId ? (
        <ChatView id={threadId} onBack={() => go("/direct/inbox")} onRead={() => { load(); refreshMe(); }} />
      ) : (
        <div className="dm-chat">
          <div className="dm-empty">
            <div>
              <div className="empty"><div className="em-ic" style={{ width: 96, height: 96 }}><I.Messenger size={48} /></div></div>
              <div style={{ fontSize: 20, marginTop: -40 }}>Your messages</div>
              <p className="muted">Send private photos, reels and messages to a friend or group.</p>
              <button className="btn primary" onClick={() => setCreating(true)}>Send message</button>
            </div>
          </div>
        </div>
      )}
      {creating && <NewChatModal onClose={() => setCreating(false)} onCreated={(c) => { setCreating(false); load(); go(`/direct/t/${encodeURIComponent(c.id)}`); }} />}
    </div>
  );
}
