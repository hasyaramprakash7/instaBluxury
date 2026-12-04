import React, { useEffect, useState } from "react";
import { useApp, useLive } from "../lib/store";
import { api } from "../lib/api";
import { compact } from "../lib/format";
import { Avatar, FollowButton, Spinner, PostTile, Name, Modal, Empty } from "../components/ui";
import * as I from "../components/Icons";
import { startCall } from "../lib/calls";

function Highlights({ user, isMe }) {
  const { open } = useApp();
  const [list, setList] = useState([]);
  const load = () => api(`/users/${user.id}/highlights`).then((r) => setList(r.highlights)).catch(() => {});
  useEffect(() => {
    load();
  }, [user.id]);
  if (!list.length && !isMe) return null;
  return (
    <div className="highlights">
      {list.map((h, i) => (
        <button key={h.id} className="hl" onClick={() => open("stories", { groups: list.map((x) => ({ user, items: x.items, is_me: isMe, title: x.title, highlightId: x.id })), start: i })}>
          <div className="hl-c">{h.cover_url ? <img src={h.cover_url} alt="" /> : <div />}</div>
          <span className="ellipsis">{h.title}</span>
        </button>
      ))}
      {isMe && (
        <button className="hl" onClick={() => open("newHighlight", { onDone: load })}>
          <div className="hl-c"><div style={{ display: "grid", placeItems: "center" }}><I.PlusThin size={36} sw={1} /></div></div>
          <span>New</span>
        </button>
      )}
    </div>
  );
}

