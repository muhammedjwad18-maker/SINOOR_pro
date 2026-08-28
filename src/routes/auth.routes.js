const express = require("express");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const rateLimit = require("express-rate-limit");
const { pool } = require("../db");
const { validateSignup } = require("../utils/validators");
const { requireAuth } = require("../middleware/auth");
const {
  signAccessToken,
  issueRefreshToken,
  rotateRefreshToken,
  revokeRefreshToken,
  revokeAllUserTokens,
} = require("../utils/tokens");
const { generateSecret, verifyToken, generateQrCodeDataUrl } = require("../utils/totp");
const { logAudit } = require("../utils/audit");

const router = express.Router();
const BCRYPT_ROUNDS = 12;
const TWOFA_PENDING_EXPIRES = "5m";

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "هەوڵی زۆرت دا، تکایە دواتر هەوڵ بدەوە" },
});

function signPendingToken(userId) {
  return jwt.sign({ sub: userId, purpose: "2fa_pending" }, process.env.JWT_SECRET, {
    expiresIn: TWOFA_PENDING_EXPIRES,
  });
}

async function issueSessionTokens(user, userAgent) {
  const accessToken = signAccessToken(user);
  const { raw: refreshToken } = await issueRefreshToken(user.id, userAgent);
  return { accessToken, refreshToken, user: { id: user.id, username: user.username, role: user.role } };
}

