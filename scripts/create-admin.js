// بەکارهێنان: node scripts/create-admin.js <username> <email> <password>
require("dotenv").config();
const bcrypt = require("bcrypt");
const { Pool } = require("pg");

async function main() {
  const [username, email, password] = process.argv.slice(2);
  if (!username || !email || !password) {
    console.error("بەکارهێنان: node scripts/create-admin.js <username> <email> <password>");
    process.exit(1);
  }
  if (password.length < 12) {
    console.error("وشەی نهێنی ئەدمین دەبێت لانیکەم ١٢ پیت بێت");
    process.exit(1);
  }

  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : false,
  });

  const passwordHash = await bcrypt.hash(password, 12);
  await pool.query(
    `INSERT INTO users (username, email, password_hash, role)
     VALUES ($1, $2, $3, 'admin')
     ON CONFLICT (username) DO UPDATE SET role = 'admin', password_hash = $3`,
    [username.toLowerCase(), email.toLowerCase(), passwordHash]
  );
  console.log(`✓ Admin user "${username}" ready`);
  await pool.end();
}

main().catch((err) => {
  console.error("Failed to create admin:", err);
  process.exit(1);
});
