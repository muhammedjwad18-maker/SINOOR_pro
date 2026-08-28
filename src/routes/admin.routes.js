const express = require("express");
const { pool } = require("../db");
const { requireAuth, requireAdmin } = require("../middleware/auth");
const { SEVERITY, isValidStatus } = require("../utils/severity");
const { notifyUser } = require("../utils/notify");
const { logAudit } = require("../utils/audit");
const { toCsv } = require("../utils/csv");

const router = express.Router();
router.use(requireAuth, requireAdmin);

// ===================== ڕاپۆرتەکان =====================

router.get("/reports", async (req, res) => {
  const { status } = req.query;
  try {
    const params = [];
    let query = `SELECT r.*, u.username FROM reports r JOIN users u ON u.id = r.user_id`;
    if (status && isValidStatus(status)) {
      params.push(status);
      query += ` WHERE r.status = $1`;
    }
    query += ` ORDER BY r.created_at DESC`;
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error("admin list reports error", err);
    res.status(500).json({ error: "نەتوانرا ڕاپۆرتەکان بهێنرێن" });
  }
});

router.patch("/reports/:id/status", async (req, res) => {
  const { id } = req.params;
  const { status, rewardIqd, adminNote } = req.body;

  if (!isValidStatus(status)) {
    return res.status(400).json({ error: "دۆخی نادروست" });
  }

  try {
    const existing = await pool.query("SELECT * FROM reports WHERE id = $1", [id]);
    const report = existing.rows[0];
    if (!report) return res.status(404).json({ error: "ڕاپۆرت نەدۆزرایەوە" });

    const sev = SEVERITY[report.severity];
    let points = report.points;
    let reward = report.reward_iqd;

    if (status === "accepted" || status === "resolved") {
      points = sev.points;
      const proposed = Number.isFinite(Number(rewardIqd)) ? Number(rewardIqd) : sev.maxReward;
      reward = Math.min(Math.max(proposed, sev.minReward), sev.maxReward || 0);
    } else if (status === "rejected") {
      points = 0;
      reward = 0;
    }

    const result = await pool.query(
      `UPDATE reports
       SET status = $1, points = $2, reward_iqd = $3, admin_note = COALESCE($4, admin_note)
       WHERE id = $5
       RETURNING *`,
      [status, points, reward, adminNote || null, id]
    );
    const updated = result.rows[0];

    await logAudit({
      actor: req.user,
      action: "report_status_changed",
      entityType: "report",
      entityId: id,
      before: report,
      after: updated,
      ip: req.ip,
    });

    await notifyUser(report.user_id, {
      type: "status_changed",
      message: `دۆخی ڕاپۆرتی ${report.ticket_id} گۆڕا بۆ "${status}"${reward ? ` — پاداشت: ${reward.toLocaleString()} د.ع` : ""}`,
      entityId: id,
    });

    res.json(updated);
  } catch (err) {
    console.error("admin update status error", err);
    res.status(500).json({ error: "نەتوانرا دۆخ نوێ بکرێتەوە" });
  }
});

router.get("/reports/export.csv", async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT r.ticket_id, u.username, r.title, r.target, r.severity, r.status,
              r.reward_iqd, r.points, r.created_at, r.updated_at
       FROM reports r JOIN users u ON u.id = r.user_id
       ORDER BY r.created_at DESC`
    );
    const csv = toCsv(result.rows);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="sinoor-reports-${Date.now()}.csv"`);
    res.send(csv);
  } catch (err) {
    console.error("export csv error", err);
    res.status(500).json({ error: "نەتوانرا ناردنی csv بکرێت" });
  }
});

// ===================== ئامار (analytics) =====================

router.get("/analytics/severity", async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT severity, COUNT(*)::INT AS count FROM reports GROUP BY severity`
    );
    res.json(result.rows);
  } catch (err) {
    console.error("analytics severity error", err);
    res.status(500).json({ error: "نەتوانرا ئامار بهێنرێت" });
  }
});

router.get("/analytics/timeline", async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day, COUNT(*)::INT AS count
       FROM reports
       WHERE created_at > now() - interval '30 days'
       GROUP BY day ORDER BY day`
    );
    res.json(result.rows);
  } catch (err) {
    console.error("analytics timeline error", err);
    res.status(500).json({ error: "نەتوانرا ئامار بهێنرێت" });
  }
});

router.get("/analytics/top-researchers", async (req, res) => {
  try {
    const result = await pool.query(`SELECT username, points, report_count FROM leaderboard ORDER BY points DESC LIMIT 10`);
    res.json(result.rows);
  } catch (err) {
    console.error("analytics top researchers error", err);
    res.status(500).json({ error: "نەتوانرا ئامار بهێنرێت" });
  }
});

router.get("/analytics/resolution-time", async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT ROUND(AVG(EXTRACT(EPOCH FROM (updated_at - created_at)) / 3600)::NUMERIC, 1) AS avg_hours
       FROM reports WHERE status IN ('accepted', 'resolved')`
    );
    res.json({ avgHours: result.rows[0]?.avg_hours || null });
  } catch (err) {
    console.error("analytics resolution time error", err);
    res.status(500).json({ error: "نەتوانرا ئامار بهێنرێت" });
  }
});

router.get("/analytics/summary", async (req, res) => {
  try {
    const [totals, statuses] = await Promise.all([
      pool.query(`SELECT COUNT(*)::INT AS total, COALESCE(SUM(reward_iqd),0)::INT AS paid FROM reports WHERE status IN ('accepted','resolved')`),
      pool.query(`SELECT status, COUNT(*)::INT AS count FROM reports GROUP BY status`),
    ]);
    res.json({ ...totals.rows[0], byStatus: statuses.rows });
  } catch (err) {
    console.error("analytics summary error", err);
    res.status(500).json({ error: "نەتوانرا ئامار بهێنرێت" });
  }
});

// ===================== Audit log =====================

router.get("/audit-log", async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, actor_name, action, entity_type, entity_id, before_data, after_data, created_at
       FROM audit_log ORDER BY created_at DESC LIMIT 200`
    );
    res.json(result.rows);
  } catch (err) {
    console.error("audit log error", err);
    res.status(500).json({ error: "نەتوانرا لۆگ بهێنرێت" });
  }
});

module.exports = router;
