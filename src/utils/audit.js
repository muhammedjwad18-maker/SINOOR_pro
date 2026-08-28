const { pool } = require("../db");

async function logAudit({ actor, action, entityType, entityId, before, after, ip }) {
  try {
    await pool.query(
      `INSERT INTO audit_log (actor_id, actor_name, action, entity_type, entity_id, before_data, after_data, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        actor?.id || null,
        actor?.username || "system",
        action,
        entityType,
        entityId ? String(entityId) : null,
        before ? JSON.stringify(before) : null,
        after ? JSON.stringify(after) : null,
        ip || null,
      ]
    );
  } catch (err) {
    // هەڵەی لۆگکردن نابێت داواکارییەکەی سەرەکی بشکێنێت
    console.error("audit log error", err);
  }
}

module.exports = { logAudit };
