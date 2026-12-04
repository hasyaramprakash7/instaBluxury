import React, { useEffect, useState } from "react";
import { useApp } from "../lib/store";
import { api } from "../lib/api";
import { compact, money, timeAgo } from "../lib/format";
import { Spinner, Empty } from "../components/ui";
import * as I from "../components/Icons";

const GOALS = [
  { id: "profile_visits", title: "More profile visits", text: "Get people to view your profile and follow you." },
  { id: "website", title: "More website visits", text: "Send people to your website or store." },
  { id: "messages", title: "More messages", text: "Get people to start a conversation with you." },
  { id: "engagement", title: "More engagement", text: "Get more likes, comments, saves and shares." },
  { id: "reach", title: "Maximum reach", text: "Show your ad to as many people as possible." },
];
const CTA = ["Learn more", "Shop now", "Book now", "Contact us", "Sign up", "Get quote", "Visit profile", "Send message", "Watch more", "Order now"];
const INTERESTS = ["luxury", "fashion", "travel", "food", "interior", "architecture", "fitness", "beauty", "tech", "cars", "realestate", "music", "art", "photography", "business", "education", "wedding", "gaming"];

export function StatusPill({ s }) {
  return <span className={"status " + s}>{s}</span>;
}

export function AdRow({ ad, actions }) {
  const m = ad.post?.media?.[0];
  return (
    <div className="ad-row">
      {m ? (m.thumb_url || m.type === "image" ? <img className="ad-thumb" src={m.thumb_url || m.url} alt="" /> : <video className="ad-thumb" src={m.url} muted />) : <div className="ad-thumb" />}
      <div className="grow">
        <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
          <StatusPill s={ad.status} />
          <span className="bold" style={{ textTransform: "capitalize" }}>{ad.kind} • {ad.objective.replace("_", " ")}</span>
          <span className="muted small">{timeAgo(ad.created, true)}</span>
        </div>
        {ad.owner && <div className="small" style={{ marginTop: 4 }}>by <b>@{ad.owner.username}</b></div>}
        <div className="muted small ellipsis" style={{ marginTop: 4 }}>{ad.post?.caption || "(no caption)"}</div>
        <div className="small" style={{ marginTop: 4 }}>
          Budget <b>{money(ad.budget)}</b> over {ad.duration_days} day{ad.duration_days > 1 ? "s" : ""} • CTA “{ad.cta_label}”{ad.cta_url && <> → <a className="link" href={ad.cta_url} target="_blank" rel="noreferrer">{ad.cta_url.replace(/^https?:\/\//, "").slice(0, 30)}</a></>}
        </div>
        {ad.audience_interests && <div className="muted small">Audience: {ad.audience_interests}{ad.audience_location && ` • ${ad.audience_location}`}</div>}
        {ad.payment_ref && <div className="muted small">Payment ref: {ad.payment_ref}</div>}
        {ad.status === "rejected" && <div className="err" style={{ marginTop: 6, padding: 6 }}>Reason: {ad.reject_reason}</div>}
        {["approved", "paused", "completed"].includes(ad.status) && (
          <div className="metrics">
            <div><b>{compact(ad.impressions)}</b>Impressions</div>
            <div><b>{compact(ad.reach)}</b>Reach</div>
            <div><b>{compact(ad.clicks)}</b>Clicks</div>
            <div><b>{ad.ctr}%</b>CTR</div>
            <div><b>{money(ad.spend)}</b>Spent</div>
            {ad.end_at && <div><b>{ad.end_at > Date.now() ? Math.ceil((ad.end_at - Date.now()) / 864e5) + "d" : "Ended"}</b>Remaining</div>}
          </div>
        )}
        {["approved", "paused", "completed"].includes(ad.status) && (
          <div className="progress" style={{ marginTop: 8 }}><i style={{ width: `${Math.min(100, (ad.spend / ad.budget) * 100)}%` }} /></div>
        )}
        {actions && <div className="row" style={{ marginTop: 10, gap: 8, flexWrap: "wrap" }}>{actions}</div>}
      </div>
    </div>
  );
}

export function BoostFlow({ postId }) {
  const { me, go, toast } = useApp();
  const [post, setPost] = useState(null);
  const [mine, setMine] = useState(null);
  const [step, setStep] = useState(0);
  const [goal, setGoal] = useState("profile_visits");
  const [ctaUrl, setCtaUrl] = useState(me?.website || "");
  const [cta, setCta] = useState("Visit profile");
  const [auto, setAuto] = useState(true);
  const [ints, setInts] = useState([]);
  const [loc, setLoc] = useState("");
  const [daily, setDaily] = useState(300);
  const [days, setDays] = useState(5);
  const [pay, setPay] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (postId) api(`/posts/${postId}`).then(setPost).catch(() => toast("Post not found"));
    else api(`/users/${me.id}/posts?tab=posts`).then((r) => setMine(r.items));
  }, [postId]);
  useEffect(() => {
    setCta({ profile_visits: "Visit profile", website: "Learn more", messages: "Send message", engagement: "Learn more", reach: "Learn more" }[goal]);
  }, [goal]);

  if (!postId) {
    return (
      <div className="dash">
        <h1>Choose a post to boost</h1>
        <p className="muted">Pick a post or reel that's already performing well.</p>
        {!mine ? <Spinner /> : !mine.length ? <Empty title="Nothing to boost yet" text="Share a post or reel first." /> : (
          <div className="grid3" style={{ maxWidth: 700 }}>
            {mine.map((p) => (
              <div key={p.id} className="tile" onClick={() => go(`/ads/boost/${p.id}`)}>
                <img src={p.media[0].thumb_url || p.media[0].url} alt="" />
                <div className="ov"><span>Boost</span></div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }
  if (!post) return <Spinner />;

  const reachLow = Math.round(daily * days * 9);
  const reachHigh = Math.round(daily * days * 24);
  const submit = async () => {
    setBusy(true);
    try {
      await api("/ads", {
        method: "POST",
        body: {
          post_id: post.id, kind: "boost", objective: goal, cta_label: cta, cta_url: goal === "website" ? ctaUrl : "",
          daily_budget: daily, duration_days: days, audience_interests: auto ? post.hashtags.join(" ") : ints.join(" "), audience_location: loc, payment_ref: pay,
        },
      });
      toast("Submitted for review. You'll be notified when it's approved.");
      go("/ads");
    } catch (e) {
      toast(e.message);
    }
    setBusy(false);
  };

  return (
    <div className="dash" style={{ maxWidth: 980 }}>
      <div className="row" style={{ marginBottom: 12 }}>
        <button className="icon-btn" onClick={() => (step ? setStep(step - 1) : go("/ads"))}><I.Back /></button>
        <h1 style={{ margin: 0 }}>Boost {post.type}</h1>
      </div>
      <div className="boost-steps">{[0, 1, 2, 3].map((i) => <i key={i} className={i <= step ? "on" : ""} />)}</div>
      <div style={{ display: "flex", gap: 30, flexWrap: "wrap-reverse" }}>
        <div style={{ flex: 1, minWidth: 300 }}>
          {step === 0 && (
            <>
              <h3>What's your goal?</h3>
              {GOALS.map((g) => (
                <button key={g.id} className={"option" + (goal === g.id ? " on" : "")} onClick={() => setGoal(g.id)}>
                  <span className="grow"><b>{g.title}</b><div className="muted small">{g.text}</div></span>
                  <span className="radio" />
                </button>
              ))}
              {goal === "website" && <input className="input" placeholder="https://your-website.com" value={ctaUrl} onChange={(e) => setCtaUrl(e.target.value)} />}
              <label className="label">Button label</label>
              <select className="input" value={cta} onChange={(e) => setCta(e.target.value)}>{CTA.map((c) => <option key={c}>{c}</option>)}</select>
            </>
          )}
          {step === 1 && (
            <>
              <h3>Define your audience</h3>
              <button className={"option" + (auto ? " on" : "")} onClick={() => setAuto(true)}>
                <span className="grow"><b>Advantage+ audience (automatic)</b><div className="muted small">We'll find people interested in {post.hashtags.length ? post.hashtags.slice(0, 4).map((t) => "#" + t).join(", ") : "content like yours"}.</div></span>
                <span className="radio" />
              </button>
              <button className={"option" + (!auto ? " on" : "")} onClick={() => setAuto(false)}>
                <span className="grow"><b>Create your own</b><div className="muted small">Choose interests and location manually.</div></span>
                <span className="radio" />
              </button>
              {!auto && (
                <>
                  <label className="label">Interests</label>
                  <div className="chips">{INTERESTS.map((t) => <span key={t} className={"chip" + (ints.includes(t) ? " on" : "")} onClick={() => setInts(ints.includes(t) ? ints.filter((x) => x !== t) : [...ints, t])}>{t}</span>)}</div>
                  <label className="label">Location</label>
                  <input className="input" placeholder="e.g. Hyderabad, Bangalore" value={loc} onChange={(e) => setLoc(e.target.value)} />
                </>
              )}
            </>
          )}
          {step === 2 && (
            <>
              <h3>Budget and duration</h3>
              <div className="card" style={{ padding: 16 }}>
                <div className="bold" style={{ fontSize: 22 }}>{money(daily * days)} <span className="muted small" style={{ fontWeight: 400 }}>over {days} days</span></div>
                <div className="muted small">Estimated {compact(reachLow)}–{compact(reachHigh)} accounts reached</div>
                <label className="label">Daily budget: {money(daily)}</label>
                <input type="range" min="100" max="5000" step="50" value={daily} onChange={(e) => setDaily(Number(e.target.value))} />
                <label className="label">Duration: {days} days</label>
                <input type="range" min="1" max="30" value={days} onChange={(e) => setDays(Number(e.target.value))} />
              </div>
              <p className="hint">Billing model: ₹60 per 1,000 impressions + ₹2 per click, capped at your total budget. Delivery stops automatically when the budget is spent or time runs out.</p>
            </>
          )}
          {step === 3 && (
            <>
              <h3>Review</h3>
              <div className="card" style={{ padding: 16, lineHeight: 1.9 }}>
                <div>Goal: <b>{GOALS.find((g) => g.id === goal).title}</b></div>
                <div>Button: <b>{cta}</b>{goal === "website" && ` → ${ctaUrl}`}</div>
                <div>Audience: <b>{auto ? "Automatic" : ints.join(", ") || "Broad"}</b>{loc && ` in ${loc}`}</div>
                <div>Budget: <b>{money(daily)}/day × {days} days = {money(daily * days)}</b></div>
              </div>
              <label className="label">Payment reference (UPI / bank transaction ID)</label>
              <input className="input" placeholder="e.g. UPI Ref 412345678901" value={pay} onChange={(e) => setPay(e.target.value)} />
              <p className="hint">Every promotion is reviewed by the BLuxury admin team (usually within 24 hours) against our advertising policies before it goes live.</p>
            </>
          )}
          <div className="row" style={{ marginTop: 18 }}>
            {step < 3 ? (
              <button className="btn primary block" onClick={() => setStep(step + 1)} disabled={step === 0 && goal === "website" && !ctaUrl}>Next</button>
            ) : (
              <button className="btn grad block" onClick={submit} disabled={busy}>{busy ? "Submitting…" : `Boost post for ${money(daily * days)}`}</button>
            )}
          </div>
        </div>
        <div style={{ width: 330 }}>
          <div className="muted small bold" style={{ marginBottom: 8 }}>AD PREVIEW</div>
          <div className="card" style={{ overflow: "hidden" }}>
            <div className="row" style={{ padding: 10 }}>
              <img src={post.user.avatar_url || "/icon.svg"} style={{ width: 28, height: 28, borderRadius: "50%", objectFit: "cover" }} alt="" />
              <div><div className="bold small">{post.user.username}</div><div style={{ fontSize: 11 }}>Sponsored</div></div>
            </div>
            {post.media[0].type === "video" ? <video src={post.media[0].url} muted autoPlay loop playsInline style={{ width: "100%" }} /> : <img src={post.media[0].url} style={{ width: "100%" }} alt="" />}
            <div className="cta-bar" style={{ borderRadius: 0 }}>{cta} <I.ChevronR size={16} /></div>
            <div style={{ padding: 10 }} className="small"><b>{post.user.username}</b> {post.caption.slice(0, 90)}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AdsManager() {
  const { go, toast } = useApp();
  const [ads, setAds] = useState(null);
  const load = () => api("/ads/mine").then((r) => setAds(r.ads));
  useEffect(() => {
    load();
  }, []);
  const act = async (ad, a) => {
    await api(`/ads/${ad.id}/${a}`, { method: "POST" }).catch((e) => toast(e.message));
    load();
  };
  const total = (k) => (ads || []).reduce((s, a) => s + (a[k] || 0), 0);
  return (
    <div className="dash">
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
        <div>
          <h1>Ad tools</h1>
          <div className="muted">Promote posts and reels to reach new customers. All ads are reviewed by admin.</div>
        </div>
        <button className="btn grad" onClick={() => go("/ads/boost")}><I.Megaphone size={18} /> Boost a post</button>
      </div>
      <div className="kpis">
        <div className="card kpi"><div className="k">Active</div><div className="v">{(ads || []).filter((a) => a.status === "approved").length}</div></div>
        <div className="card kpi"><div className="k">In review</div><div className="v">{(ads || []).filter((a) => a.status === "pending").length}</div></div>
        <div className="card kpi"><div className="k">Impressions</div><div className="v">{compact(total("impressions"))}</div></div>
        <div className="card kpi"><div className="k">Clicks</div><div className="v">{compact(total("clicks"))}</div></div>
        <div className="card kpi"><div className="k">Spent</div><div className="v">{money(total("spend"))}</div></div>
      </div>
      <div className="card">
        {!ads ? <Spinner /> : !ads.length ? (
          <Empty icon={<I.Megaphone size={28} />} title="No promotions yet" text="Boost a post to reach people who are likely to be interested in your business." action={<button className="btn primary" onClick={() => go("/ads/boost")}>Get started</button>} />
        ) : ads.map((a) => (
          <AdRow
            key={a.id}
            ad={a}
            actions={
              <>
                {a.status === "approved" && <button className="btn sm" onClick={() => act(a, "pause")}>Pause</button>}
                {a.status === "paused" && <button className="btn sm" onClick={() => act(a, "resume")}>Resume</button>}
                {["pending", "approved", "paused"].includes(a.status) && <button className="btn sm" onClick={() => confirm("Cancel this promotion?") && act(a, "cancel")}>Cancel</button>}
                {a.post && <button className="btn sm" onClick={() => go(`/p/${a.post.id}`)}>View post</button>}
              </>
            }
          />
        ))}
      </div>
    </div>
  );
}
