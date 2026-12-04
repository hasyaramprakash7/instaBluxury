import React, { useEffect, useState } from "react";
import { useApp } from "../lib/store";
import { api } from "../lib/api";
import { compact } from "../lib/format";
import { Avatar, PostTile, Spinner, useInfinite, UserRow, FollowButton, Name } from "../components/ui";
import * as I from "../components/Icons";

// Search results list — used by the desktop drawer and the mobile explore header
export function SearchResults({ q, onPick }) {
  const { go } = useApp();
  const [r, setR] = useState(null);
  const [recent, setRecent] = useState(() => JSON.parse(localStorage.getItem("bl_recent") || "[]"));
  useEffect(() => {
    if (!q.trim()) return setR(null);
    const t = setTimeout(() => api(`/search?q=${encodeURIComponent(q)}`).then(setR).catch(() => {}), 220);
    return () => clearTimeout(t);
  }, [q]);
  const pick = (item, path) => {
    const next = [item, ...recent.filter((x) => x.key !== item.key)].slice(0, 12);
    localStorage.setItem("bl_recent", JSON.stringify(next));
    setRecent(next);
    onPick && onPick();
    go(path);
  };
  if (!q.trim()) {
    return (
      <div>
        <div className="row" style={{ justifyContent: "space-between", padding: "12px 24px" }}>
          <span className="bold" style={{ fontSize: 16 }}>Recent</span>
          {recent.length > 0 && <button className="btn ghost sm" onClick={() => { localStorage.removeItem("bl_recent"); setRecent([]); }}>Clear all</button>}
        </div>
        {!recent.length && <div className="muted" style={{ textAlign: "center", padding: 40 }}>No recent searches.</div>}
        {recent.map((x) => (
          <div key={x.key} className="result-row" onClick={() => pick(x, x.path)}>
            {x.user ? <Avatar user={x.user} size={44} /> : <div className="tag-circle">{x.icon}</div>}
            <div className="grow"><div className="bold">{x.title}</div><div className="muted small">{x.sub}</div></div>
          </div>
        ))}
      </div>
    );
  }
  if (!r) return <Spinner />;
  return (
    <div style={{ paddingTop: 8 }}>
      {r.users.map((u) => (
        <div key={u.id} className="result-row" onClick={() => pick({ key: "u" + u.id, title: u.username, sub: u.full_name, user: u, path: `/${u.username}` }, `/${u.username}`)}>
          <Avatar user={u} size={44} />
          <div className="grow">
            <div className="bold"><Name user={u} /></div>
            <div className="muted small">{u.full_name}{u.followers ? ` • ${compact(u.followers)} followers` : ""}</div>
          </div>
        </div>
      ))}
      {r.tags.map((t) => (
        <div key={t.tag} className="result-row" onClick={() => pick({ key: "t" + t.tag, title: "#" + t.tag, sub: `${t.c} posts`, icon: "#", path: `/explore/tags/${t.tag}` }, `/explore/tags/${t.tag}`)}>
          <div className="tag-circle">#</div>
          <div className="grow"><div className="bold">#{t.tag}</div><div className="muted small">{compact(t.c)} posts</div></div>
        </div>
      ))}
      {r.places.map((p) => (
        <div key={p.name} className="result-row" onClick={() => pick({ key: "p" + p.name, title: p.name, sub: `${p.c} posts`, icon: "📍", path: `/explore/locations/${encodeURIComponent(p.name)}` }, `/explore/locations/${encodeURIComponent(p.name)}`)}>
          <div className="tag-circle"><I.Location size={20} /></div>
          <div className="grow"><div className="bold">{p.name}</div><div className="muted small">{p.c} posts</div></div>
        </div>
      ))}
      {(r.sounds || []).map((s) => (
        <div key={s.id} className="result-row" onClick={() => pick({ key: "s" + s.id, title: s.title, sub: `Audio · ${s.username}`, icon: "♪", path: `/audio/${s.id}` }, `/audio/${s.id}`)}>
          <div className="tag-circle" style={s.cover_url ? { backgroundImage: `url(${s.cover_url})`, backgroundSize: "cover", color: "#fff" } : null}><I.Music size={20} /></div>
          <div className="grow"><div className="bold">{s.title}</div><div className="muted small">Audio · {s.username} · {compact(s.use_count)} reels</div></div>
        </div>
      ))}
      {!r.users.length && !r.tags.length && !r.places.length && !(r.sounds || []).length && <div className="muted" style={{ textAlign: "center", padding: 40 }}>No results found.</div>}
    </div>
  );
}

