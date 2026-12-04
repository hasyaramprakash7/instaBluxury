import React, { useEffect, useState } from "react";
import { useApp, useLive } from "../lib/store";
import { api } from "../lib/api";
import { timeAgo } from "../lib/format";
import { Avatar, Spinner, FollowButton, UserRow } from "../components/ui";
import * as I from "../components/Icons";

const TEXT = {
  like: "liked your post.",
  story_like: "liked your story.",
  comment: "commented:",
  reply: "replied to your comment:",
  comment_like: "liked your comment:",
  follow: "started following you.",
  follow_request: "requested to follow you.",
  follow_accept: "accepted your follow request.",
  mention: "mentioned you in a post:",
  mention_comment: "mentioned you in a comment:",
  tag: "tagged you in a post.",
  collab_invite: "invited you to collaborate on a post.",
  collab_accept: "accepted your collaboration invite.",
  ad_approved: "approved your promotion.",
  ad_rejected: "couldn't approve your promotion:",
  ad_submitted: "submitted a promotion for review.",
  verified: "verified your account.",
  admin: "",
};

function bucket(ts) {
  const d = Date.now() - ts;
  if (d < 864e5) return "Today";
  if (d < 7 * 864e5) return "This week";
  if (d < 30 * 864e5) return "This month";
  return "Earlier";
}

function FollowRequests({ onClose }) {
  const [users, setUsers] = useState(null);
  const load = () => api("/follow-requests").then((r) => setUsers(r.users));
  useEffect(() => {
    load();
  }, []);
  const act = async (u, a) => {
    await api(`/follow-requests/${u.id}/${a}`, { method: "POST" });
    load();
  };
  return (
    <div>
      <div className="row" style={{ padding: "12px 24px" }}>
        <button className="icon-btn" onClick={onClose}><I.Back /></button>
        <b style={{ fontSize: 16 }}>Follow requests</b>
      </div>
      <div style={{ padding: "0 24px" }}>
        {!users ? <Spinner /> : !users.length ? <div className="muted" style={{ textAlign: "center", padding: 30 }}>No pending requests.</div> : users.map((u) => (
          <UserRow key={u.id} user={u} right={<div className="row" style={{ gap: 6 }}><button className="btn primary sm" onClick={() => act(u, "accept")}>Confirm</button><button className="btn sm" onClick={() => act(u, "decline")}>Delete</button></div>} />
        ))}
      </div>
    </div>
  );
}

export default function Notifications({ inDrawer }) {
  const { go, open, refreshMe } = useApp();
  const [d, setD] = useState(null);
  const [reqs, setReqs] = useState(false);
  const load = () =>
    api("/notifications").then((r) => {
      setD(r);
      api("/notifications/read", { method: "POST" }).then(() => refreshMe());
    });
  useEffect(() => {
    load();
  }, []);
  useLive("notify", () => load());

  if (reqs) return <FollowRequests onClose={() => { setReqs(false); load(); }} />;
  if (!d) return <Spinner />;
  const groups = {};
  for (const n of d.items) (groups[bucket(n.created)] ||= []).push(n);

  const click = async (n) => {
    if (n.type === "collab_invite") {
      const a = confirm("Accept collaboration? The post will appear on your profile too.\n\nOK = Accept, Cancel = Decline");
      await api(`/posts/${n.post_id}/collab/${a ? "accept" : "decline"}`, { method: "POST" }).catch(() => {});
      return load();
    }
    if (n.type === "ad_submitted") return go("/admin");
    if (n.type.startsWith("ad_")) return go("/ads");
    if (n.post_id) return open("post", { postId: n.post_id });
    if (n.actor) go(`/${n.actor.username}`);
  };

  return (
    <div className={inDrawer ? "" : "page"} style={inDrawer ? null : { maxWidth: 600 }}>
      {!inDrawer && <h2 style={{ padding: "0 24px", fontSize: 22 }}>Notifications</h2>}
      {d.pending_requests > 0 && (
        <div className="notif-row" onClick={() => setReqs(true)}>
          <div className="av" style={{ width: 44, height: 44, background: "var(--input)" }}><I.Users size={22} /></div>
          <div className="txt"><b>Follow requests</b><div className="muted">{d.pending_requests} pending</div></div>
          <span className="ud" style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--primary)" }} />
          <I.ChevronR size={18} />
        </div>
      )}
      {!d.items.length && (
        <div className="empty">
          <div className="em-ic"><I.Heart size={30} /></div>
          <div className="bold" style={{ color: "var(--text)" }}>Activity on your posts</div>
          <p>When someone likes or comments on one of your posts, you'll see it here.</p>
        </div>
      )}
      {Object.entries(groups).map(([label, list]) => (
        <div key={label}>
          <div className="notif-sec">{label}</div>
          {list.map((n) => (
            <div key={n.id} className={"notif-row" + (n.read ? "" : " unread")} onClick={() => click(n)}>
              {n.actor ? <Avatar user={n.actor} size={44} /> : <div className="av" style={{ width: 44, height: 44 }}><I.LogoMark size={44} /></div>}
              <div className="txt">
                {n.actor && <b>{n.actor.username} </b>}
                {TEXT[n.type] ?? ""} {n.text && <span>{n.type === "admin" ? <b>📣 {n.text}</b> : n.text}</span>}
                <span className="muted"> {timeAgo(n.created)}</span>
              </div>
              {n.type === "follow" || n.type === "follow_accept" ? (
                <div onClick={(e) => e.stopPropagation()}><FollowButton user={{ ...n.actor, following: n.following, requested: n.requested }} small /></div>
              ) : n.type === "collab_invite" ? (
                <button className="btn primary sm">Review</button>
              ) : n.thumb_url ? (
                n.thumb_type === "video" && !/\.(jpg|webp|png)$/.test(n.thumb_url) ? <video className="thumb" src={n.thumb_url} muted /> : <img className="thumb" src={n.thumb_url} alt="" />
              ) : null}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