router.post("/signup", authLimiter, async (req, res) => {
  const username = String(req.body.username || "").trim().toLowerCase();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");

  const errors = validateSignup({ username, email, password });
  if (errors.length) return res.status(400).json({ error: errors[0], errors });

  try {
    const existing = await pool.query("SELECT id FROM users WHERE username = $1 OR email = $2", [username, email]);
    if (existing.rows.length) {
      return res.status(409).json({ error: "ناوی بەکارهێنەر یان ئیمەیل پێشتر بەکارهاتووە" });
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const result = await pool.query(
      `INSERT INTO users (username, email, password_hash) VALUES ($1, $2, $3)
       RETURNING id, username, role`,
      [username, email, passwordHash]
    );
    const user = result.rows[0];
    const session = await issueSessionTokens(user, req.headers["user-agent"]);
    await logAudit({ actor: user, action: "signup", entityType: "user", entityId: user.id, ip: req.ip });
    res.status(201).json(session);
  } catch (err) {
    console.error("signup error", err);
    res.status(500).json({ error: "هەڵەیەک ڕوویدا، دواتر هەوڵ بدەوە" });
  }
});

router.post("/login", authLimiter, async (req, res) => {
  const username = String(req.body.username || "").trim().toLowerCase();
  const password = String(req.body.password || "");

  if (!username || !password) {
    return res.status(400).json({ error: "ناوی بەکارهێنەر و وشەی نهێنی پێویستە" });
  }

  try {
    const result = await pool.query(
      "SELECT id, username, role, password_hash, totp_enabled FROM users WHERE username = $1",
      [username]
    );
    const user = result.rows[0];
    const dummyHash = "$2b$12$CwTycUXWue0Thq9StjUM0uJ8/eGrJP8DAo5Km5N.k5UPRfLPFm2Ha";
    const isMatch = await bcrypt.compare(password, user ? user.password_hash : dummyHash);

    if (!user || !isMatch) {
      return res.status(401).json({ error: "ناوی بەکارهێنەر یان وشەی نهێنی هەڵەیە" });
    }

    if (user.totp_enabled) {
      return res.json({ requires2fa: true, pendingToken: signPendingToken(user.id) });
    }

    const session = await issueSessionTokens(user, req.headers["user-agent"]);
    res.json(session);
  } catch (err) {
    console.error("login error", err);
    res.status(500).json({ error: "هەڵەیەک ڕوویدا، دواتر هەوڵ بدەوە" });
  }
});

// هەنگاوی دووەم: پشتڕاستکردنەوەی کۆدی 2FA دوای وشەی نهێنی ڕاست
router.post("/login/2fa", authLimiter, async (req, res) => {
  const { pendingToken, code } = req.body;
  try {
    const payload = jwt.verify(pendingToken, process.env.JWT_SECRET);
    if (payload.purpose !== "2fa_pending") throw new Error("invalid purpose");

    const result = await pool.query("SELECT id, username, role, totp_secret FROM users WHERE id = $1", [payload.sub]);
    const user = result.rows[0];
    if (!user || !verifyToken(user.totp_secret, code)) {
      return res.status(401).json({ error: "کۆدی 2FA هەڵەیە" });
    }

    const session = await issueSessionTokens(user, req.headers["user-agent"]);
    res.json(session);
  } catch (err) {
    return res.status(401).json({ error: "تۆکن نادروستە یان بەسەرچووە، دووبارە بچۆ ژوورەوە" });
  }
});

// refresh token rotation — کلایەنت هەر ١٥ خولەک جارێک ئەمە بانگ دەکات
router.post("/refresh", async (req, res) => {
  const { refreshToken } = req.body;
  if (!refreshToken) return res.status(400).json({ error: "refreshToken پێویستە" });

  const result = await rotateRefreshToken(refreshToken);
  if (result.error === "reuse_detected") {
    return res.status(401).json({ error: "دۆزرایەوە کە تۆکنێکی بەکارهاتوو دووبارە بەکارهاتووە — هەموو سیشنەکان پووچەڵکران، تکایە دووبارە بچۆ ژوورەوە" });
  }
  if (result.error) {
    return res.status(401).json({ error: "refresh token نادروستە یان بەسەرچووە" });
  }

  const accessToken = signAccessToken(result.user);
  res.json({ accessToken, refreshToken: result.refreshToken, user: result.user });
});

router.post("/logout", async (req, res) => {
  const { refreshToken } = req.body;
  if (refreshToken) await revokeRefreshToken(refreshToken);
  res.json({ ok: true });
});

// ===================== 2FA management (پێویستی بە چوونەژوورەوە هەیە) =====================

router.post("/2fa/setup", requireAuth, async (req, res) => {
  try {
    const secret = generateSecret();
    await pool.query("UPDATE users SET totp_secret = $1, totp_enabled = false WHERE id = $2", [secret, req.user.id]);
    const qrCodeDataUrl = await generateQrCodeDataUrl(req.user.username, secret);
    res.json({ secret, qrCodeDataUrl });
  } catch (err) {
    console.error("2fa setup error", err);
    res.status(500).json({ error: "نەتوانرا 2FA ڕێکبخرێت" });
  }
});

router.post("/2fa/verify", requireAuth, async (req, res) => {
  const { code } = req.body;
  try {
    const result = await pool.query("SELECT totp_secret FROM users WHERE id = $1", [req.user.id]);
    const secret = result.rows[0]?.totp_secret;
    if (!secret || !verifyToken(secret, code)) {
      return res.status(400).json({ error: "کۆد هەڵەیە، دووبارە هەوڵ بدەوە" });
    }
    await pool.query("UPDATE users SET totp_enabled = true WHERE id = $1", [req.user.id]);
    await logAudit({ actor: req.user, action: "2fa_enabled", entityType: "user", entityId: req.user.id, ip: req.ip });
    res.json({ ok: true });
  } catch (err) {
    console.error("2fa verify error", err);
    res.status(500).json({ error: "هەڵەیەک ڕوویدا" });
  }
});

router.post("/2fa/disable", requireAuth, async (req, res) => {
  const { password } = req.body;
  try {
    const result = await pool.query("SELECT password_hash FROM users WHERE id = $1", [req.user.id]);
    const isMatch = await bcrypt.compare(String(password || ""), result.rows[0].password_hash);
    if (!isMatch) return res.status(401).json({ error: "وشەی نهێنی هەڵەیە" });

    await pool.query("UPDATE users SET totp_enabled = false, totp_secret = NULL WHERE id = $1", [req.user.id]);
    await revokeAllUserTokens(req.user.id);
    await logAudit({ actor: req.user, action: "2fa_disabled", entityType: "user", entityId: req.user.id, ip: req.ip });
    res.json({ ok: true });
  } catch (err) {
    console.error("2fa disable error", err);
    res.status(500).json({ error: "هەڵەیەک ڕوویدا" });
  }
});

router.get("/me", requireAuth, async (req, res) => {
  const result = await pool.query("SELECT id, username, role, totp_enabled FROM users WHERE id = $1", [req.user.id]);
  res.json(result.rows[0]);
});

module.exports = router;