export function TileGrid({ items, explore, title }) {
  const { openViewer } = useApp();
  return (
    <div className={explore ? "explore-grid" : "grid3"}>
      {items.map((p, i) => (
        <PostTile key={p.id} post={p} onClick={() => openViewer({ items, index: i, title: title || "Explore", more: !!explore })} />
      ))}
    </div>
  );
}

export default function Explore() {
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState("");
  const [focus, setFocus] = useState(false);
  const load = async (p) => {
    if (loading) return;
    setLoading(true);
    const r = await api(`/explore?page=${p}`).catch(() => null);
    if (r) {
      setItems((prev) => (p === 0 ? r.items : [...prev, ...r.items.filter((x) => !prev.some((y) => y.id === x.id))]));
      setHasMore(r.has_more);
      setPage(p + 1);
    }
    setLoading(false);
  };
  useEffect(() => {
    load(0);
  }, []);
  const sentinel = useInfinite(() => hasMore && !loading && load(page), [hasMore, loading, page]);
  return (
    <div className="page">
      <div className="mobile-search" style={{ padding: "8px 12px" }}>
        <div className="search-input">
          <I.Search size={16} />
          <input placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => setFocus(true)} />
          {(focus || q) && <button className="btn ghost sm" style={{ color: "var(--text)" }} onClick={() => { setQ(""); setFocus(false); }}>Cancel</button>}
        </div>
      </div>
      {focus || q ? (
        <SearchResults q={q} />
      ) : (
        <>
          <TileGrid items={items} explore />
          {loading && <Spinner />}
          <div ref={sentinel} style={{ height: 1 }} />
        </>
      )}
    </div>
  );
}

export function TagPage({ tag }) {
  const [d, setD] = useState(null);
  useEffect(() => {
    setD(null);
    api(`/tags/${encodeURIComponent(tag)}`).then(setD).catch(() => setD({ items: [], count: 0, tag }));
  }, [tag]);
  return (
    <div className="page">
      <div className="row" style={{ gap: 30, padding: "10px 16px 40px" }}>
        <div className="tag-circle" style={{ width: 150, height: 150, fontSize: 60, flex: "none" }}>#</div>
        <div>
          <h1 style={{ fontSize: 28, fontWeight: 400, margin: "0 0 8px" }}>#{tag}</h1>
          <div><b>{compact(d?.count || 0)}</b> posts</div>
        </div>
      </div>
      <div className="muted bold" style={{ padding: "0 4px 10px" }}>Top posts</div>
      {!d ? <Spinner /> : <TileGrid items={d.items} title={"#" + tag} />}
    </div>
  );
}

export function PlacePage({ name }) {
  const [d, setD] = useState(null);
  useEffect(() => {
    api(`/places?name=${encodeURIComponent(name)}`).then(setD).catch(() => setD({ items: [] }));
  }, [name]);
  return (
    <div className="page">
      <div className="row" style={{ gap: 16, padding: "10px 16px 30px" }}>
        <div className="tag-circle" style={{ width: 80, height: 80 }}><I.Location size={36} /></div>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 600, margin: "0 0 6px" }}>{name}</h1>
          <div className="muted">{d?.items.length || 0} posts</div>
          <a className="link" href={`https://www.google.com/maps/search/${encodeURIComponent(name)}`} target="_blank" rel="noreferrer">Open in Maps</a>
        </div>
      </div>
      {!d ? <Spinner /> : <TileGrid items={d.items} title={name} />}
    </div>
  );
}

export function PeoplePage() {
  const [users, setUsers] = useState(null);
  useEffect(() => {
    api("/suggestions").then((r) => setUsers(r.users));
  }, []);
  return (
    <div className="page" style={{ maxWidth: 600 }}>
      <h2 style={{ fontSize: 16, padding: "0 16px" }}>Suggested</h2>
      <div style={{ padding: "0 16px" }}>
        {!users ? <Spinner /> : users.map((u) => <UserRow key={u.id} user={u} sub={u.reason} right={<FollowButton user={u} small />} />)}
      </div>
    </div>
  );
}
