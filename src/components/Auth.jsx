import React, { useState } from "react";
import { useApp } from "../lib/store";
import { api } from "../lib/api";
import { Modal } from "./ui";
import * as I from "./Icons";

export function AuthForm({ initialMode = "login" }) {
  const { login } = useApp();
  const [mode, setMode] = useState(initialMode);
  const [f, setF] = useState({ login: "", password: "", contact: "", full_name: "", username: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const r =
        mode === "login"
          ? await api("/auth/login", { method: "POST", body: { login: f.login, password: f.password } })
          : await api("/auth/register", { method: "POST", body: { contact: f.contact, full_name: f.full_name, username: f.username, password: f.password } });
      login(r.token, r.user);
    } catch (e2) {
      setErr(e2.message);
    }
    setBusy(false);
  };
  const canSubmit = mode === "login" ? f.login && f.password.length >= 6 : f.contact && f.full_name && f.username.length >= 3 && f.password.length >= 6;
  return (
    <div className="auth-box">
      <div className="auth-card">
        <span className="logo-word">BL<b>uxury</b></span>
        {mode === "signup" && <p className="muted bold" style={{ fontSize: 16, marginTop: -14, marginBottom: 18 }}>Sign up to see photos and videos from your friends.</p>}
        <form onSubmit={submit}>
          {mode === "login" ? (
            <input className="input" placeholder="Phone number, username or email" value={f.login} onChange={set("login")} autoComplete="username" autoFocus />
          ) : (
            <>
              <input className="input" placeholder="Mobile number or email" value={f.contact} onChange={set("contact")} autoComplete="email" autoFocus />
              <input className="input" placeholder="Full name" value={f.full_name} onChange={set("full_name")} autoComplete="name" />
              <input className="input" placeholder="Username" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, "") })} autoComplete="username" />
            </>
          )}
          <div style={{ position: "relative" }}>
            <input className="input" type={show ? "text" : "password"} placeholder="Password" value={f.password} onChange={set("password")} autoComplete={mode === "login" ? "current-password" : "new-password"} />
            {f.password && <button type="button" className="btn ghost sm" style={{ position: "absolute", right: 4, top: 4, color: "var(--text)" }} onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}</button>}
          </div>
          {mode === "signup" && <p className="muted small" style={{ margin: "8px 0" }}>By signing up, you agree to our Terms, Privacy Policy and Cookies Policy.</p>}
          <button className="btn primary block" style={{ marginTop: 8 }} disabled={!canSubmit || busy}>{busy ? "Please wait…" : mode === "login" ? "Log in" : "Sign up"}</button>
          {err && <div className="err" style={{ marginTop: 10 }}>{err}</div>}
        </form>
        {mode === "login" && <p className="muted small" style={{ marginTop: 18 }}>Forgot password? Ask the BLuxury admin to reset it.</p>}
      </div>
      <div className="auth-card" style={{ padding: 20 }}>
        {mode === "login" ? (
          <>Don't have an account? <span className="link" onClick={() => { setMode("signup"); setErr(""); }}>Sign up</span></>
        ) : (
          <>Have an account? <span className="link" onClick={() => { setMode("login"); setErr(""); }}>Log in</span></>
        )}
      </div>
    </div>
  );
}

export function AuthModal({ onClose }) {
  return (
    <Modal onClose={onClose} sheet={false}>
      <div className="modal-body" style={{ padding: 10, position: "relative" }}>
        <button className="icon-btn" style={{ position: "absolute", right: 8, top: 8, zIndex: 2 }} onClick={onClose} aria-label="Close"><I.Close size={20} /></button>
        <AuthForm />
      </div>
    </Modal>
  );
}

export function AuthPage({ mode }) {
  return (
    <div className="auth-page">
      <div className="auth-art">
        <div className="ph">
          <div>
            <I.LogoMark size={80} />
            <h2 style={{ fontFamily: "'Playfair Display', Georgia, serif", fontStyle: "italic", fontSize: 34, margin: "18px 0 8px" }}>BLuxury</h2>
            <p style={{ opacity: 0.8 }}>Share moments, reels and stories. Message friends and groups. Grow your brand with promotions.</p>
          </div>
        </div>
      </div>
      <AuthForm initialMode={mode} />
    </div>
  );
}