export function NewHighlightModal({ onClose, onDone }) {
  const { me, toast } = useApp();
  const [stories, setStories] = useState(null);
  const [sel, setSel] = useState([]);
  const [title, setTitle] = useState("");
  useEffect(() => {
    api(`/users/${me.id}/posts?tab=stories`).then((r) => setStories(r.items));
  }, []);
  const save = async () => {
    await api("/highlights", { method: "POST", body: { title: title || "Highlights", story_ids: sel } }).catch((e) => toast(e.message));
    onDone && onDone();
    onClose();
  };
  return (
    <Modal title="New highlight" onClose={onClose} right={<button className="btn ghost" disabled={!sel.length} onClick={save}>Done</button>}>
      <div style={{ padding: 12 }}><input className="input" placeholder="Highlight name" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={30} /></div>
      <div className="modal-body" style={{ minHeight: 300 }}>
        {!stories ? <Spinner /> : !stories.length ? <div className="muted" style={{ textAlign: "center", padding: 30 }}>Share stories first — they'll appear here from your archive.</div> : (
          <div className="grid3">
            {stories.map((s) => (
              <div key={s.id} className="tile reel" onClick={() => setSel(sel.includes(s.id) ? sel.filter((x) => x !== s.id) : [...sel, s.id])}>
                {s.media[0].type === "video" && !s.media[0].thumb_url ? <video src={s.media[0].url} muted /> : <img src={s.media[0].thumb_url || s.media[0].url} alt="" />}
                <div style={{ position: "absolute", right: 6, bottom: 6, width: 22, height: 22, borderRadius: "50%", border: "2px solid #fff", background: sel.includes(s.id) ? "var(--primary)" : "rgba(0,0,0,.3)", color: "#fff", display: "grid", placeItems: "center" }}>
                  {sel.includes(s.id) && <I.Check size={12} sw={3} />}
                </div>
                <div style={{ position: "absolute", left: 6, top: 6, color: "#fff", fontSize: 11, fontWeight: 700, textShadow: "0 0 3px #000" }}>{new Date(s.created).toLocaleDateString([], { day: "numeric", month: "short" })}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

export default function Profile({ username, tab = "posts" }) {
  const { me, go, open, openViewer, requireAuth } = useApp();
  const [u, setU] = useState(null);
  const [err, setErr] = useState("");
  const [items, setItems] = useState(null);
  const [colls, setColls] = useState(null);
  const [coll, setColl] = useState(null);
  const [stories, setStories] = useState(null);

  const load = () =>
    api(`/users/${encodeURIComponent(username)}`)
      .then((x) => {
        setU(x);
        setErr("");
      })
      .catch((e) => setErr(e.message));

  useEffect(() => {
    setU(null);
    load();
  }, [username, me?.id]);

  useEffect(() => {
    if (!u) return;
    if (u.id) api("/stories").then((r) => setStories(r.groups.find((g) => g.user.id === u.id) || null)).catch(() => {});
    setItems(null);
    if (tab === "saved" && u.is_me && !coll) {
      api("/collections").then((r) => setColls(r.collections));
    }
    const q = tab === "saved" && coll ? `tab=saved&collection=${coll.id}` : `tab=${tab}`;
    api(`/users/${u.id}/posts?${q}`).then((r) => setItems(r.items)).catch(() => setItems([]));
  }, [u?.id, tab, coll]);

  useLive("sync", (d) => (d.reason === "post_created" || d.reason === "post_deleted" || d.reason === "post_updated") && u && api(`/users/${u.id}/posts?tab=${tab}`).then((r) => setItems(r.items)));

  if (err) {
    return (
      <div className="page" style={{ textAlign: "center", paddingTop: 60 }}>
        <h2>Sorry, this page isn't available.</h2>
        <p className="muted">The link you followed may be broken, or the page may have been removed. <a className="link" onClick={() => go("/")}>Go back to BLuxury.</a></p>
      </div>
    );
  }
  if (!u) return <Spinner />;

  const openGrid = (p) => {

    const list = (items || []).filter((x) => x.type !== "story");

    openViewer({ items: list, index: Math.max(0, list.findIndex((x) => x.id === p.id)), title: u.username });

  };

  const T = (id, label, icon) => (
    <button className={tab === id ? "on" : ""} onClick={() => { setColl(null); go(`/${u.username}${id === "posts" ? "" : "/" + id}`, { replace: true }); }}>
      {icon}<span>{label}</span>
    </button>
  );
  const message = () =>
    requireAuth(async () => {
      const r = await api("/conversations", { method: "POST", body: { user_ids: [u.id] } });
      go(`/direct/t/${encodeURIComponent(r.conversation.id)}`);
    });
  const openStory = () => stories && open("stories", { groups: [stories], start: 0 });

  return (
    <div className="page prof-page">
      <header className="prof-hd">
        <div className="prof-av">
          {stories ? (
            <Avatar user={u} size={150} ring seen={stories.all_seen} onClick={openStory} />
          ) : (
            <div onClick={() => u.is_me && open("editProfile")} style={{ cursor: u.is_me ? "pointer" : "default" }}><Avatar user={u} size={150} /></div>
          )}
        </div>
        <section className="prof-info">
          <div className="prof-top">
            <h1>{u.username}{u.verified && <I.Verified size={18} />}</h1>
            {u.is_me ? (
              <>
                <button className="btn sm" onClick={() => go("/accounts/edit")}>Edit profile</button>
                <button className="btn sm" onClick={() => go("/ads")}>Ad tools</button>
                <button className="btn sm" onClick={() => go("/insights")}>View insights</button>
                <button className="icon-btn" onClick={() => go("/settings")} aria-label="Settings"><I.Settings /></button>
              </>
            ) : u.blocked ? (
              <button className="btn primary sm" onClick={async () => { await api(`/users/${u.id}/block`, { method: "POST" }); load(); }}>Unblock</button>
            ) : (
              <>
                <FollowButton user={u} small onChange={() => load()} />
                <button className="btn sm" onClick={message}>Message</button>
                <button className="icon-btn" onClick={() => requireAuth(() => startCall(u, "audio"))} aria-label="Audio call"><I.Phone /></button>
                <button className="icon-btn" onClick={() => requireAuth(() => startCall(u, "video"))} aria-label="Video call"><I.VideoCall /></button>
                <button className="icon-btn" onClick={() => requireAuth(() => open("profileMenu", { user: u }))} aria-label="Options"><I.More /></button>
              </>
            )}
          </div>
          <div className="prof-stats">
            <button style={{ cursor: "default" }}><b>{compact(u.posts_count)}</b> posts</button>
            <button onClick={() => !u.locked && open("users", { title: "Followers", url: `/users/${u.id}/followers` })}><b>{compact(u.followers_count)}</b> followers</button>
            <button onClick={() => !u.locked && open("users", { title: "Following", url: `/users/${u.id}/following` })}><b>{compact(u.following_count)}</b> following</button>
          </div>
          <div className="prof-bio">
            <div className="bold">{u.full_name}</div>
            {u.category && <div className="cat">{u.category}</div>}
            {u.bio && <div>{u.bio}</div>}
            {u.website && (
              <a className="web" href={u.website} target="_blank" rel="noopener noreferrer nofollow"><I.LinkIc size={14} /> {u.website.replace(/^https?:\/\//, "")}</a>
            )}
          </div>
          {u.mutual?.length > 0 && (
            <div className="mutual">Followed by <b>{u.mutual.join(", ")}</b></div>
          )}
          {u.follows_you && !u.is_me && <div className="mutual">Follows you</div>}
        </section>
      </header>

      {!u.locked && <Highlights user={u} isMe={u.is_me} />}

      {u.locked ? (
        <div className="locked">
          <div className="em-ic" style={{ margin: "0 auto 12px", width: 62, height: 62, border: "2px solid var(--text)", borderRadius: "50%", display: "grid", placeItems: "center" }}><I.Lock size={28} /></div>
          <div className="bold">This account is private</div>
          <p className="muted">Follow to see their photos and videos.</p>
        </div>
      ) : (
        <>
          <div className="tabs">
            {T("posts", "Posts", <I.Grid />)}
            {T("reels", "Reels", <I.Reels size={12} />)}
            {u.is_me && T("saved", "Saved", <I.Bookmark size={12} />)}
            {T("tagged", "Tagged", <I.Tag />)}
            {u.is_me && T("archive", "Archive", <I.Archive size={12} />)}
          </div>
          {tab === "saved" && u.is_me && !coll && colls && colls.length > 0 && (
            <div className="row" style={{ gap: 10, overflowX: "auto", padding: "4px 0 14px" }}>
              <span className="chip on">All posts</span>
              {colls.map((c) => <span key={c.id} className="chip" onClick={() => setColl(c)}>{c.name} · {c.count}</span>)}
            </div>
          )}
          {coll && (
            <div className="row" style={{ padding: "4px 0 14px" }}>
              <button className="icon-btn" onClick={() => setColl(null)}><I.Back /></button>
              <b>{coll.name}</b>
              <div className="grow" />
              <button className="btn sm" onClick={async () => { if (confirm("Delete collection? Saved posts stay in All posts.")) { await api(`/collections/${coll.id}`, { method: "DELETE" }); setColl(null); } }}>Delete</button>
            </div>
          )}
          {!items ? (
            <Spinner />
          ) : !items.length ? (
            tab === "posts" && u.is_me ? (
              <Empty icon={<I.Camera size={30} />} title="Share photos" text="When you share photos, they will appear on your profile." action={<button className="btn ghost" onClick={() => open("create", { kind: "post" })}>Share your first photo</button>} />
            ) : tab === "saved" ? (
              <Empty icon={<I.Bookmark size={28} />} title="Save" text="Save photos and videos that you want to see again. Only you can see what you've saved." />
            ) : tab === "tagged" ? (
              <Empty icon={<I.Tag size={28} />} title="Photos of you" text="When people tag you in photos, they'll appear here." />
            ) : tab === "reels" ? (
              <Empty icon={<I.Reels size={28} />} title="No reels yet" />
            ) : (
              <Empty icon={<I.Camera size={30} />} title={tab === "archive" ? "Archive is empty" : "No posts yet"} text={tab === "archive" ? "Archived posts and expired stories show up here. Only you can see them." : null} />
            )
          ) : (
            <div className="grid3">
              {items.map((p) => (
                <PostTile key={p.id} post={p} reel={tab === "reels"} onClick={() => (p.type === "story" ? open("stories", { groups: [{ user: p.user, items: [p], is_me: true }], start: 0 }) : openGrid(p))} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export { Name };
