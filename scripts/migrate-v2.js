require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { Pool } = require("pg");

async function main() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : false,
  });
  const sql = fs.readFileSync(path.join(__dirname, "..", "schema_v2.sql"), "utf8");
  await pool.query(sql);
  console.log("✓ Schema v2 applied successfully");
  await pool.end();
}

main().catch((err) => {
  console.error("Migration v2 failed:", err);
  process.exit(1);
});
