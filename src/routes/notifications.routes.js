const express = require("express");
const { pool } = require("../db");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();

router.get("/", requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, type, message, entity_id, read, created_at
       FROM notifications WHERE user_id = $1
       ORDER BY created_at DESC LIMIT 50`,
      [req.user.id]
    );
    res.json(result.rows);
  } catch (err) {
    console.error("list notifications error", err);
    res.status(500).json({ error: "نەتوانرا ئاگادارکردنەوەکان بهێنرێن" });
  }
});

router.patch("/:id/read", requireAuth, async (req, res) => {
  try {
    await pool.query("UPDATE notifications SET read = true WHERE id = $1 AND user_id = $2", [req.params.id, req.user.id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: "نەتوانرا نوێ بکرێتەوە" });
  }
});

router.patch("/read-all", requireAuth, async (req, res) => {
  try {
    await pool.query("UPDATE notifications SET read = true WHERE user_id = $1 AND read = false", [req.user.id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: "نەتوانرا نوێ بکرێتەوە" });
  }
});

module.exports = router;
