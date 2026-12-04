import React, { useCallback, useEffect, useState } from "react";
import { useApp, useLive } from "../lib/store";
import { api } from "../lib/api";
import PostCard from "../components/PostCard";
import { StoryTray } from "../components/Stories";
import { Avatar, UserRow, FollowButton, Spinner, useInfinite, Name } from "../components/ui";
import * as I from "../components/Icons";
import { useUploads, onPublished, dismissUpload } from "../lib/uploads";

// Top-of-feed progress card for background uploads (feed keeps scrolling underneath)
function UploadCards() {
  const jobs = useUploads();
  if (!jobs.length) return null;
  return (
    <div className="uploads">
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

export default function Home() {
  const { me, go, open, logout, install, isStandalone } = useApp();
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [stories, setStories] = useState([]);
  const [sugs, setSugs] = useState([]);
  const [fresh, setFresh] = useState(false);

  const loadStories = useCallback(() => api("/stories").then((r) => setStories(r.groups)).catch(() => {}), []);
  const load = useCallback(
    async (p) => {
      if (loading) return;
      setLoading(true);
      try {
        const r = await api(`/feed?page=${p}`);
        setItems((prev) => {
          const seen = new Set(p === 0 ? [] : prev.map((x) => x.id + (x.sponsored ? "ad" : "")));
          const add = r.items.filter((x) => !seen.has(x.id + (x.sponsored ? "ad" : "")));
          return p === 0 ? add : [...prev, ...add];
        });
        setHasMore(r.has_more);
        setPage(p + 1);
      } catch {}
      setLoading(false);
    },
    [loading]
  );

  useEffect(() => {
    load(0);
    loadStories();
    api("/suggestions").then((r) => setSugs(r.users.slice(0, 5))).catch(() => {});
  }, [me?.id]);

  // A finished upload appears first in the feed right away
  useEffect(() => onPublished((post) => {
    if (post.type === "story") return loadStories();
    setItems((prev) => [post, ...prev.filter((x) => x.id !== post.id)]);
  }), []);

  useLive("sync", (d) => {
    if (d.reason === "post_created") {
      loadStories();
      if (d.type !== "story") setFresh(true);
    }
  });

  const sentinel = useInfinite(() => hasMore && !loading && load(page), [hasMore, loading, page]);

  return (
    <div className="home">
      <div className="feed">
        <StoryTray groups={stories} onReload={loadStories} />
        <UploadCards />
        {fresh && (
          <div style={{ position: "sticky", top: 70, zIndex: 5, display: "flex", justifyContent: "center" }}>
            <button className="btn primary sm" style={{ borderRadius: 20, boxShadow: "var(--shadow)" }} onClick={() => { setFresh(false); window.scrollTo({ top: 0, behavior: "smooth" }); load(0); }}>
              ↑ New posts
            </button>
          </div>
        )}
        {!me && (
          <div className="card" style={{ padding: 16, margin: "8px 0 16px", display: "flex", alignItems: "center", gap: 12 }}>
            <I.LogoMark size={40} />
            <div className="grow">
              <div className="bold">Join BLuxury</div>
              <div className="muted small">Follow creators, share reels and chat with friends.</div>
            </div>
            <button className="btn primary sm" onClick={() => open("auth")}>Sign up</button>
          </div>
        )}
        {items.map((p, i) => (
          <PostCard key={p.id + (p.sponsored ? "-ad" + i : "")} post={p} />
        ))}
        {loading && <Spinner />}
        {!hasMore && items.length > 0 && (
          <div className="caught-up">
            <div className="chk"><div><I.Check size={44} /></div></div>
            <div style={{ fontSize: 20, marginBottom: 6 }}>You're all caught up</div>
            <div className="muted">You've seen all new posts. Explore more on the Explore page.</div>
            <button className="btn ghost" style={{ marginTop: 6 }} onClick={() => go("/explore")}>Explore more</button>
          </div>
        )}
        {!loading && !items.length && (
          <div className="empty">
            <h3>Welcome to BLuxury</h3>
            <p>Follow people to see their photos and videos here.</p>
            <button className="btn primary" onClick={() => go("/explore/people")}>Find people</button>
          </div>
        )}
        <div ref={sentinel} style={{ height: 1 }} />
      </div>

      <aside className="rail">
        {me ? (
          <div className="rail-me">
            <Avatar user={me} size={44} onClick={() => go(`/${me.username}`)} />
            <div className="grow" style={{ cursor: "pointer" }} onClick={() => go(`/${me.username}`)}>
              <div className="bold"><Name user={me} /></div>
              <div className="muted ellipsis">{me.full_name}</div>
            </div>
            <button className="btn ghost sm" onClick={logout}>Switch</button>
          </div>
        ) : (
          <div className="card" style={{ padding: 16, marginBottom: 20 }}>
            <div className="bold" style={{ marginBottom: 8 }}>Log in to see posts from your friends.</div>
            <button className="btn primary block" onClick={() => open("auth")}>Log in</button>
          </div>
        )}
        {sugs.length > 0 && (
          <>
            <div className="rail-hd">
              <span>Suggested for you</span>
              <a className="bold" style={{ color: "var(--text)", cursor: "pointer", fontSize: 12 }} onClick={() => go("/explore/people")}>See all</a>
            </div>
            {sugs.map((u) => (
              <UserRow key={u.id} user={u} sub={u.reason} right={<FollowButton user={u} outline="link" />} />
            ))}
          </>
        )}
        {!isStandalone && (
          <div className="install-card">
            <div className="bold" style={{ fontSize: 15 }}>Get the BLuxury app</div>
            <div style={{ fontSize: 13, opacity: 0.9, margin: "4px 0 10px" }}>Install the web app for full-screen reels, faster loads and offline support.</div>
            <button className="btn sm" style={{ background: "#fff", color: "#000" }} onClick={install}><I.Download size={16} /> Install</button>
          </div>
        )}
        <div className="footer-links">
          {["About", "Help", "Press", "API", "Jobs", "Privacy", "Terms", "Locations", "Language", "BLuxury Verified"].map((x) => <span key={x}>{x}</span>)}
          <div style={{ marginTop: 14 }}>© {new Date().getFullYear()} BLUXURY FROM B LUXURY PRIVATE LIMITED</div>
        </div>
      </aside>
    </div>
  );
}
