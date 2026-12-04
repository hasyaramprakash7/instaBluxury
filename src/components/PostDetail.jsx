import React, { useEffect, useRef, useState } from "react";
import { useApp, usePost, usePostActions, patchPost } from "../lib/store";
import { api } from "../lib/api";
import { timeAgo, compact, RichText } from "../lib/format";
import { Avatar, Name, Spinner } from "./ui";
import { MediaCarousel } from "./Media";
import { PostHeader, ActionBar, LikesLine } from "./PostCard";
import * as I from "./Icons";

const QUICK = ["❤️", "🙌", "🔥", "👏", "😢", "😍", "😮", "😂"];

function CommentItem({ c, post, onReply, onChange, canPin }) {
  const { go, requireAuth, toast } = useApp();
  const [liked, setLiked] = useState(c.liked);
  const [likes, setLikes] = useState(c.like_count);
  const toggleLike = () =>
    requireAuth(async () => {
      setLiked(!liked);
      setLikes(likes + (liked ? -1 : 1));
      await api(`/comments/${c.id}/like`, { method: "POST" }).catch(() => {});
    });
  const del = async () => {
    if (!confirm("Delete comment?")) return;
    await api(`/comments/${c.id}`, { method: "DELETE" }).catch((e) => toast(e.message));
    patchPost(post.id, (p) => ({ comment_count: Math.max(0, p.comment_count - 1 - (c.replies?.length || 0)) }));
    onChange();
  };
  const pin = async () => {
    await api(`/comments/${c.id}/pin`, { method: "POST" }).catch((e) => toast(e.message));
    onChange();
  };
  return (
    <div className="cmt">
      <Avatar user={c.user} size={32} onClick={() => go(`/${c.user.username}`)} />
      <div className="body">
        {c.pinned && <div className="pinned-lbl"><I.Pin size={11} /> Pinned by author</div>}
        <Name user={c.user} onClick={() => go(`/${c.user.username}`)} className="bold" />
        {c.by_author && <span className="author-tag">• Author</span>}{" "}
        <RichText text={c.text} go={go} />
        <div className="meta">
          <span>{timeAgo(c.created)}</span>
          {likes > 0 && <span>{likes} like{likes > 1 ? "s" : ""}</span>}
          <button onClick={() => onReply(c)}>Reply</button>
          {canPin && !c.parent_id && <button onClick={pin}>{c.pinned ? "Unpin" : "Pin"}</button>}
          {c.can_delete && <button onClick={del}>Delete</button>}
        </div>
      </div>
      <button className="heart" onClick={toggleLike} aria-label="Like comment">
        {liked ? <span style={{ color: "#ff3040" }}><I.Heart on size={12} /></span> : <I.Heart size={12} />}
      </button>
    </div>
  );
}

