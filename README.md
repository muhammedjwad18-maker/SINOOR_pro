# SINOOR API — باکئێندی ڕاستەقینە (وەشانی ٢)

باکئێندێکی Node.js/Express + PostgreSQL بۆ پلاتفۆرمی SINOOR، لەگەڵ:

**بنەڕەتی:**
- چوونەژوورەوەی ڕاستەقینە (bcrypt بۆ وشەی نهێنی)
- سنووردانەری داواکاری (rate limiting) دژی هێرشی هێزی کارگیراو
- Helmet بۆ سەرپەڕی HTTP پارێزراو، CORS دیاریکراو
- ڕۆڵی ئەدمین بۆ پێداچوونەوە و پەسەندکردنی ڕاپۆرت (خاڵ و پاداشت لای سێرڤەرەوە دادەنرێت، نەک لای کلایەنت)

**نوێی وەشانی ٢:**
- **JWT access/refresh rotation**: access token ١٥ خولەکی کورتخایەن، refresh token ٣٠ ڕۆژی هەشکراو لە بنکەدراوە. ئەگەر refresh token‌ێکی بەکارهاتوو دووبارە بەکاربهێنرێت (نیشانەی دزین)، هەموو سیشنەکانی ئەو بەکارهێنەرە خۆکار پووچەڵ دەکرێنەوە.
- **2FA (TOTP)**: چالاککردنی پشتڕاستکردنەوەی دوو هەنگاوی بە هەر ئەپی Authenticator (Google Authenticator, Authy, ...)
- **ئاگادارکردنەوەی ڕاستەوخۆ (WebSocket/Socket.IO)**: توێژەر و ئەدمین کاتی خۆی ئاگادار دەبنەوە بەبێ ڕیفرێشکردنی لاپەڕە
- **دۆزینەوەی ڕاپۆرتی دووبارە**: بەکارهێنانی pg_trgm بۆ هاوشێوەیی نێوان ناونیشانەکان لەسەر هەمان ئامانج
- **گفتوگۆی ڕاپۆرت (comments)**: توێژەر و ئەدمین دەتوانن لەسەر هەر ڕاپۆرتێک گفتوگۆ بکەن
- **لۆگی چاودێری (audit log)**: هەموو کردارێکی ئەدمین تۆمار دەکرێت — کێ، چی، کەی
- **داشبۆردی ئاماری ئەدمین**: دابەشبوونی توندی، هێڵکاری ڕۆژانە، پێشەنگی توێژەران، مامناوەندی کاتی چارەسەرکردن
- **دەرهێنانی CSV**: هەموو ڕاپۆرتەکان بە فایلی CSV دابگرە
- **بەڕێوەبردنی مەیدانی بەرنامە (scope)**: ئەدمین دەتوانێت مەیدانی in-scope/out-of-scope لە بنکەدراوەوە بەڕێوە ببات (نەک هاردکۆدکراو)

## ١. دامەزراندنی خێرا (لۆکاڵ)

```bash
cd sinoor-backend
cp .env.example .env      # دواتر .env دەستکاری بکە
npm install
npm run migrate           # schema.sql ڕادەکات (خشتەی سەرەکی)
npm run migrate:v2        # schema_v2.sql ڕادەکات (2FA, refresh tokens, comments, audit log, ...)
npm run create-admin -- admin admin@example.com "PasswordSuperNhênî123"
npm run dev
```

سێرڤەرەکە لەسەر http://localhost:4000 هەڵدەستێت. تاقی بکەرەوە: `curl http://localhost:4000/api/health`

## ٢. هەڵبژاردنی بنکەدراوە/هۆست

**ڕێگای سادە — Supabase (پێشنیارکراو):**
1. پرۆژەیەکی نوێ لە supabase.com دروست بکە
2. Project Settings → Database → Connection string وەربگرە، بیخە ناو `DATABASE_URL`
3. `DATABASE_SSL=true` دابنێ
4. `npm run migrate` ڕایبگرە

