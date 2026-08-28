const express = require("express");
const { pool } = require("../db");

const router = express.Router();

// گشتی — پێویستی بە چوونەژوورەوە نییە
router.get("/", async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT username, points, total_reward_iqd, report_count
       FROM leaderboard
       WHERE points > 0 OR report_count > 0
       ORDER BY points DESC
       LIMIT 100`
    );
    res.json(result.rows);
  } catch (err) {
    console.error("leaderboard error", err);
    res.status(500).json({ error: "نەتوانرا لیستی پێشەنگان بهێنرێت" });
  }
});

module.exports = router;
