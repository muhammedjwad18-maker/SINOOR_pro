require("dotenv").config();
const http = require("http");
const jwt = require("jsonwebtoken");
const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const { Server } = require("socket.io");

const authRoutes = require("./routes/auth.routes");
const reportsRoutes = require("./routes/reports.routes");
const leaderboardRoutes = require("./routes/leaderboard.routes");
const adminRoutes = require("./routes/admin.routes");
const notificationsRoutes = require("./routes/notifications.routes");
const scopeRoutes = require("./routes/scope.routes");
const { attachIo } = require("./utils/notify");

const REQUIRED_ENV = ["DATABASE_URL", "JWT_SECRET"];
for (const key of REQUIRED_ENV) {
  if (!process.env[key]) {
    console.error(`Missing required env var: ${key}. Copy .env.example to .env and fill it in.`);
    process.exit(1);
  }
}
if (process.env.JWT_SECRET.length < 32) {
  console.error("JWT_SECRET زۆر کورتە. بەلایەنی کەمەوە ٣٢ پیت پێویستە. run: openssl rand -hex 64");
  process.exit(1);
}

const app = express();

app.use(helmet());
app.use(express.json({ limit: "100kb" }));

const allowedOrigins = (process.env.CORS_ORIGIN || "").split(",").map((s) => s.trim()).filter(Boolean);
app.use(
  cors({
    origin: allowedOrigins.length ? allowedOrigins : false,
    credentials: false,
  })
);

app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
  })
);

app.get("/api/health", (req, res) => res.json({ ok: true }));

app.use("/api/auth", authRoutes);
app.use("/api/reports", reportsRoutes);
app.use("/api/leaderboard", leaderboardRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/notifications", notificationsRoutes);
app.use("/api/scope", scopeRoutes);

app.use((req, res) => res.status(404).json({ error: "نەدۆزرایەوە" }));

app.use((err, req, res, next) => {
  console.error("Unhandled error:", err);
  res.status(500).json({ error: "هەڵەیەکی سێرڤەر ڕوویدا" });
});

// ===================== Socket.IO — ئاگادارکردنەوەی ڕاستەوخۆ =====================
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: allowedOrigins.length ? allowedOrigins : false },
});

// دڵنیابوونەوە لە JWT پێش ڕێگەدان بە پەیوەندی — کەس ناتوانێت خۆی بکات بە
// بەکارهێنەرێکی تر بۆ گوێگرتن لە ئاگادارکردنەوەکانی
io.use((socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error("unauthorized"));
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    socket.userId = payload.sub;
    next();
  } catch (err) {
    next(new Error("unauthorized"));
  }
});

io.on("connection", (socket) => {
  socket.join(`user:${socket.userId}`);
});

attachIo(io);

const port = process.env.PORT || 4000;
server.listen(port, () => {
  console.log(`SINOOR API + WebSocket listening on port ${port}`);
});
