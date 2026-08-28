const { authenticator } = require("otplib");
const QRCode = require("qrcode");

authenticator.options = { window: 1 }; // ڕێگە بە ١ هەنگاوی کاتی جێبەجێ نەبوون (٣٠چ)، دژی سکیوی کاتژمێر

function generateSecret() {
  return authenticator.generateSecret();
}

function verifyToken(secret, token) {
  try {
    return authenticator.verify({ token: String(token), secret });
  } catch {
    return false;
  }
}

async function generateQrCodeDataUrl(username, secret) {
  const otpauth = authenticator.keyuri(username, "SINOOR", secret);
  return QRCode.toDataURL(otpauth);
}

module.exports = { generateSecret, verifyToken, generateQrCodeDataUrl };
