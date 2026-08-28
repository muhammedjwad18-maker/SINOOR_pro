import React, { useState, useEffect, useRef, useCallback } from "react";
import { io } from "socket.io-client";
import {
  PieChart, Pie, Cell, LineChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, BarChart, Bar, Legend,
} from "recharts";
import {
  Shield, Bug, Terminal, Lock, User, LogOut, Send, Award,
  TrendingUp, AlertTriangle, CheckCircle2, Clock, XCircle, Plus,
  Crosshair, FileText, Users, Trophy, Radio, Bell, MessageSquare,
  KeyRound, Download, ScrollText, Settings, ChevronDown, ChevronUp,
  ShieldCheck, ShieldOff, Trash2, X,
} from "lucide-react";

/* ---------------------------------------------------------------
   دیزاین: SINOOR // پلاتفۆرمی بەگ باونتی — وەشانی ٢ (ڕاستەقینە)
   ڕەنگ: تاریکی مەداد (#0A0C10) + کارەبای زەرد-پرتەقاڵی (amber signal)
   تایبەتمەندی نوێ: JWT refresh rotation, 2FA (TOTP)، ئاگادارکردنەوەی
   ڕاستەوخۆ (WebSocket)، گفتوگۆی ڕاپۆرت، داشبۆردی ئاماری ئەدمین،
   لۆگی چاودێری، دەرهێنانی CSV، بەڕێوەبردنی مەیدانی بەرنامە
----------------------------------------------------------------*/

const COLORS = {
  bg: "#0A0C10",
  panel: "#12151B",
  panel2: "#171B22",
  hair: "#262B33",
  hair2: "#1E222A",
  text: "#E8EAED",
  muted: "#8B93A1",
  faint: "#565D6B",
  amber: "#FFB020",
  amberDim: "#8A5E17",
  red: "#FF4141",
  orange: "#FF7A45",
  yellow: "#FFD166",
  blue: "#4A9EFF",
  green: "#4ADE80",
};

const CHART_COLORS = [COLORS.red, COLORS.orange, COLORS.amber, COLORS.blue, COLORS.faint];

const IQD = (n) => `${Number(n || 0).toLocaleString()} د.ع`;

const SEVERITY = {
  critical: { label: "کوشندە", color: COLORS.red, bg: "rgba(255,65,65,0.10)", points: 10, reward: `${IQD(500000)} – ${IQD(1500000)}` },
  high: { label: "بەرز", color: COLORS.orange, bg: "rgba(255,122,69,0.10)", points: 6, reward: `${IQD(200000)} – ${IQD(500000)}` },
  medium: { label: "مامناوەند", color: COLORS.amber, bg: "rgba(255,176,32,0.10)", points: 3, reward: `${IQD(75000)} – ${IQD(200000)}` },
  low: { label: "نزم", color: COLORS.blue, bg: "rgba(74,158,255,0.10)", points: 1, reward: `${IQD(25000)} – ${IQD(75000)}` },
  info: { label: "زانیاری", color: COLORS.faint, bg: "rgba(86,93,107,0.10)", points: 0, reward: "بێ پاداشتی نەقدی" },
};

const POINT_VALUE_IQD = 25000;

const STATUS_META = {
  submitted: { label: "نێردرا", icon: Clock, color: COLORS.muted },
  triaging: { label: "لە پێداچوونەوەدا", icon: AlertTriangle, color: COLORS.amber },
  accepted: { label: "پەسەندکرا", icon: CheckCircle2, color: COLORS.blue },
  resolved: { label: "چارەسەرکرا", icon: CheckCircle2, color: COLORS.green },
  rejected: { label: "ڕەتکرایەوە", icon: XCircle, color: COLORS.red },
};
const STATUS_OPTIONS = ["submitted", "triaging", "accepted", "resolved", "rejected"];

/* ---------------------------------------------------------------
   API layer — گرێدان بە باکئێندی SINOOR (Node/Express + PostgreSQL)
   بۆ پرۆدەکشن، ئەم بەها بگۆڕە بۆ ناونیشانی ڕاستەقینەی API‌ەکەت.
----------------------------------------------------------------*/
const API_BASE = (import.meta.env && import.meta.env.VITE_API_URL) || "http://localhost:4000/api";
const WS_BASE = (import.meta.env && import.meta.env.VITE_WS_URL) || API_BASE.replace(/\/api$/, "");

const LS_ACCESS = "sinoor_access_token";
const LS_REFRESH = "sinoor_refresh_token";

async function rawRequest(path, { method = "GET", token, body } = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const data = isJson ? await res.json().catch(() => ({})) : await res.text();
  if (!res.ok) {
    const err = new Error((data && data.error) || "هەڵەیەکی سێرڤەر ڕوویدا");
    err.status = res.status;
    throw err;
  }
  return data;
}

// دروستکردنی داواکارییەک کە خۆکار refresh token بەکاردەهێنێت ئەگەر access token بەسەرچووبێت
function makeAuthedRequest(getTokens, onRefreshed, onAuthFailed) {
  return async (path, opts = {}) => {
    const { accessToken, refreshToken } = getTokens();
    try {
      return await rawRequest(path, { ...opts, token: opts.token !== undefined ? opts.token : accessToken });
    } catch (err) {
      if (err.status === 401 && refreshToken && opts.token === undefined) {
        try {
          const refreshed = await rawRequest("/auth/refresh", { method: "POST", body: { refreshToken } });
          onRefreshed(refreshed.accessToken, refreshed.refreshToken);
          return await rawRequest(path, { ...opts, token: refreshed.accessToken });
        } catch (refreshErr) {
          onAuthFailed();
          throw refreshErr;
        }
      }
      throw err;
    }
  };
}

const publicApi = {
  signup: (username, email, password) => rawRequest("/auth/signup", { method: "POST", body: { username, email, password } }),
  login: (username, password) => rawRequest("/auth/login", { method: "POST", body: { username, password } }),
  login2fa: (pendingToken, code) => rawRequest("/auth/login/2fa", { method: "POST", body: { pendingToken, code } }),
  leaderboard: () => rawRequest("/leaderboard"),
  scope: () => rawRequest("/scope"),
};

/* ---------------- شارستانی UI بچووکەکان ---------------- */

function Stamp({ sev, size = "md" }) {
  const s = SEVERITY[sev] || SEVERITY.info;
  const pad = size === "sm" ? "2px 8px" : "4px 12px";
  const fs = size === "sm" ? 10 : 12;
  return (
    <span style={{
      display: "inline-block", border: `1.5px solid ${s.color}`, color: s.color, background: s.bg,
      fontFamily: "'JetBrains Mono', monospace", fontSize: fs, letterSpacing: "0.08em",
      padding: pad, borderRadius: 3, transform: "rotate(-2deg)", fontWeight: 700, whiteSpace: "nowrap",
    }}>
      {s.label}
    </span>
  );
}

function StatusBadge({ status }) {
  const m = STATUS_META[status] || STATUS_META.submitted;
  const Icon = m.icon;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: m.color, fontFamily: "'JetBrains Mono', monospace", fontSize: 11, letterSpacing: "0.04em" }}>
      <Icon size={13} strokeWidth={2.5} />
      {m.label}
    </span>
  );
}

function SectionLabel({ children }) {
  return (
    <div style={{ fontFamily: "'JetBrains Mono', monospace", color: COLORS.amber, fontSize: 12, letterSpacing: "0.18em", marginBottom: 14 }}>
      // {children}
    </div>
  );
}

function Panel({ children, style }) {
  return <div style={{ background: COLORS.panel, border: `1px solid ${COLORS.hair}`, borderRadius: 6, ...style }}>{children}</div>;
}

function Button({ children, onClick, variant = "primary", type = "button", full, disabled, icon: Icon, size = "md" }) {
  const base = {
    fontFamily: "'JetBrains Mono', monospace",
    fontSize: size === "sm" ? 11.5 : 13,
    letterSpacing: "0.03em",
    padding: size === "sm" ? "7px 14px" : "11px 20px",
    borderRadius: 4, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8,
    cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.5 : 1, width: full ? "100%" : "auto",
    transition: "filter 0.15s ease", border: "1px solid transparent",
  };
  const variants = {
    primary: { background: COLORS.amber, color: "#1A1300", fontWeight: 700 },
    ghost: { background: "transparent", color: COLORS.text, border: `1px solid ${COLORS.hair}` },
    danger: { background: "transparent", color: COLORS.red, border: `1px solid ${COLORS.red}44` },
    success: { background: COLORS.green, color: "#062B0F", fontWeight: 700 },
  };
  return (
    <button type={type} disabled={disabled} onClick={onClick}
      onMouseEnter={(e) => !disabled && (e.currentTarget.style.filter = "brightness(1.12)")}
      onMouseLeave={(e) => (e.currentTarget.style.filter = "brightness(1)")}
      style={{ ...base, ...variants[variant] }}>
      {Icon && <Icon size={size === "sm" ? 13 : 15} />}
      {children}
    </button>
  );
}