export function CommentsPanel({ post, inputRef, header, beforeFoot }) {
  const { requireAuth, toast, me, go } = useApp();
  const [data, setData] = useState(null);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState(null);
  const [openReplies, setOpenReplies] = useState({});
  const [busy, setBusy] = useState(false);
  const localRef = useRef();
  const ref = inputRef || localRef;
  const load = () => api(`/posts/${post.id}/comments`).then(setData).catch(() => setData({ comments: [] }));
  useEffect(() => {
    load();
  }, [post.id]);

  const submit = (e) => {
    e?.preventDefault();
    if (!text.trim()) return;
    requireAuth(async () => {
      setBusy(true);
      try {
        await api(`/posts/${post.id}/comments`, { method: "POST", body: { text, parent_id: replyTo?.id } });
        patchPost(post.id, (p) => ({ comment_count: p.comment_count + 1 }));
        if (replyTo) setOpenReplies((o) => ({ ...o, [replyTo.parent_id || replyTo.id]: true }));
        setText("");
        setReplyTo(null);
        load();
      } catch (err) {
        toast(err.message);
      }
      setBusy(false);
    });
  };
  const reply = (c) => {
    setReplyTo(c);
    setText(`@${c.user.username} `);
    ref.current?.focus();
  };

  return (
    <>
      <div className="d-comments">
        {header}
        {post.caption && (
          <div className="cmt">
            <Avatar user={post.user} size={32} onClick={() => go(`/${post.user.username}`)} />
            <div className="body">
              <Name user={post.user} className="bold" onClick={() => go(`/${post.user.username}`)} />{" "}
              <RichText text={post.caption} go={go} />
              <div className="meta"><span>{timeAgo(post.created)}{post.edited ? " • Edited" : ""}</span></div>
            </div>
          </div>
        )}
        {!data && <Spinner />}
        {data && !data.comments.length && !post.caption && (
          <div style={{ textAlign: "center", padding: "60px 0" }}>
            <h3 style={{ fontSize: 22, margin: 0 }}>No comments yet.</h3>
            <p className="muted">Start the conversation.</p>
          </div>
        )}
        {data?.comments.map((c) => (
          <div key={c.id}>
            <CommentItem c={c} post={post} onReply={reply} onChange={load} canPin={data.can_pin} />
            {c.replies?.length > 0 && (
              <>
                <button className="replies-toggle" onClick={() => setOpenReplies((o) => ({ ...o, [c.id]: !o[c.id] }))}>
                  {openReplies[c.id] ? "Hide replies" : `View replies (${c.replies.length})`}
                </button>
                {openReplies[c.id] && (
                  <div style={{ marginLeft: 44 }}>
                    {c.replies.map((r) => <CommentItem key={r.id} c={r} post={post} onReply={() => reply({ ...r, parent_id: c.id })} onChange={load} />)}
                  </div>
                )}
              </>
            )}
          </div>
        ))}
      </div>
      {beforeFoot}
      {post.comments_off && !post.is_mine ? (
        <div className="d-foot muted" style={{ textAlign: "center", padding: 14 }}>Commenting has been turned off.</div>
      ) : (
        <div className="d-foot" style={{ borderTop: header ? undefined : 0 }}>
          {me && (
            <div className="emoji-row">
              {QUICK.map((e) => <button key={e} onClick={() => setText((t) => t + e)}>{e}</button>)}
            </div>
          )}
          {replyTo && (
            <div className="muted small row" style={{ justifyContent: "space-between", padding: "4px 0" }}>
              Replying to {replyTo.user.username}
              <button className="icon-btn" style={{ padding: 2 }} onClick={() => { setReplyTo(null); setText(""); }}><I.Close size={14} /></button>
            </div>
          )}
          <form className="add-comment" onSubmit={submit}>
            {me && <Avatar user={me} size={32} />}
            <input ref={ref} placeholder={me ? `Add a comment for ${post.user.username}…` : "Log in to comment"} value={text} onChange={(e) => setText(e.target.value)} />
            <button disabled={!text.trim() || busy}>Post</button>
          </form>
        </div>
      )}
    </>
  );
}

export default function PostDetail({ post: initial, postId, onClose }) {
  const [loaded, setLoaded] = useState(initial || null);
  const [post] = usePost(loaded);
  const { like } = usePostActions();
  const inputRef = useRef();
  const [err, setErr] = useState("");
  useEffect(() => {
    const id = initial?.id || postId;
    if (!id) return;
    api(`/posts/${id}`).then(setLoaded).catch((e) => setErr(e.message));
    const prev = location.pathname;
    if (initial) history.replaceState(history.state, "", `/${initial.type === "reel" ? "reel" : "p"}/${id}`);
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    document.body.style.overflow = "hidden";
    return () => {
      if (initial) history.replaceState(history.state, "", prev);
      window.removeEventListener("keydown", k);
      document.body.style.overflow = "";
    };
  }, [initial?.id, postId]);

  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <button className="x-close" onClick={onClose} aria-label="Close"><I.Close size={26} /></button>
      {err ? (
        <div className="modal" style={{ padding: 30, textAlign: "center" }}>{err}</div>
      ) : !post ? (
        <Spinner />
      ) : (
        <div className="detail">
          <div className="d-media">
            <MediaCarousel post={post} contain onDoubleTap={() => like(post, true)} />
          </div>
          <div className="d-side">
            <div style={{ padding: "0 16px", borderBottom: "1px solid var(--sep)" }}><PostHeader post={post} /></div>
            <CommentsPanel
              post={post}
              inputRef={inputRef}
              beforeFoot={
                <div style={{ padding: "0 16px 10px", borderTop: "1px solid var(--sep)" }}>
                  <ActionBar post={post} onComment={() => inputRef.current?.focus()} />
                  <LikesLine post={post} />
                  <div className="time">{timeAgo(post.created, true)}</div>
                </div>
              }
            />
          </div>
        </div>
      )}
    </div>
  );
}

export { compact };
