const { pool } = require("../db");

let io = null;
function attachIo(ioInstance) {
  io = ioInstance;
}

// ناردنی ئاگادارکردنەوە: پاشەکەوت لە بنکەدراوە (بۆ ئەوەی دواتریش ببینرێت)
// + ناردنی زیندوو بە Socket.IO ئەگەر بەکارهێنەرەکە پەیوەستە
async function notifyUser(userId, { type, message, entityId }) {
  const result = await pool.query(
    `INSERT INTO notifications (user_id, type, message, entity_id)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [userId, type, message, entityId ? String(entityId) : null]
  );
  const notification = result.rows[0];
  if (io) {
    io.to(`user:${userId}`).emit("notification", notification);
  }
  return notification;
}

async function notifyAllAdmins({ type, message, entityId }) {
  const admins = await pool.query(`SELECT id FROM users WHERE role = 'admin'`);
  await Promise.all(admins.rows.map((a) => notifyUser(a.id, { type, message, entityId })));
}

module.exports = { attachIo, notifyUser, notifyAllAdmins };
