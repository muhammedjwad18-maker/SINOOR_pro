const USERNAME_RE = /^[a-z0-9_]{3,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateSignup({ username, email, password }) {
  const errors = [];
  if (!username || !USERNAME_RE.test(String(username).toLowerCase())) {
    errors.push("ناوی بەکارهێنەر دەبێت ٣-٢٠ پیت بێت، تەنها a-z, 0-9, _");
  }
  if (!email || !EMAIL_RE.test(String(email))) {
    errors.push("ئیمەیل نادروستە");
  }
  if (!password || String(password).length < 10) {
    errors.push("وشەی نهێنی دەبێت لانیکەم ١٠ پیت بێت");
  }
  return errors;
}

function validateReport({ title, target, severity, description }) {
  const errors = [];
  if (!title || String(title).trim().length < 5) errors.push("ناونیشان زۆر کورتە");
  if (!target || String(target).trim().length < 3) errors.push("ئامانج پێویستە");
  if (!description || String(description).trim().length < 20) errors.push("وەسف پێویستە لانیکەم ٢٠ پیت بێت");
  return errors;
}

module.exports = { validateSignup, validateReport, USERNAME_RE, EMAIL_RE };