**ڕێگای VPS/سێرڤەری خۆت:**
1. PostgreSQL دابمەزرێنە (`apt install postgresql`)
2. بنکەدراوەیەک و بەکارهێنەرێک دروست بکە
3. `DATABASE_URL` بە پەیوەندییەکەی خۆت پڕبکەرەوە
4. Node.js (v18+‎) و PM2 یان systemd بۆ ڕاگرتنی پرۆسەکە بەکاربهێنە
5. Nginx وەک reverse proxy لەگەڵ HTTPS (Let's Encrypt) دابنێ

## ٣. گرێدانی فرۆنتێندەکە

فرۆنتێندی سینوور (لە فۆڵدەری `sinoor-frontend/`) پڕۆژەیەکی تەواوی Vite + Reactە کە پێشتر گرێدراوە بەم API‌ەوە:

```bash
cd sinoor-frontend
cp .env.example .env      # VITE_API_URL بگۆڕە بۆ ناونیشانی ڕاستەقینەی API‌ەکەت
npm install
npm run dev                # بۆ ڕاگرتنی وردکاری، لەسەر http://localhost:5173
npm run build               # بۆ production build (فۆڵدەری dist/)
```

فرۆنتێندەکە خۆکار ئەم شتانە دەکات:
- refresh کردنی access token هەر ١٢ خولەک (پێش بەسەرچوونی ١٥ خولەکی)
- دووبارە هەوڵدان بە refresh ئەگەر داواکارییەک بە 401 وەڵامی بێتەوە
- پەیوەندی Socket.IO بۆ ئاگادارکردنەوەی ڕاستەوخۆ، دووبارە پەیوەست دەبێت هەرکات تۆکن نوێ بێت

## ٤. خاڵە پارێزراوییەکانی گرنگ پێش کردنەوەی گشتی

- [ ] `JWT_SECRET`ـی خۆت بگۆڕە (`openssl rand -hex 64`) — بەرگی نموونەکە بەکار مەهێنە
- [ ] `.env` هەرگیز مەخەرە ناو git (لە `.gitignore`دایە)
- [ ] `CORS_ORIGIN` تەنها دۆمەینی ڕاستەقینەی فرۆنتێندەکەت بێت، نەک `*`
- [ ] HTTPS تەنها — هەرگیز HTTP بۆ production
- [ ] وشەی نهێنی ئەدمین بەهێز بێت و لەگەڵ کەس هاوبەش مەکە
- [ ] backupی خۆکاری بنکەدراوە ڕێکبخە (Supabase خۆی ئەمە دەکات)
- [ ] پێش دانانی ئەم پلاتفۆرمە بۆ بەکارهێنانی ڕاستەقینە، پێشنیار دەکرێت پسپۆڕێکی سیکیوریتی پێداچوونەوەی تەواوی کۆدەکە بکات — لەبەر ئەوەی خۆی پلاتفۆرمێکی سیکیوریتییە، ئاستی پارێزراویی خۆی زۆر گرنگە.

## ٥. Endpointـەکان

| Method | Path | پێویستی چوونەژوورەوە |
|---|---|---|
| POST | /api/auth/signup | نەخێر |
| POST | /api/auth/login | نەخێر (وەڵام: `{requires2fa:true, pendingToken}` ئەگەر 2FA چالاک بێت) |
| POST | /api/auth/login/2fa | نەخێر (پێویستی بە pendingToken هەیە) |
| POST | /api/auth/refresh | نەخێر (پێویستی بە refreshToken هەیە) |
| POST | /api/auth/logout | نەخێر |
| GET | /api/auth/me | بەڵێ |
| POST | /api/auth/2fa/setup | بەڵێ |
| POST | /api/auth/2fa/verify | بەڵێ |
| POST | /api/auth/2fa/disable | بەڵێ |
| POST | /api/reports | بەڵێ |
| GET | /api/reports/mine | بەڵێ |
| GET | /api/reports/:id/comments | بەڵێ (خاوەن یان ئەدمین) |
| POST | /api/reports/:id/comments | بەڵێ (خاوەن یان ئەدمین) |
| GET | /api/leaderboard | نەخێر |
| GET | /api/scope | نەخێر |
| POST /DELETE | /api/scope | بەڵێ (ئەدمین) |
| GET | /api/notifications | بەڵێ |
| PATCH | /api/notifications/:id/read | بەڵێ |
| GET | /api/admin/reports | بەڵێ (ئەدمین) |
| PATCH | /api/admin/reports/:id/status | بەڵێ (ئەدمین) |
| GET | /api/admin/reports/export.csv | بەڵێ (ئەدمین) |
| GET | /api/admin/analytics/* | بەڵێ (ئەدمین) — severity, timeline, top-researchers, resolution-time, summary |
| GET | /api/admin/audit-log | بەڵێ (ئەدمین) |
| WebSocket | Socket.IO (auth: `{token: accessToken}`) | بەڵێ |