function Field({ label, children }) {
  return (
    <label style={{ display: "block", marginBottom: 16 }}>
      <span style={{ display: "block", fontSize: 12.5, color: COLORS.muted, marginBottom: 7, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>{label}</span>
      {children}
    </label>
  );
}

const inputStyle = {
  width: "100%", background: COLORS.bg, border: `1px solid ${COLORS.hair}`, color: COLORS.text,
  borderRadius: 4, padding: "10px 12px", fontSize: 14, fontFamily: "'IBM Plex Sans Arabic', sans-serif",
  outline: "none", boxSizing: "border-box",
};

/* ---------------- Toast system ---------------- */

function ToastStack({ toasts, onDismiss }) {
  return (
    <div style={{ position: "fixed", bottom: 20, left: 20, zIndex: 100, display: "flex", flexDirection: "column", gap: 8, maxWidth: 340 }}>
      {toasts.map((t) => (
        <div key={t.id} style={{
          background: COLORS.panel2, border: `1px solid ${COLORS.hair}`, borderRight: `3px solid ${COLORS.amber}`,
          borderRadius: 6, padding: "12px 14px", display: "flex", alignItems: "flex-start", gap: 10,
          fontFamily: "'IBM Plex Sans Arabic', sans-serif", fontSize: 13, boxShadow: "0 8px 24px rgba(0,0,0,0.4)",
          animation: "snr-toast-in 0.2s ease",
        }}>
          <Bell size={15} color={COLORS.amber} style={{ marginTop: 2, flexShrink: 0 }} />
          <div style={{ flex: 1 }}>{t.message}</div>
          <button onClick={() => onDismiss(t.id)} style={{ background: "none", border: "none", color: COLORS.faint, cursor: "pointer", flexShrink: 0 }}>
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

/* ---------------- Header (with notification bell) ---------------- */

function NotificationBell({ notifications, onMarkRead, onMarkAllRead }) {
  const [open, setOpen] = useState(false);
  const unread = notifications.filter((n) => !n.read).length;
  return (
    <div style={{ position: "relative" }}>
      <button onClick={() => setOpen((o) => !o)} style={{ background: "none", border: "none", cursor: "pointer", position: "relative", color: COLORS.text, display: "flex" }}>
        <Bell size={18} />
        {unread > 0 && (
          <span style={{
            position: "absolute", top: -4, insetInlineStart: -4, background: COLORS.red, color: "#fff",
            fontSize: 9.5, fontFamily: "'JetBrains Mono', monospace", borderRadius: 999, minWidth: 15, height: 15,
            display: "flex", alignItems: "center", justifyContent: "center", padding: "0 3px",
          }}>{unread > 9 ? "9+" : unread}</span>
        )}
      </button>
      {open && (
        <div style={{
          position: "absolute", insetInlineEnd: 0, top: 30, width: 320, maxHeight: 380, overflowY: "auto",
          background: COLORS.panel2, border: `1px solid ${COLORS.hair}`, borderRadius: 6, zIndex: 50,
          boxShadow: "0 12px 30px rgba(0,0,0,0.5)",
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px", borderBottom: `1px solid ${COLORS.hair}` }}>
            <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12, color: COLORS.amber }}>ئاگادارکردنەوەکان</span>
            {unread > 0 && (
              <button onClick={onMarkAllRead} style={{ background: "none", border: "none", color: COLORS.faint, fontSize: 11, cursor: "pointer", fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>
                هەمووی وەک خوێندراوە نیشانە بکە
              </button>
            )}
          </div>
          {notifications.length === 0 ? (
            <div style={{ padding: 24, textAlign: "center", color: COLORS.faint, fontSize: 13, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>
              هیچ ئاگادارکردنەوەیەک نییە
            </div>
          ) : (
            notifications.map((n) => (
              <div key={n.id} onClick={() => onMarkRead(n.id)} style={{
                padding: "12px 14px", borderBottom: `1px solid ${COLORS.hair2}`, cursor: "pointer",
                background: n.read ? "transparent" : "rgba(255,176,32,0.05)", fontSize: 13,
                fontFamily: "'IBM Plex Sans Arabic', sans-serif", lineHeight: 1.7,
              }}>
                {n.message}
                <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10.5, color: COLORS.faint, marginTop: 4 }}>
                  {new Date(n.created_at).toLocaleString()}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function Header({ user, onNav, active, onLogout, notifications, onMarkRead, onMarkAllRead }) {
  const items = [
    { id: "home", label: "سەرەکی" },
    { id: "program", label: "بەرنامە" },
    { id: "rewards", label: "پاداشتەکان" },
    { id: "leaderboard", label: "پێشەنگان" },
    ...(user?.role === "admin" ? [{ id: "admin", label: "ئەدمین" }] : []),
  ];
  return (
    <header style={{ position: "sticky", top: 0, zIndex: 40, background: "rgba(10,12,16,0.92)", backdropFilter: "blur(8px)", borderBottom: `1px solid ${COLORS.hair}` }}>
      <div style={{ maxWidth: 1120, margin: "0 auto", padding: "14px 24px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }} onClick={() => onNav("home")}>
          <div style={{ width: 30, height: 30, border: `1.5px solid ${COLORS.amber}`, borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Shield size={16} color={COLORS.amber} strokeWidth={2.5} />
          </div>
          <span style={{ fontFamily: "'JetBrains Mono', monospace", fontWeight: 700, letterSpacing: "0.12em", fontSize: 16 }}>SINOOR<span style={{ color: COLORS.amber }}>//</span></span>
        </div>
        <nav style={{ display: "flex", gap: 22, flexWrap: "wrap" }}>
          {items.map((it) => (
            <button key={it.id} onClick={() => onNav(it.id)} style={{
              background: "none", border: "none", cursor: "pointer", fontFamily: "'IBM Plex Sans Arabic', sans-serif", fontSize: 14.5,
              color: active === it.id ? COLORS.amber : COLORS.muted,
              borderBottom: active === it.id ? `2px solid ${COLORS.amber}` : "2px solid transparent", paddingBottom: 4,
            }}>{it.label}</button>
          ))}
        </nav>
        {user ? (
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <NotificationBell notifications={notifications} onMarkRead={onMarkRead} onMarkAllRead={onMarkAllRead} />
            <button onClick={() => onNav("dashboard")} style={{ background: "none", border: "none", cursor: "pointer", display: "flex", alignItems: "center", gap: 8 }}>
              <div style={{ width: 26, height: 26, borderRadius: "50%", background: COLORS.amberDim, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontFamily: "'JetBrains Mono', monospace", color: COLORS.amber }}>
                {user.username.slice(0, 1).toUpperCase()}
              </div>
              <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 13, color: COLORS.text }}>{user.username}</span>
            </button>
            <button onClick={onLogout} title="چوونەدەرەوە" style={{ background: "none", border: "none", cursor: "pointer", color: COLORS.faint, display: "flex" }}>
              <LogOut size={16} />
            </button>
          </div>
        ) : (
          <Button onClick={() => onNav("auth")} icon={Lock}>چوونەژوورەوە</Button>
        )}
      </div>
    </header>
  );
}

/* ---------------- Hero ---------------- */

function useTyped(lines, speed = 22, startDelay = 300) {
  const [out, setOut] = useState([]);
  const [done, setDone] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let li = 0, ci = 0;
    let current = [];
    const step = () => {
      if (cancelled) return;
      if (li >= lines.length) { setDone(true); return; }
      const line = lines[li];
      if (ci <= line.length) {
        current[li] = line.slice(0, ci);
        setOut([...current]);
        ci++;
        setTimeout(step, speed);
      } else {
        li++; ci = 0;
        setTimeout(step, 260);
      }
    };
    const t = setTimeout(step, startDelay);
    return () => { cancelled = true; clearTimeout(t); };
  }, []);
  return { out, done };
}

function Hero({ onNav, stats }) {
  const lines = [
    "> دامەزراندنی کەناڵی پارێزراو...",
    "> پشکنینی مۆڵەت... کۆدەکە پەسەندکرا ✓",
    "> بارکردنی بەرنامەی SINOOR بۆ توێژینەوەی سیکیوریتی...",
  ];
  const { out, done } = useTyped(lines);
  return (
    <div style={{ borderBottom: `1px solid ${COLORS.hair}`, position: "relative", overflow: "hidden" }}>
      <div style={{ maxWidth: 1120, margin: "0 auto", padding: "72px 24px 64px" }}>
        <div style={{
          fontFamily: "'JetBrains Mono', monospace", fontSize: 13, color: COLORS.green,
          background: "#0D1210", border: `1px solid #1E2A1E`, borderRadius: 5, padding: "14px 18px",
          maxWidth: 560, marginBottom: 34, minHeight: 84,
        }}>
          {lines.map((_, i) => (
            <div key={i}>
              {out[i] !== undefined ? out[i] : ""}
              {i === out.length - 1 && !done && <span style={{ opacity: 0.9, animation: "snr-blink 1s step-start infinite" }}>▌</span>}
            </div>
          ))}
        </div>
        <h1 style={{ fontFamily: "'IBM Plex Sans Arabic', sans-serif", fontWeight: 700, fontSize: "clamp(30px, 5vw, 50px)", lineHeight: 1.25, margin: "0 0 18px", maxWidth: 780 }}>
          کێشەکە بدۆزەرەوە، پێش ئەوەی <span style={{ color: COLORS.amber }}>یەکێکی تر</span> بیدۆزێتەوە
        </h1>
        <p style={{ color: COLORS.muted, fontSize: 16.5, lineHeight: 1.9, maxWidth: 620, marginBottom: 34, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>
          سینوور پلاتفۆرمێکی بەگ باونتییە بۆ توێژەرانی سیکیوریتی — لەگەڵ چوونەژوورەوەی پارێزراو (bcrypt + JWT + 2FA)،
          دۆزینەوەی خۆکاری ڕاپۆرتی دووبارە، ئاگادارکردنەوەی ڕاستەوخۆ، و داشبۆردێکی تەواوی ئاماری بۆ ئەدمین.
        </p>
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
          <Button icon={Terminal} onClick={() => onNav("auth")}>پرۆفایل دروست بکە</Button>
          <Button variant="ghost" icon={FileText} onClick={() => onNav("program")}>بەرنامەکە ببینە</Button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 1, marginTop: 56, background: COLORS.hair, border: `1px solid ${COLORS.hair}`, borderRadius: 6, overflow: "hidden" }}>
          {[
            { label: "ڕاپۆرتی نێردراو", value: stats.total, icon: FileText },
            { label: "پەسەندکراو", value: stats.accepted, icon: CheckCircle2 },
            { label: "پاداشتی دراو", value: IQD(stats.paid), icon: Award },
            { label: "توێژەر", value: stats.researchers, icon: Users },
          ].map((s, i) => (
            <div key={i} style={{ background: COLORS.panel, padding: "20px 18px" }}>
              <s.icon size={16} color={COLORS.amber} style={{ marginBottom: 10 }} />
              <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 19, fontWeight: 700 }}>{s.value}</div>
              <div style={{ fontSize: 12.5, color: COLORS.muted, marginTop: 4, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>{s.label}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------------- Program / Rewards ---------------- */

function ProgramSection({ scope }) {
  const inScope = scope.filter((s) => s.kind === "in_scope");
  const outScope = scope.filter((s) => s.kind === "out_of_scope");
  return (
    <section style={{ maxWidth: 1120, margin: "0 auto", padding: "72px 24px" }}>
      <SectionLabel>بەرنامە</SectionLabel>
      <h2 style={{ fontFamily: "'IBM Plex Sans Arabic', sans-serif", fontSize: 28, fontWeight: 700, marginBottom: 40 }}>مەیدان و یاساکانی گەڕان</h2>
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: 20, marginBottom: 20 }}>
        <Panel style={{ padding: 26 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 20 }}>
            <Crosshair size={17} color={COLORS.green} />
            <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 13, color: COLORS.green }}>IN-SCOPE</span>
          </div>
          {inScope.map((s, i) => (
            <div key={s.id} style={{ display: "flex", justifyContent: "space-between", padding: "12px 0", borderTop: i > 0 ? `1px solid ${COLORS.hair2}` : "none", gap: 12, flexWrap: "wrap" }}>
              <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 13.5 }}>{s.target}</span>
              <span style={{ color: COLORS.muted, fontSize: 13, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>{s.description}</span>
            </div>
          ))}
        </Panel>
        <Panel style={{ padding: 26 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 20 }}>
            <XCircle size={17} color={COLORS.red} />
            <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 13, color: COLORS.red }}>OUT-OF-SCOPE</span>
          </div>
          {outScope.map((s, i) => (
            <div key={s.id} style={{ padding: "10px 0", borderTop: i > 0 ? `1px solid ${COLORS.hair2}` : "none", color: COLORS.muted, fontSize: 13.5, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>
              <span style={{ color: COLORS.text, fontFamily: "'JetBrains Mono', monospace", fontSize: 12.5 }}>{s.target}</span> — {s.description}
            </div>
          ))}
        </Panel>
      </div>
      <Panel style={{ padding: 26 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
          <FileText size={16} color={COLORS.amber} />
          <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 13, color: COLORS.amber }}>ڕوونکردنەوەی ڕەفتار</span>
        </div>
        <ul style={{ margin: 0, paddingRight: 20, color: COLORS.muted, fontSize: 14.5, lineHeight: 2.1, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>
          <li>تەنها لەسەر ئەکاونتی خۆت یان دیمۆ-ئەکاونتی تایبەت تاقی بکەرەوە.</li>
          <li>یەکەم کەس کە کێشەیەکی دیاریکراو ڕاپۆرت بکات، خاوەنی پاداشتەکەیەتی — سیستمەکە خۆکار ڕاپۆرتی هاوشێوە ئاشکرا دەکات.</li>
          <li>پێش بڵاوکردنەوەی گشتی، ٩٠ ڕۆژ چاوەڕوانی چارەسەرکردن بکە.</li>
        </ul>
      </Panel>
    </section>
  );
}

function RewardsSection() {
  return (
    <section style={{ maxWidth: 1120, margin: "0 auto", padding: "0 24px 72px" }}>
      <SectionLabel>پاداشتەکان</SectionLabel>
      <h2 style={{ fontFamily: "'IBM Plex Sans Arabic', sans-serif", fontSize: 28, fontWeight: 700, marginBottom: 40 }}>نرخاندنی گوێرەی توندی</h2>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 16 }}>
        {Object.entries(SEVERITY).map(([key, s]) => (
          <Panel key={key} style={{ padding: 22, borderTop: `3px solid ${s.color}` }}>
            <Stamp sev={key} />
            <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 19, fontWeight: 700, margin: "18px 0 4px", lineHeight: 1.4 }}>{s.reward}</div>
            <div style={{ fontSize: 12.5, color: COLORS.muted, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>{s.points} خاڵی پێشەنگی</div>
          </Panel>
        ))}
      </div>
    </section>
  );
}

/* ---------------- Auth (with 2FA) ---------------- */

function AuthPanel({ api, onAuthed }) {
  const [mode, setMode] = useState("login");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingToken, setPendingToken] = useState(null);
  const [code, setCode] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const result = mode === "signup"
        ? await publicApi.signup(username.trim().toLowerCase(), email.trim().toLowerCase(), password)
        : await publicApi.login(username.trim().toLowerCase(), password);

      if (result.requires2fa) {
        setPendingToken(result.pendingToken);
      } else {
        onAuthed(result.accessToken, result.refreshToken, result.user);
      }
    } catch (e2) {
      setErr(e2.message || "هەڵەیەک ڕوویدا");
    } finally {
      setBusy(false);
    }
  };

  const submit2fa = async (e) => {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const result = await publicApi.login2fa(pendingToken, code.trim());
      onAuthed(result.accessToken, result.refreshToken, result.user);
    } catch (e2) {
      setErr(e2.message || "کۆد هەڵەیە");
    } finally {
      setBusy(false);
    }
  };

  if (pendingToken) {
    return (
      <section style={{ maxWidth: 420, margin: "0 auto", padding: "72px 24px" }}>
        <Panel style={{ padding: 32 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 22 }}>
            <ShieldCheck size={18} color={COLORS.amber} />
            <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 13, color: COLORS.amber }}>پشتڕاستکردنەوەی دوو هەنگاوی</span>
          </div>
          <form onSubmit={submit2fa}>
            <Field label="کۆدی ٦ ژمارەیی لە ئەپی Authenticator">
              <input style={{ ...inputStyle, fontFamily: "'JetBrains Mono', monospace", fontSize: 20, letterSpacing: "0.3em", textAlign: "center" }}
                value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="000000" autoFocus maxLength={6} />
            </Field>
            {err && <div style={{ color: COLORS.red, fontSize: 13, marginBottom: 14, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>{err}</div>}
            <Button type="submit" full disabled={busy || code.length !== 6}>{busy ? "چاوەڕوان بە..." : "پشتڕاستی بکەرەوە"}</Button>
          </form>
        </Panel>
      </section>
    );
  }

  return (
    <section style={{ maxWidth: 460, margin: "0 auto", padding: "72px 24px" }}>
      <Panel style={{ padding: 32 }}>
        <div style={{ display: "flex", gap: 8, marginBottom: 26 }}>
          {["login", "signup"].map((m) => (
            <button key={m} onClick={() => { setMode(m); setErr(""); }} style={{
              flex: 1, padding: "10px 0", fontFamily: "'JetBrains Mono', monospace", fontSize: 12.5,
              background: mode === m ? COLORS.bg : "transparent", color: mode === m ? COLORS.amber : COLORS.faint,
              border: `1px solid ${mode === m ? COLORS.amber : COLORS.hair}`, borderRadius: 4, cursor: "pointer",
            }}>{m === "login" ? "چوونەژوورەوە" : "پرۆفایلی نوێ"}</button>
          ))}
        </div>
        <form onSubmit={submit}>
          <Field label="ناوی بەکارهێنەر">
            <input style={inputStyle} value={username} onChange={(e) => setUsername(e.target.value)} placeholder="بۆ نموونە: night_hawk" autoFocus autoComplete="username" />
          </Field>
          {mode === "signup" && (
            <Field label="ئیمەیل">
              <input type="email" style={inputStyle} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" />
            </Field>
          )}
          <Field label="وشەی نهێنی">
            <input type="password" style={inputStyle} value={password} onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === "signup" ? "لانیکەم ١٠ پیت" : "••••••••"} autoComplete={mode === "signup" ? "new-password" : "current-password"} />
          </Field>
          {err && <div style={{ color: COLORS.red, fontSize: 13, marginBottom: 14, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>{err}</div>}
          <Button type="submit" full icon={mode === "login" ? Lock : User} disabled={busy}>
            {busy ? "چاوەڕوان بە..." : mode === "login" ? "بچۆ ژوورەوە" : "پرۆفایل دروست بکە"}
          </Button>
        </form>
        <p style={{ color: COLORS.faint, fontSize: 11.5, marginTop: 18, lineHeight: 1.8, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>
          پارێزراو بە bcrypt + JWT (access/refresh rotation)، لەگەڵ پشتگیری 2FA‌ی ئارەزوومەندانە.
        </p>
      </Panel>
    </section>
  );
}

/* ---------------- Security tab (2FA management) ---------------- */

function SecurityPanel({ api, user, onUserUpdate }) {
  const [step, setStep] = useState("idle");
  const [qr, setQr] = useState(null);
  const [secret, setSecret] = useState(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const startSetup = async () => {
    setErr(""); setBusy(true);
    try {
      const result = await api("/auth/2fa/setup", { method: "POST" });
      setQr(result.qrCodeDataUrl);
      setSecret(result.secret);
      setStep("verify");
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e) => {
    e.preventDefault();
    setErr(""); setBusy(true);
    try {
      await api("/auth/2fa/verify", { method: "POST", body: { code } });
      setMsg("2FA چالاککرا ✓");
      setStep("idle");
      setCode("");
      onUserUpdate({ ...user, totp_enabled: true });
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  const disable = async (e) => {
    e.preventDefault();
    setErr(""); setBusy(true);
    try {
      await api("/auth/2fa/disable", { method: "POST", body: { password } });
      setMsg("2FA ناچالاککرا");
      setPassword("");
      onUserUpdate({ ...user, totp_enabled: false });
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel style={{ padding: 26 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 22 }}>
        <KeyRound size={17} color={COLORS.amber} />
        <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 13, color: COLORS.amber }}>پارێزراوی (2FA)</span>
      </div>

      {msg && <div style={{ color: COLORS.green, fontSize: 13, marginBottom: 16, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>{msg}</div>}
      {err && <div style={{ color: COLORS.red, fontSize: 13, marginBottom: 16, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>{err}</div>}

      {user.totp_enabled ? (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 8, color: COLORS.green, fontSize: 14, marginBottom: 18, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>
            <ShieldCheck size={16} /> 2FA چالاکە بۆ ئەم ئەکاونتە
          </div>
          <form onSubmit={disable}>
            <Field label="وشەی نهێنی (بۆ ناچالاککردنی 2FA)">
              <input type="password" style={inputStyle} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
            </Field>
            <Button type="submit" variant="danger" icon={ShieldOff} disabled={busy}>ناچالاککردنی 2FA</Button>
          </form>
        </>
      ) : step === "idle" ? (
        <>
          <p style={{ color: COLORS.muted, fontSize: 13.5, marginBottom: 18, fontFamily: "'IBM Plex Sans Arabic', sans-serif", lineHeight: 1.8 }}>
            2FA چالاک بکە بۆ پاراستنی زیاتری ئەکاونتەکەت — پێویستیت بە ئەپی Authenticator‌ێک دەبێت (Google Authenticator, Authy, ...).
          </p>
          <Button onClick={startSetup} icon={ShieldCheck} disabled={busy}>چالاککردنی 2FA</Button>
        </>
      ) : (
        <form onSubmit={verify}>
          <p style={{ color: COLORS.muted, fontSize: 13, marginBottom: 14, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>
            کۆدی QR بخوێنەرەوە بە ئەپی Authenticator‌ەکەت، یان دەقەکە بە دەست بنووسە:
          </p>
          {qr && <img src={qr} alt="2FA QR code" style={{ width: 180, height: 180, borderRadius: 6, marginBottom: 12, background: "#fff", padding: 8 }} />}
          <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12, color: COLORS.faint, marginBottom: 18, wordBreak: "break-all" }}>{secret}</div>
          <Field label="کۆدی ٦ ژمارەیی بۆ پشتڕاستکردنەوە">
            <input style={{ ...inputStyle, fontFamily: "'JetBrains Mono', monospace", fontSize: 18, letterSpacing: "0.2em", textAlign: "center" }}
              value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="000000" maxLength={6} />
          </Field>
          <Button type="submit" disabled={busy || code.length !== 6}>پشتڕاستی بکەرەوە و چالاکی بکە</Button>
        </form>
      )}
    </Panel>
  );
}

/* ---------------- Report form / cards / comments ---------------- */

function ReportForm({ api, onSubmitted }) {
  const [title, setTitle] = useState("");
  const [target, setTarget] = useState("");
  const [severity, setSeverity] = useState("medium");
  const [description, setDescription] = useState("");
  const [steps, setSteps] = useState("");
  const [sent, setSent] = useState(null);
  const [duplicates, setDuplicates] = useState([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setErr(""); setBusy(true);
    try {
      const result = await api("/reports", { method: "POST", body: { title: title.trim(), target: target.trim(), severity, description: description.trim(), steps: steps.trim() } });
      setSent(result.report.ticket_id);
      setDuplicates(result.possibleDuplicates || []);
      onSubmitted(result.report);
      setTitle(""); setTarget(""); setDescription(""); setSteps(""); setSeverity("medium");
      setTimeout(() => setSent(null), 6000);
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel style={{ padding: 26 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 22 }}>
        <Bug size={17} color={COLORS.amber} />
        <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 13, color: COLORS.amber }}>ڕاپۆرتی کێشەیەکی نوێ</span>
      </div>
      {sent && (
        <div style={{ background: "#0D1210", border: "1px solid #1E2A1E", color: COLORS.green, padding: "12px 14px", borderRadius: 5, fontFamily: "'JetBrains Mono', monospace", fontSize: 12.5, marginBottom: 12 }}>
          ✓ نێردرا — ژمارەی کەیس: {sent}
        </div>
      )}
      {duplicates.length > 0 && (
        <div style={{ background: "rgba(255,176,32,0.08)", border: `1px solid ${COLORS.amberDim}`, color: COLORS.amber, padding: "12px 14px", borderRadius: 5, fontSize: 12.5, marginBottom: 18, fontFamily: "'IBM Plex Sans Arabic', sans-serif", lineHeight: 1.9 }}>
          ⚠ سیستمەکە ڕاپۆرتی هاوشێوەی دۆزیوەتەوە، لەوانەیە دووبارە بێت:
          {duplicates.map((d) => <div key={d.ticketId} style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11.5 }}>• {d.ticketId} — {d.title} ({Math.round(d.similarity * 100)}٪ هاوشێوە)</div>)}
        </div>
      )}
      {err && <div style={{ color: COLORS.red, fontSize: 13, marginBottom: 14, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>{err}</div>}
      <form onSubmit={submit}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <Field label="ناونیشانی کورت">
            <input style={inputStyle} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="بۆ نموونە: IDOR لە API‌ی پرۆفایل" />
          </Field>
          <Field label="ئامانج / URL">
            <input style={inputStyle} value={target} onChange={(e) => setTarget(e.target.value)} placeholder="api.sinoor-example.com/user/:id" />
          </Field>
        </div>
        <Field label="ئاستی توندی">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {Object.entries(SEVERITY).map(([key, s]) => (
              <button type="button" key={key} onClick={() => setSeverity(key)} style={{
                padding: "8px 14px", borderRadius: 4, cursor: "pointer", fontFamily: "'JetBrains Mono', monospace", fontSize: 12,
                background: severity === key ? s.bg : "transparent", color: severity === key ? s.color : COLORS.faint,
                border: `1.5px solid ${severity === key ? s.color : COLORS.hair}`,
              }}>{s.label}</button>
            ))}
          </div>
        </Field>
        <Field label="وەسفی کێشەکە">
          <textarea style={{ ...inputStyle, minHeight: 90, resize: "vertical" }} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="کێشەکە بە وردی باس بکە، کاریگەری چییە..." />
        </Field>
        <Field label="هەنگاوەکانی دووبارەکردنەوە (ئارەزوومەندانە)">
          <textarea style={{ ...inputStyle, minHeight: 70, resize: "vertical" }} value={steps} onChange={(e) => setSteps(e.target.value)} placeholder="١. بچۆ بۆ...&#10;٢. کرتە بکە لەسەر..." />
        </Field>
        <Button type="submit" icon={Send} disabled={busy}>{busy ? "دەنێردرێت..." : "ناردنی ڕاپۆرت"}</Button>
      </form>
    </Panel>
  );
}

function CommentThread({ api, reportId }) {
  const [open, setOpen] = useState(false);
  const [comments, setComments] = useState(null);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const result = await api(`/reports/${reportId}/comments`);
      setComments(result);
    } catch (e) {
      setComments([]);
    }
  };

  const toggle = () => {
    setOpen((o) => !o);
    if (!open && comments === null) load();
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    try {
      await api(`/reports/${reportId}/comments`, { method: "POST", body: { body: body.trim() } });
      setBody("");
      await load();
    } catch (e2) {
      // silently ignore, keep UI responsive
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ marginTop: 12, borderTop: `1px solid ${COLORS.hair2}`, paddingTop: 10 }}>
      <button onClick={toggle} style={{ background: "none", border: "none", color: COLORS.muted, fontSize: 12, cursor: "pointer", display: "flex", alignItems: "center", gap: 6, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>
        <MessageSquare size={14} />
        گفتوگۆ {comments ? `(${comments.length})` : ""}
        {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
      </button>
      {open && (
        <div style={{ marginTop: 10 }}>
          {comments === null ? (
            <div style={{ color: COLORS.faint, fontSize: 12 }}>چاوەڕوان بە...</div>
          ) : comments.length === 0 ? (
            <div style={{ color: COLORS.faint, fontSize: 12.5, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>هێشتا هیچ گفتوگۆیەک نییە</div>
          ) : (
            <div style={{ display: "grid", gap: 8, marginBottom: 10 }}>
              {comments.map((c) => (
                <div key={c.id} style={{ background: COLORS.bg, border: `1px solid ${COLORS.hair2}`, borderRadius: 5, padding: "8px 12px" }}>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 4 }}>
                    <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11.5, color: c.author_role === "admin" ? COLORS.amber : COLORS.blue }}>{c.author_name}</span>
                    {c.author_role === "admin" && <span style={{ fontSize: 9.5, color: COLORS.faint, fontFamily: "'JetBrains Mono', monospace" }}>ئەدمین</span>}
                    <span style={{ fontSize: 10.5, color: COLORS.faint, fontFamily: "'JetBrains Mono', monospace", marginInlineStart: "auto" }}>{new Date(c.created_at).toLocaleString()}</span>
                  </div>
                  <div style={{ fontSize: 13, fontFamily: "'IBM Plex Sans Arabic', sans-serif", lineHeight: 1.7 }}>{c.body}</div>
                </div>
              ))}
            </div>
          )}
          <form onSubmit={submit} style={{ display: "flex", gap: 8 }}>
            <input style={{ ...inputStyle, flex: 1 }} value={body} onChange={(e) => setBody(e.target.value)} placeholder="بۆچوونێک زیاد بکە..." />
            <Button type="submit" size="sm" disabled={busy || !body.trim()}>ناردن</Button>
          </form>
        </div>
      )}
    </div>
  );
}

function ReportCard({ api, report }) {
  const s = SEVERITY[report.severity];
  return (
    <Panel style={{ padding: 20, borderInlineStart: `3px solid ${s.color}` }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap", marginBottom: 10 }}>
        <div>
          <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, color: COLORS.faint, marginBottom: 6 }}>{report.ticket_id}</div>
          <div style={{ fontFamily: "'IBM Plex Sans Arabic', sans-serif", fontSize: 15.5, fontWeight: 600 }}>{report.title}</div>
        </div>
        <Stamp sev={report.severity} size="sm" />
      </div>
      <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12, color: COLORS.muted, marginBottom: 10 }}>{report.target}</div>
      <p style={{ color: COLORS.muted, fontSize: 13.5, lineHeight: 1.8, marginBottom: 10, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>{report.description}</p>
      {report.admin_note && (
        <div style={{ background: "rgba(255,176,32,0.06)", border: `1px solid ${COLORS.amberDim}`, borderRadius: 5, padding: "8px 12px", fontSize: 12.5, color: COLORS.amber, marginBottom: 10, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>
          تێبینی ئەدمین: {report.admin_note}
        </div>
      )}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <StatusBadge status={report.status} />
        {report.reward_iqd > 0 && <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 13, color: COLORS.amber, fontWeight: 700 }}>{IQD(report.reward_iqd)}</span>}
      </div>
      <CommentThread api={api} reportId={report.id} />
    </Panel>
  );
}

/* ---------------- Dashboard ---------------- */

function Dashboard({ api, user, reports, onSubmitted, onUserUpdate }) {
  const [tab, setTab] = useState("reports");
  const points = reports.reduce((sum, r) => sum + (r.points || 0), 0);
  const totalReward = reports.reduce((sum, r) => sum + (r.reward_iqd || 0), 0);

  return (
    <section style={{ maxWidth: 1120, margin: "0 auto", padding: "56px 24px 90px" }}>
      <div style={{ marginBottom: 24 }}>
        <SectionLabel>داشبۆرد</SectionLabel>
        <h2 style={{ fontFamily: "'IBM Plex Sans Arabic', sans-serif", fontSize: 26, fontWeight: 700 }}>بەخێربێیت، {user.username}</h2>
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 30 }}>
        {[{ id: "reports", label: "ڕاپۆرتەکان" }, { id: "security", label: "پارێزراوی" }].map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} style={{
            padding: "8px 18px", borderRadius: 4, cursor: "pointer", fontFamily: "'JetBrains Mono', monospace", fontSize: 12,
            background: tab === t.id ? COLORS.bg : "transparent", color: tab === t.id ? COLORS.amber : COLORS.faint,
            border: `1px solid ${tab === t.id ? COLORS.amber : COLORS.hair}`,
          }}>{t.label}</button>
        ))}
      </div>

      {tab === "reports" ? (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: 24, alignItems: "start" }}>
            <div><ReportForm api={api} onSubmitted={onSubmitted} /></div>
            <Panel style={{ padding: 22 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
                <TrendingUp size={16} color={COLORS.amber} />
                <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12.5, color: COLORS.amber }}>پوختەی من</span>
              </div>
              <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 36, fontWeight: 700, margin: "10px 0 2px" }}>{points}</div>
              <div style={{ color: COLORS.muted, fontSize: 12.5, marginBottom: 6, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>خاڵی پێشەنگی</div>
              <div style={{ color: COLORS.amber, fontSize: 13, marginBottom: 18, fontFamily: "'JetBrains Mono', monospace" }}>{IQD(totalReward)}</div>
              <div style={{ borderTop: `1px solid ${COLORS.hair2}`, paddingTop: 14, color: COLORS.muted, fontSize: 13, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>
                کۆی ڕاپۆرتەکان: <span style={{ color: COLORS.text }}>{reports.length}</span>
              </div>
            </Panel>
          </div>
          <div style={{ marginTop: 40 }}>
            <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12.5, color: COLORS.muted, marginBottom: 16 }}>ڕاپۆرتەکانی من ({reports.length})</div>
            {reports.length === 0 ? (
              <Panel style={{ padding: 40, textAlign: "center" }}>
                <Radio size={22} color={COLORS.faint} style={{ marginBottom: 10 }} />
                <div style={{ color: COLORS.muted, fontFamily: "'IBM Plex Sans Arabic', sans-serif", fontSize: 14 }}>هێشتا هیچ ڕاپۆرتێکت نەناردووە.</div>
              </Panel>
            ) : (
              <div style={{ display: "grid", gap: 12 }}>
                {[...reports].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).map((r) => (
                  <ReportCard key={r.id} api={api} report={r} />
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        <div style={{ maxWidth: 480 }}>
          <SecurityPanel api={api} user={user} onUserUpdate={onUserUpdate} />
        </div>
      )}
    </section>
  );
}

/* ---------------- Admin panel ---------------- */

function StatCard({ icon: Icon, label, value }) {
  return (
    <Panel style={{ padding: 18 }}>
      <Icon size={15} color={COLORS.amber} style={{ marginBottom: 8 }} />
      <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 20, fontWeight: 700 }}>{value}</div>
      <div style={{ fontSize: 11.5, color: COLORS.muted, marginTop: 3, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>{label}</div>
    </Panel>
  );
}

function AdminAnalytics({ api }) {
  const [severity, setSeverity] = useState([]);
  const [timeline, setTimeline] = useState([]);
  const [topResearchers, setTopResearchers] = useState([]);
  const [summary, setSummary] = useState(null);
  const [resolutionTime, setResolutionTime] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const [sev, tl, top, summ, res] = await Promise.all([
          api("/admin/analytics/severity"),
          api("/admin/analytics/timeline"),
          api("/admin/analytics/top-researchers"),
          api("/admin/analytics/summary"),
          api("/admin/analytics/resolution-time"),
        ]);
        setSeverity(sev.map((s) => ({ name: SEVERITY[s.severity]?.label || s.severity, value: s.count, color: SEVERITY[s.severity]?.color || COLORS.faint })));
        setTimeline(tl.map((d) => ({ day: d.day.slice(5), count: d.count })));
        setTopResearchers(top);
        setSummary(summ);
        setResolutionTime(res.avgHours);
      } catch (e) { /* leave charts empty on error */ }
    })();
  }, []);

  return (
    <div style={{ marginBottom: 40 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 12, marginBottom: 20 }}>
        <StatCard icon={CheckCircle2} label="ڕاپۆرتی پەسەندکراو" value={summary?.total ?? "—"} />
        <StatCard icon={Award} label="کۆی پاداشتی دراو" value={summary ? IQD(summary.paid) : "—"} />
        <StatCard icon={Clock} label="مامناوەندی کاتی چارەسەرکردن" value={resolutionTime ? `${resolutionTime} کاتژمێر` : "—"} />
        <StatCard icon={Users} label="توێژەری چالاک" value={topResearchers.length} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
        <Panel style={{ padding: 20, height: 260 }}>
          <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12, color: COLORS.amber, marginBottom: 10 }}>دابەشبوونی توندی</div>
          <ResponsiveContainer width="100%" height="88%">
            <PieChart>
              <Pie data={severity} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={70} label={(d) => d.name}>
                {severity.map((s, i) => <Cell key={i} fill={s.color} />)}
              </Pie>
              <Tooltip contentStyle={{ background: COLORS.panel2, border: `1px solid ${COLORS.hair}`, fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
        </Panel>
        <Panel style={{ padding: 20, height: 260 }}>
          <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12, color: COLORS.amber, marginBottom: 10 }}>ڕاپۆرت لە ٣٠ ڕۆژی ڕابردوودا</div>
          <ResponsiveContainer width="100%" height="88%">
            <LineChart data={timeline}>
              <CartesianGrid stroke={COLORS.hair2} strokeDasharray="3 3" />
              <XAxis dataKey="day" stroke={COLORS.faint} fontSize={10} />
              <YAxis stroke={COLORS.faint} fontSize={10} allowDecimals={false} />
              <Tooltip contentStyle={{ background: COLORS.panel2, border: `1px solid ${COLORS.hair}`, fontSize: 12 }} />
              <Line type="monotone" dataKey="count" stroke={COLORS.amber} strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </Panel>
      </div>

      <Panel style={{ padding: 20, height: 260 }}>
        <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12, color: COLORS.amber, marginBottom: 10 }}>پێشەنگی توێژەران</div>
        <ResponsiveContainer width="100%" height="88%">
          <BarChart data={topResearchers}>
            <CartesianGrid stroke={COLORS.hair2} strokeDasharray="3 3" />
            <XAxis dataKey="username" stroke={COLORS.faint} fontSize={10} />
            <YAxis stroke={COLORS.faint} fontSize={10} allowDecimals={false} />
            <Tooltip contentStyle={{ background: COLORS.panel2, border: `1px solid ${COLORS.hair}`, fontSize: 12 }} />
            <Bar dataKey="points" fill={COLORS.amber} radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </Panel>
    </div>
  );
}

function AdminReportRow({ api, report, onUpdated }) {
  const [status, setStatus] = useState(report.status);
  const [rewardIqd, setRewardIqd] = useState(report.reward_iqd);
  const [adminNote, setAdminNote] = useState(report.admin_note || "");
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const sev = SEVERITY[report.severity];
  const dirty = status !== report.status || rewardIqd !== report.reward_iqd || adminNote !== (report.admin_note || "");

  const apply = async () => {
    setBusy(true);
    try {
      const updated = await api(`/admin/reports/${report.id}/status`, { method: "PATCH", body: { status, rewardIqd: Number(rewardIqd), adminNote } });
      onUpdated(updated);
    } catch (e) {
      // keep local state so the admin can retry
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel style={{ padding: 16, borderInlineStart: `3px solid ${sev.color}` }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", cursor: "pointer" }} onClick={() => setExpanded((e) => !e)}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, color: COLORS.faint }}>{report.ticket_id}</span>
          <span style={{ fontFamily: "'IBM Plex Sans Arabic', sans-serif", fontSize: 14, fontWeight: 600 }}>{report.title}</span>
          <Stamp sev={report.severity} size="sm" />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11.5, color: COLORS.muted }}>@{report.username}</span>
          <StatusBadge status={report.status} />
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </div>
      </div>
      {expanded && (
        <div style={{ marginTop: 16, paddingTop: 16, borderTop: `1px solid ${COLORS.hair2}` }}>
          <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12, color: COLORS.muted, marginBottom: 6 }}>{report.target}</div>
          <p style={{ fontSize: 13.5, color: COLORS.muted, lineHeight: 1.8, marginBottom: 8, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>{report.description}</p>
          {report.steps && <pre style={{ fontSize: 12.5, color: COLORS.faint, whiteSpace: "pre-wrap", fontFamily: "'JetBrains Mono', monospace", marginBottom: 14 }}>{report.steps}</pre>}

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
            <Field label="دۆخ">
              <select value={status} onChange={(e) => setStatus(e.target.value)} style={{ ...inputStyle, cursor: "pointer" }}>
                {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{STATUS_META[s].label}</option>)}
              </select>
            </Field>
            <Field label={`پاداشت (د.ع) — مەودا: ${sev.reward}`}>
              <input type="number" style={inputStyle} value={rewardIqd} onChange={(e) => setRewardIqd(e.target.value)} min={0} />
            </Field>
          </div>
          <Field label="تێبینی ئەدمین">
            <textarea style={{ ...inputStyle, minHeight: 60 }} value={adminNote} onChange={(e) => setAdminNote(e.target.value)} placeholder="تێبینی سیدباوی بۆ توێژەرەکە..." />
          </Field>
          <Button onClick={apply} disabled={!dirty || busy} size="sm">{busy ? "..." : "جێبەجێکردن"}</Button>
          <div style={{ marginTop: 14 }}>
            <CommentThread api={api} reportId={report.id} />
          </div>
        </div>
      )}
    </Panel>
  );
}

function AdminReportsTable({ api }) {
  const [reports, setReports] = useState([]);
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const q = filter === "all" ? "" : `?status=${filter}`;
      const result = await api(`/admin/reports${q}`);
      setReports(result);
    } catch (e) {
      setReports([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [filter]);

  const exportCsv = async () => {
    try {
      const csvText = await api("/admin/reports/export.csv");
      const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = "sinoor-reports.csv"; a.click();
      URL.revokeObjectURL(url);
    } catch (e) { /* ignore */ }
  };

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 10 }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {["all", ...STATUS_OPTIONS].map((s) => (
            <button key={s} onClick={() => setFilter(s)} style={{
              padding: "6px 12px", borderRadius: 4, cursor: "pointer", fontFamily: "'JetBrains Mono', monospace", fontSize: 11.5,
              background: filter === s ? COLORS.bg : "transparent", color: filter === s ? COLORS.amber : COLORS.faint,
              border: `1px solid ${filter === s ? COLORS.amber : COLORS.hair}`,
            }}>{s === "all" ? "هەموو" : STATUS_META[s].label}</button>
          ))}
        </div>
        <Button variant="ghost" size="sm" icon={Download} onClick={exportCsv}>دەرهێنانی CSV</Button>
      </div>
      {loading ? (
        <div style={{ color: COLORS.faint, fontFamily: "'JetBrains Mono', monospace", padding: 20 }}>چاوەڕوان بە...</div>
      ) : reports.length === 0 ? (
        <Panel style={{ padding: 30, textAlign: "center", color: COLORS.faint, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>هیچ ڕاپۆرتێک نییە</Panel>
      ) : (
        <div style={{ display: "grid", gap: 10 }}>
          {reports.map((r) => (
            <AdminReportRow key={r.id} api={api} report={r} onUpdated={(u) => setReports((prev) => prev.map((p) => (p.id === u.id ? { ...p, ...u } : p)))} />
          ))}
        </div>
      )}
    </div>
  );
}

function AdminAuditLog({ api }) {
  const [logs, setLogs] = useState([]);
  useEffect(() => { api("/admin/audit-log").then(setLogs).catch(() => setLogs([])); }, []);
  return (
    <Panel style={{ padding: 0, overflow: "hidden" }}>
      <div style={{ padding: "14px 18px", borderBottom: `1px solid ${COLORS.hair}`, display: "flex", alignItems: "center", gap: 10 }}>
        <ScrollText size={15} color={COLORS.amber} />
        <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12.5, color: COLORS.amber }}>لۆگی چاودێری</span>
      </div>
      <div style={{ maxHeight: 320, overflowY: "auto" }}>
        {logs.map((l) => (
          <div key={l.id} style={{ padding: "10px 18px", borderBottom: `1px solid ${COLORS.hair2}`, fontSize: 12.5, fontFamily: "'JetBrains Mono', monospace", display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
            <span><span style={{ color: COLORS.amber }}>{l.actor_name}</span> — {l.action} ({l.entity_type})</span>
            <span style={{ color: COLORS.faint }}>{new Date(l.created_at).toLocaleString()}</span>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function AdminScopeManager({ api, scope, onScopeChange }) {
  const [kind, setKind] = useState("in_scope");
  const [target, setTarget] = useState("");
  const [description, setDescription] = useState("");

  const add = async (e) => {
    e.preventDefault();
    if (!target.trim()) return;
    try {
      await api("/scope", { method: "POST", body: { kind, target: target.trim(), description: description.trim() } });
      setTarget(""); setDescription("");
      onScopeChange();
    } catch (e2) { /* ignore */ }
  };

  const remove = async (id) => {
    try {
      await api(`/scope/${id}`, { method: "DELETE" });
      onScopeChange();
    } catch (e) { /* ignore */ }
  };

  return (
    <Panel style={{ padding: 22 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
        <Settings size={15} color={COLORS.amber} />
        <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12.5, color: COLORS.amber }}>بەڕێوەبردنی مەیدانی بەرنامە</span>
      </div>
      <div style={{ display: "grid", gap: 8, marginBottom: 18 }}>
        {scope.map((s) => (
          <div key={s.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 12px", background: COLORS.bg, borderRadius: 4, border: `1px solid ${COLORS.hair2}` }}>
            <div style={{ fontSize: 12.5, fontFamily: "'JetBrains Mono', monospace" }}>
              <span style={{ color: s.kind === "in_scope" ? COLORS.green : COLORS.red }}>{s.kind === "in_scope" ? "IN" : "OUT"}</span> {s.target}
              <span style={{ color: COLORS.faint }}> — {s.description}</span>
            </div>
            <button onClick={() => remove(s.id)} style={{ background: "none", border: "none", color: COLORS.faint, cursor: "pointer" }}><Trash2 size={14} /></button>
          </div>
        ))}
      </div>
      <form onSubmit={add} style={{ display: "grid", gridTemplateColumns: "auto 1fr 1fr auto", gap: 8, alignItems: "end" }}>
        <select value={kind} onChange={(e) => setKind(e.target.value)} style={{ ...inputStyle, width: 120 }}>
          <option value="in_scope">IN</option>
          <option value="out_of_scope">OUT</option>
        </select>
        <input style={inputStyle} value={target} onChange={(e) => setTarget(e.target.value)} placeholder="target" />
        <input style={inputStyle} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="description" />
        <Button type="submit" icon={Plus} size="sm">زیادکردن</Button>
      </form>
    </Panel>
  );
}

function AdminPanel({ api, scope, onScopeChange }) {
  const [tab, setTab] = useState("analytics");
  const tabs = [
    { id: "analytics", label: "ئامار" },
    { id: "reports", label: "ڕاپۆرتەکان" },
    { id: "scope", label: "مەیدان" },
    { id: "audit", label: "لۆگی چاودێری" },
  ];
  return (
    <section style={{ maxWidth: 1120, margin: "0 auto", padding: "56px 24px 90px" }}>
      <SectionLabel>ئەدمین</SectionLabel>
      <h2 style={{ fontFamily: "'IBM Plex Sans Arabic', sans-serif", fontSize: 26, fontWeight: 700, marginBottom: 24 }}>داشبۆردی بەڕێوەبردن</h2>
      <div style={{ display: "flex", gap: 8, marginBottom: 30, flexWrap: "wrap" }}>
        {tabs.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} style={{
            padding: "8px 18px", borderRadius: 4, cursor: "pointer", fontFamily: "'JetBrains Mono', monospace", fontSize: 12,
            background: tab === t.id ? COLORS.bg : "transparent", color: tab === t.id ? COLORS.amber : COLORS.faint,
            border: `1px solid ${tab === t.id ? COLORS.amber : COLORS.hair}`,
          }}>{t.label}</button>
        ))}
      </div>
      {tab === "analytics" && <AdminAnalytics api={api} />}
      {tab === "reports" && <AdminReportsTable api={api} />}
      {tab === "scope" && <AdminScopeManager api={api} scope={scope} onScopeChange={onScopeChange} />}
      {tab === "audit" && <AdminAuditLog api={api} />}
    </section>
  );
}

/* ---------------- Leaderboard ---------------- */

function Leaderboard({ entries, currentUser }) {
  const sorted = [...entries].sort((a, b) => b.points - a.points);
  return (
    <section style={{ maxWidth: 900, margin: "0 auto", padding: "72px 24px 100px" }}>
      <SectionLabel>پێشەنگان</SectionLabel>
      <h2 style={{ fontFamily: "'IBM Plex Sans Arabic', sans-serif", fontSize: 28, fontWeight: 700, marginBottom: 40 }}>لیستی توێژەرانی چالاک</h2>
      {sorted.length === 0 ? (
        <Panel style={{ padding: 50, textAlign: "center" }}>
          <Trophy size={22} color={COLORS.faint} style={{ marginBottom: 10 }} />
          <div style={{ color: COLORS.muted, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>هێشتا کەس لە لیستەکەدا نییە.</div>
        </Panel>
      ) : (
        <Panel style={{ overflow: "hidden" }}>
          {sorted.map((e, i) => (
            <div key={e.username} style={{
              display: "flex", alignItems: "center", gap: 16, padding: "16px 22px",
              borderTop: i > 0 ? `1px solid ${COLORS.hair2}` : "none",
              background: e.username === currentUser ? "rgba(255,176,32,0.06)" : "transparent",
            }}>
              <div style={{
                width: 30, height: 30, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center",
                fontFamily: "'JetBrains Mono', monospace", fontSize: 13, fontWeight: 700,
                background: i < 3 ? COLORS.amber : COLORS.panel2, color: i < 3 ? "#1A1300" : COLORS.muted,
                border: i < 3 ? "none" : `1px solid ${COLORS.hair}`,
              }}>{i + 1}</div>
              <div style={{ flex: 1, fontFamily: "'JetBrains Mono', monospace", fontSize: 14.5 }}>
                {e.username}{e.username === currentUser && <span style={{ color: COLORS.amber, fontSize: 11 }}> (تۆ)</span>}
              </div>
              <div style={{ color: COLORS.muted, fontSize: 12.5, fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>{e.report_count} ڕاپۆرت</div>
              <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 13, color: COLORS.amber, minWidth: 90, textAlign: "left" }}>{IQD(e.total_reward_iqd)}</div>
              <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 16, fontWeight: 700, minWidth: 40, textAlign: "left" }}>{e.points}</div>
            </div>
          ))}
        </Panel>
      )}
    </section>
  );
}

function Footer() {
  return (
    <footer style={{ borderTop: `1px solid ${COLORS.hair}`, padding: "28px 24px", textAlign: "center", color: COLORS.faint, fontSize: 12.5, fontFamily: "'JetBrains Mono', monospace" }}>
      SINOOR// SECURITY RESEARCH PROGRAM
    </footer>
  );
}

/* ---------------- ئەپی سەرەکی ---------------- */

export default function App() {
  const [page, setPage] = useState("home");
  const [user, setUser] = useState(null);
  const [accessToken, setAccessToken] = useState(null);
  const [refreshToken, setRefreshToken] = useState(null);
  const [reports, setReports] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [scope, setScope] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [toasts, setToasts] = useState([]);
  const [ready, setReady] = useState(false);
  const socketRef = useRef(null);
  const tokensRef = useRef({ accessToken: null, refreshToken: null });
  tokensRef.current = { accessToken, refreshToken };

  const persistTokens = (access, refresh) => {
    setAccessToken(access);
    setRefreshToken(refresh);
    if (access) localStorage.setItem(LS_ACCESS, JSON.stringify(access)); else localStorage.removeItem(LS_ACCESS);
    if (refresh) localStorage.setItem(LS_REFRESH, JSON.stringify(refresh)); else localStorage.removeItem(LS_REFRESH);
  };

  const handleAuthFailed = useCallback(() => {
    persistTokens(null, null);
    setUser(null);
    setReports([]);
    setPage("auth");
  }, []);

  const api = useCallback(
    makeAuthedRequest(
      () => tokensRef.current,
      (newAccess, newRefresh) => persistTokens(newAccess, newRefresh),
      handleAuthFailed
    ),
    [handleAuthFailed]
  );

  const pushToast = (message) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, message }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000);
  };

  const refreshLeaderboard = async () => {
    try { setLeaderboard(await publicApi.leaderboard()); } catch (e) { setLeaderboard([]); }
  };
  const refreshScope = async () => {
    try { setScope(await publicApi.scope()); } catch (e) { setScope([]); }
  };
  const loadReports = async () => {
    try { setReports(await api("/reports/mine")); } catch (e) { setReports([]); }
  };
  const loadNotifications = async () => {
    try { setNotifications(await api("/notifications")); } catch (e) { /* ignore */ }
  };

  // بارکردنی سەرەتایی
  useEffect(() => {
    (async () => {
      try {
        const storedAccess = JSON.parse(localStorage.getItem(LS_ACCESS) || "null");
        const storedRefresh = JSON.parse(localStorage.getItem(LS_REFRESH) || "null");
        if (storedAccess && storedRefresh) {
          tokensRef.current = { accessToken: storedAccess, refreshToken: storedRefresh };
          setAccessToken(storedAccess);
          setRefreshToken(storedRefresh);
          const me = await api("/auth/me");
          setUser(me);
          await loadReports();
          await loadNotifications();
        }
      } catch (e) { /* no valid session */ }
      await refreshLeaderboard();
      await refreshScope();
      setReady(true);
    })();
  }, []);

  // Socket.IO — پەیوەندی ڕاستەوخۆ، دووبارە پەیوەست دەبێت هەرکات access token نوێ بێت
  useEffect(() => {
    if (!accessToken) {
      socketRef.current?.disconnect();
      return;
    }
    const socket = io(WS_BASE, { auth: { token: accessToken } });
    socket.on("notification", (n) => {
      setNotifications((prev) => [n, ...prev]);
      pushToast(n.message);
    });
    socketRef.current = socket;
    return () => socket.disconnect();
  }, [accessToken]);

  // نوێکردنەوەی خۆکاری تۆکن پێش بەسەرچوون (١٢ خولەک، لەبەر ئەوەی access token ١٥ خولەکە)
  useEffect(() => {
    if (!refreshToken) return;
    const interval = setInterval(async () => {
      try {
        const result = await rawRequest("/auth/refresh", { method: "POST", body: { refreshToken: tokensRef.current.refreshToken } });
        persistTokens(result.accessToken, result.refreshToken);
      } catch (e) {
        handleAuthFailed();
      }
    }, 12 * 60 * 1000);
    return () => clearInterval(interval);
  }, [refreshToken, handleAuthFailed]);

  const handleAuthed = async (access, refresh, userObj) => {
    persistTokens(access, refresh);
    setUser(userObj);
    setPage("dashboard");
    tokensRef.current = { accessToken: access, refreshToken: refresh };
    await loadReports();
    await loadNotifications();
    await refreshLeaderboard();
  };

  const handleLogout = async () => {
    try { await rawRequest("/auth/logout", { method: "POST", body: { refreshToken } }); } catch (e) { /* ignore */ }
    persistTokens(null, null);
    setUser(null);
    setReports([]);
    setNotifications([]);
    setPage("home");
  };

  const handleReportSubmitted = async () => {
    await loadReports();
    await refreshLeaderboard();
  };

  const markNotifRead = async (id) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    try { await api(`/notifications/${id}/read`, { method: "PATCH" }); } catch (e) { /* ignore */ }
  };
  const markAllNotifRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    try { await api("/notifications/read-all", { method: "PATCH" }); } catch (e) { /* ignore */ }
  };

  const stats = {
    total: leaderboard.reduce((s, e) => s + e.report_count, 0),
    accepted: leaderboard.reduce((s, e) => s + (e.points > 0 ? 1 : 0), 0),
    paid: leaderboard.reduce((s, e) => s + e.total_reward_iqd, 0),
    researchers: leaderboard.length,
  };

  const nav = (p) => {
    if ((p === "dashboard" || p === "admin") && !user) { setPage("auth"); return; }
    if (p === "admin" && user?.role !== "admin") { setPage("home"); return; }
    setPage(p);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div dir="rtl" style={{ background: COLORS.bg, color: COLORS.text, minHeight: "100vh", fontFamily: "'IBM Plex Sans Arabic', sans-serif" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;700&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap');
        * { box-sizing: border-box; }
        input:focus, textarea:focus, select:focus { border-color: ${COLORS.amber} !important; }
        input::placeholder, textarea::placeholder { color: ${COLORS.faint}; }
        @keyframes snr-blink { 50% { opacity: 0; } }
        @keyframes snr-toast-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
        ::selection { background: ${COLORS.amber}; color: #1A1300; }
      `}</style>

      <Header user={user} onNav={nav} active={page} onLogout={handleLogout} notifications={notifications} onMarkRead={markNotifRead} onMarkAllRead={markAllNotifRead} />

      {!ready ? (
        <div style={{ padding: 100, textAlign: "center", color: COLORS.faint, fontFamily: "'JetBrains Mono', monospace" }}>چاوەڕوان بە...</div>
      ) : (
        <>
          {page === "home" && (<><Hero onNav={nav} stats={stats} /><RewardsSection /></>)}
          {page === "program" && <ProgramSection scope={scope} />}
          {page === "rewards" && <RewardsSection />}
          {page === "auth" && <AuthPanel api={api} onAuthed={handleAuthed} />}
          {page === "dashboard" && user && (
            <Dashboard api={api} user={user} reports={reports} onSubmitted={handleReportSubmitted} onUserUpdate={setUser} />
          )}
          {page === "admin" && user?.role === "admin" && (
            <AdminPanel api={api} scope={scope} onScopeChange={refreshScope} />
          )}
          {page === "leaderboard" && <Leaderboard entries={leaderboard} currentUser={user?.username} />}
        </>
      )}

      <ToastStack toasts={toasts} onDismiss={(id) => setToasts((t) => t.filter((x) => x.id !== id))} />
      <Footer />
    </div>
  );
}
