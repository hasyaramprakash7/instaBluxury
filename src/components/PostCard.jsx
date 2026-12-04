import React, { useState } from "react";
import { useApp, usePost, usePostActions, patchPost } from "../lib/store";
import { api } from "../lib/api";
import { timeAgo, compact, RichText } from "../lib/format";
import { Avatar, Name, FollowButton } from "./ui";
import { MediaCarousel } from "./Media";
import * as I from "./Icons";
import { ProductStrip, soundLabel } from "./Sound";

export function Caption({ post, clamp = true }) {
  const { go } = useApp();
  const [open, setOpen] = useState(!clamp);
  const text = post.caption || "";
  if (!text) return null;
  const long = text.length > 125 || text.split("\n").length > 2;
  const shown = open || !long ? text : text.slice(0, 110).split("\n").slice(0, 2).join("\n");
  return (
    <div className="caption">
      <Name user={post.user} onClick={() => go(`/${post.user.username}`)} />
      <RichText text={shown} go={go} />
      {!open && long && <span className="more" onClick={() => setOpen(true)}>… more</span>}
    </div>
  );
}

export function LikesLine({ post }) {
  const { open, me } = useApp();
  if (post.hide_likes && !post.is_mine) return post.like_count > 0 ? <div className="likes" style={{ cursor: "default", fontWeight: 400 }}>Liked by others</div> : null;
  if (!post.like_count) return <div className="likes" style={{ fontWeight: 400 }}>Be the first to <b>like this</b></div>;
  return (
    <div className="likes" onClick={() => me && open("users", { title: "Likes", url: `/posts/${post.id}/likes` })}>
      {compact(post.like_count)} {post.like_count === 1 ? "like" : "likes"}
    </div>
  );
}

export function PostHeader({ post, onMenu, compactMode }) {
  const { go, open } = useApp();
  const openStoryOrProfile = () => go(`/${post.user.username}`);
  return (
    <div className="post-hd">
      <Avatar user={post.user} size={32} onClick={openStoryOrProfile} />
      <div className="who grow">
        <div className="row" style={{ gap: 4, flexWrap: "wrap" }}>
          <Name user={post.user} onClick={openStoryOrProfile} />
          {post.collab && (
            <>
              <span>and</span>
              <Name user={post.collab} onClick={() => go(`/${post.collab?.username}`)} />
              {post.collab.status === "pending" && <span className="muted small">(invite pending)</span>}
            </>
          )}
          {!compactMode && !post.sponsored && <span className="muted">• {timeAgo(post.created)}</span>}
          {!compactMode && !post.following && !post.is_mine && !post.sponsored && post.user && (
            <>
              <span className="muted">•</span>
              <FollowButton user={post.user} outline="link" />
            </>
          )}
        </div>
        <div className="sub">
          {post.sponsored ? (
            <span className="sponsored-tag">Sponsored</span>
          ) : post.suggested ? (
            "Suggested for you"
          ) : post.sound || post.music ? (
            <a className="row" style={{ gap: 4, cursor: post.sound ? "pointer" : "default" }} onClick={() => post.sound && go(`/audio/${post.sound.id}`)}><I.Music size={11} /> <span className="ellipsis" style={{ maxWidth: 220 }}>{soundLabel(post)}</span></a>
          ) : post.location ? (
            <a onClick={() => go(`/explore/locations/${encodeURIComponent(post.location)}`)}>{post.location}</a>
          ) : null}
        </div>
      </div>
      <button className="icon-btn" onClick={onMenu || (() => open("postMenu", { post }))} aria-label="More options">
        <I.More />
      </button>
    </div>
  );
}

export function ActionBar({ post, onComment }) {
  const { open, requireAuth } = useApp();
  const { like, save } = usePostActions();
  return (
    <div className="actions">
      <button className="icon-btn" onClick={() => like(post)} aria-label={post.liked ? "Unlike" : "Like"}>
        {post.liked ? <span className="liked-heart"><I.Heart on /></span> : <I.Heart />}
      </button>
      {!post.comments_off && (
        <button className="icon-btn" onClick={onComment} aria-label="Comment">
          <I.Comment />
        </button>
      )}
      <button className="icon-btn" onClick={() => open("share", { post })} aria-label="Share">
        <I.Send />
      </button>
      <div className="grow" />
      <button
        className="icon-btn"
        onClick={() => save(post)}
        onContextMenu={(e) => { e.preventDefault(); requireAuth(() => open("collections", { post })); }}
        aria-label={post.saved ? "Remove from saved" : "Save"}
      >
        <I.Bookmark on={post.saved} />
      </button>
    </div>
  );
}

export function QuickComment({ post }) {
  const { requireAuth, toast } = useApp();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  if (post.comments_off) return null;
  const submit = (e) => {
    e.preventDefault();
    requireAuth(async () => {
      setBusy(true);
      try {
        const c = await api(`/posts/${post.id}/comments`, { method: "POST", body: { text } });
        patchPost(post.id, (p) => ({ comment_count: p.comment_count + 1, comments_preview: [...(p.comments_preview || []), { id: c.id, text: c.text, username: c.user.username }].slice(-2) }));
        setText("");
      } catch (err) {
        toast(err.message);
      }
      setBusy(false);
    });
  };
  return (
    <form className="add-comment" onSubmit={submit}>
      <input placeholder="Add a comment…" value={text} onChange={(e) => setText(e.target.value)} aria-label="Add a comment" />
      {text.trim() && <button disabled={busy}>Post</button>}
    </form>
  );
}

export default function PostCard({ post: initial }) {
  const [post] = usePost(initial);
  const { open, go, openViewer } = useApp();
  const { like } = usePostActions();
  if (!post || post.removed) return null;
  const openFull = () => openViewer({ items: [post], index: 0, more: true, title: post.type === "reel" ? "Reels" : "Videos" });
  const openDetail = () => open("post", { post });
  const view = (ms) => api(`/posts/${post.id}/view`, { method: "POST", body: { watch_ms: ms } }).catch(() => {});
  const clickCta = async () => {
    const r = await api(`/ads/${post.sponsored?.ad_id}/click`, { method: "POST" }).catch(() => ({}));
    const url = r.url || post.sponsored?.cta_url;
    if (url) window.open(url, "_blank", "noopener");
    else if (post.sponsored?.objective === "messages") go(`/direct/new?to=${post.user.id}`);
    else go(`/${post.user.username}`);
  };
  return (
    <article className="post">
      <PostHeader post={post} />
      <MediaCarousel post={post} onDoubleTap={() => like(post, true)} onOpen={openFull} onWatch={view} />
      <ProductStrip post={post} />
      {post.sponsored && (
        <div className="cta-bar" onClick={clickCta}>
          {post.sponsored.cta_label || "Learn more"} <I.ChevronR size={18} />
        </div>
      )}
      <div className="p-body">
        <ActionBar post={post} onComment={openDetail} />
        <LikesLine post={post} />
        <Caption post={post} />
        {post.comment_count > 0 && (
          <button className="view-comments" onClick={openDetail}>
            View {post.comment_count > 1 ? `all ${compact(post.comment_count)} comments` : "1 comment"}
          </button>
        )}
        {(post.comments_preview || []).map((c) => (
          <div key={c.id} className="caption" style={{ margin: "2px 0" }}>
            <span className="un" onClick={() => go(`/${c.username}`)}>{c.username}</span>
            <RichText text={c.text.length > 90 ? c.text.slice(0, 90) + "…" : c.text} go={go} />
          </div>
        ))}
        <QuickComment post={post} />
      </div>
    </article>
  );
}
