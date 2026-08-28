const express = require("express");
const crypto = require("crypto");
const { pool } = require("../db");
const { requireAuth } = require("../middleware/auth");
const { validateReport } = require("../utils/validators");
const { isValidSeverity } = require("../utils/severity");
const { notifyAllAdmins } = require("../utils/notify");
const { logAudit } = require("../utils/audit");

const router = express.Router();
const DUPLICATE_SIMILARITY_THRESHOLD = 0.35;

function genTicketId() {
  const year = new Date().getFullYear();
  const n = crypto.randomInt(1000, 9999);
  return `SNR-${year}-${n}`;
}

// دروستکردنی ڕاپۆرتی نوێ — لەگەڵ دۆزینەوەی خۆکاری ڕاپۆرتی هاوشێوە (duplicate)
router.post("/", requireAuth, async (req, res) => {
  const { title, target, severity, description, steps } = req.body;

  if (!isValidSeverity(severity)) {
    return res.status(400).json({ error: "ئاستی توندی نادروستە" });
  }
  const errors = validateReport({ title, target, severity, description });
  if (errors.length) return res.status(400).json({ error: errors[0], errors });

  try {
    // پشکنینی هاوشێوەیی لەگەڵ ڕاپۆرتی ئەم ئامانجەی پێشوو کە هێشتا ڕەتنەکراونەتەوە
    const dupCheck = await pool.query(
      `SELECT ticket_id, title, similarity(title, $1) AS sim
       FROM reports
       WHERE target = $2 AND status != 'rejected'
         AND similarity(title, $1) > $3
       ORDER BY sim DESC LIMIT 5`,
      [title.trim(), target.trim(), DUPLICATE_SIMILARITY_THRESHOLD]
    );

    const ticketId = genTicketId();
    const result = await pool.query(
      `INSERT INTO reports (ticket_id, user_id, title, target, severity, description, steps)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [ticketId, req.user.id, title.trim(), target.trim(), severity, description.trim(), (steps || "").trim()]
    );

    await notifyAllAdmins({
      type: "new_report",
      message: `ڕاپۆرتی نوێ لە ${req.user.username}: ${title.trim()}`,
      entityId: result.rows[0].id,
    });
    await logAudit({ actor: req.user, action: "report_submitted", entityType: "report", entityId: result.rows[0].id, after: result.rows[0] });

    res.status(201).json({
      report: result.rows[0],
      possibleDuplicates: dupCheck.rows.map((r) => ({ ticketId: r.ticket_id, title: r.title, similarity: Number(r.sim.toFixed(2)) })),
    });
  } catch (err) {
    console.error("create report error", err);
    res.status(500).json({ error: "نەتوانرا ڕاپۆرت تۆمار بکرێت" });
  }
});

router.get("/mine", requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, ticket_id, title, target, severity, description, steps,
              status, reward_iqd, points, admin_note, created_at, updated_at
       FROM reports WHERE user_id = $1 ORDER BY created_at DESC`,
      [req.user.id]
    );
    res.json(result.rows);
  } catch (err) {
    console.error("list reports error", err);
    res.status(500).json({ error: "نەتوانرا ڕاپۆرتەکان بهێنرێن" });
  }
});

// دڵنیابوونەوە کە بەکارهێنەرەکە خاوەنی ئەم ڕاپۆرتەیە یان ئەدمینە
async function canAccessReport(userId, role, reportId) {
  if (role === "admin") return true;
  const r = await pool.query("SELECT user_id FROM reports WHERE id = $1", [reportId]);
  return r.rows[0]?.user_id === userId;
}

// ===================== گفتوگۆ (comments) لەسەر ڕاپۆرتێک =====================

router.get("/:id/comments", requireAuth, async (req, res) => {
  const { id } = req.params;
  try {
    if (!(await canAccessReport(req.user.id, req.user.role, id))) {
      return res.status(403).json({ error: "ڕێگەت پێنەدراوە" });
    }
    const result = await pool.query(
      "SELECT id, author_name, author_role, body, created_at FROM report_comments WHERE report_id = $1 ORDER BY created_at ASC",
      [id]
    );
    res.json(result.rows);
  } catch (err) {
    console.error("list comments error", err);
    res.status(500).json({ error: "نەتوانرا گفتوگۆکان بهێنرێن" });
  }
});

router.post("/:id/comments", requireAuth, async (req, res) => {
  const { id } = req.params;
  const body = String(req.body.body || "").trim();
  if (!body) return res.status(400).json({ error: "نووسینی بۆچوون بەتاڵە" });
  if (body.length > 2000) return res.status(400).json({ error: "زۆر درێژە (زۆرترین ٢٠٠٠ پیت)" });

  try {
    if (!(await canAccessReport(req.user.id, req.user.role, id))) {
      return res.status(403).json({ error: "ڕێگەت پێنەدراوە" });
    }
    const report = await pool.query("SELECT user_id, ticket_id FROM reports WHERE id = $1", [id]);
    if (!report.rows[0]) return res.status(404).json({ error: "ڕاپۆرت نەدۆزرایەوە" });

    const result = await pool.query(
      `INSERT INTO report_comments (report_id, author_id, author_name, author_role, body)
       VALUES ($1, $2, $3, $4, $5) RETURNING id, author_name, author_role, body, created_at`,
      [id, req.user.id, req.user.username, req.user.role, body]
    );

    // ئاگادارکردنەوەی لای بەرامبەر: ئەگەر ئەدمین نووسی، توێژەرەکە ئاگادار بکەرەوە
    if (req.user.role === "admin" && report.rows[0].user_id) {
      const { notifyUser } = require("../utils/notify");
      await notifyUser(report.rows[0].user_id, {
        type: "new_comment",
        message: `ئەدمین بۆچوونێکی زیادکرد لەسەر ${report.rows[0].ticket_id}`,
        entityId: id,
      });
    }

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error("add comment error", err);
    res.status(500).json({ error: "نەتوانرا بۆچوون زیاد بکرێت" });
  }
});

module.exports = router;
