const express = require("express");
const { pool } = require("../db");
const { requireAuth, requireAdmin } = require("../middleware/auth");
const { logAudit } = require("../utils/audit");

const router = express.Router();

router.get("/", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT id, kind, target, description FROM program_scope ORDER BY kind, sort_order, created_at"
    );
    res.json(result.rows);
  } catch (err) {
    console.error("list scope error", err);
    res.status(500).json({ error: "نەتوانرا مەیدانی بەرنامە بهێنرێت" });
  }
});

router.post("/", requireAuth, requireAdmin, async (req, res) => {
  const { kind, target, description, sortOrder } = req.body;
  if (!["in_scope", "out_of_scope"].includes(kind) || !target?.trim()) {
    return res.status(400).json({ error: "داتای نادروست" });
  }
  try {
    const result = await pool.query(
      `INSERT INTO program_scope (kind, target, description, sort_order) VALUES ($1, $2, $3, $4) RETURNING *`,
      [kind, target.trim(), (description || "").trim(), sortOrder || 0]
    );
    await logAudit({ actor: req.user, action: "scope_added", entityType: "program_scope", entityId: result.rows[0].id, after: result.rows[0] });
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error("add scope error", err);
    res.status(500).json({ error: "نەتوانرا زیاد بکرێت" });
  }
});

router.delete("/:id", requireAuth, requireAdmin, async (req, res) => {
  try {
    const existing = await pool.query("SELECT * FROM program_scope WHERE id = $1", [req.params.id]);
    await pool.query("DELETE FROM program_scope WHERE id = $1", [req.params.id]);
    await logAudit({ actor: req.user, action: "scope_removed", entityType: "program_scope", entityId: req.params.id, before: existing.rows[0] });
    res.json({ ok: true });
  } catch (err) {
    console.error("delete scope error", err);
    res.status(500).json({ error: "نەتوانرا بسڕدرێتەوە" });
  }
});

module.exports = router;
