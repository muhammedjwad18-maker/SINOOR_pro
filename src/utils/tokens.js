const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { pool } = require("../db");

const ACCESS_EXPIRES_IN = process.env.ACCESS_TOKEN_EXPIRES_IN || "15m";
const REFRESH_TTL_DAYS = 30;

function signAccessToken(user) {
  return jwt.sign(
    { sub: user.id, username: user.username, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: ACCESS_EXPIRES_IN }
  );
}

function hashToken(raw) {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

// دروستکردنی refresh token نوێ و هەڵگرتنی نەخشەی هەشکراوی لە بنکەدراوە
// (هەرگیز دەقی پاکی refresh token لە بنکەدراوەدا هەڵناگیرێت)
async function issueRefreshToken(userId, userAgent) {
  const raw = crypto.randomBytes(48).toString("hex");
  const tokenHash = hashToken(raw);
  const expiresAt = new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000);
  const result = await pool.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, user_agent, expires_at)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [userId, tokenHash, userAgent || null, expiresAt]
  );
  return { raw, id: result.rows[0].id };
}

// rotate: کۆنەکە بەتاڵ دەکرێتەوە و نوێیەک دادەنرێت، بۆ ئاشکراکردنی دزینی تۆکن
// (ئەگەر refresh tokenـێکی بەتاڵکراو دووبارە بەکاربهێنرێت، ئەوە نیشانەی دزینە
// و هەموو سیشنەکانی ئەو بەکارهێنەرە پووچەڵ دەکرێنەوە)
async function rotateRefreshToken(rawToken) {
  const tokenHash = hashToken(rawToken);
  const existing = await pool.query(
    `SELECT rt.*, u.username, u.role FROM refresh_tokens rt
     JOIN users u ON u.id = rt.user_id
     WHERE rt.token_hash = $1`,
    [tokenHash]
  );
  const record = existing.rows[0];

  if (!record) return { error: "invalid" };

  if (record.revoked) {
    // مۆشتاق دووبارە بەکارهاتووە — واتە لەوانەیە دزراوبێت. هەموو سیشنی ئەم بەکارهێنەرە پووچەڵ بکە.
    await pool.query(`UPDATE refresh_tokens SET revoked = true WHERE user_id = $1 AND revoked = false`, [record.user_id]);
    return { error: "reuse_detected" };
  }

  if (new Date(record.expires_at) < new Date()) {
    return { error: "expired" };
  }

  const next = await issueRefreshToken(record.user_id, record.user_agent);
  await pool.query(`UPDATE refresh_tokens SET revoked = true, replaced_by = $1 WHERE id = $2`, [next.id, record.id]);

  return {
    user: { id: record.user_id, username: record.username, role: record.role },
    refreshToken: next.raw,
  };
}

async function revokeRefreshToken(rawToken) {
  const tokenHash = hashToken(rawToken);
  await pool.query(`UPDATE refresh_tokens SET revoked = true WHERE token_hash = $1`, [tokenHash]);
}

async function revokeAllUserTokens(userId) {
  await pool.query(`UPDATE refresh_tokens SET revoked = true WHERE user_id = $1 AND revoked = false`, [userId]);
}

module.exports = {
  signAccessToken,
  issueRefreshToken,
  rotateRefreshToken,
  revokeRefreshToken,
  revokeAllUserTokens,
};
