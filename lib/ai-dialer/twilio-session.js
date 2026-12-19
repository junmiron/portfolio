"use strict";

const crypto = require("node:crypto");

function secretKey() {
  const secret = process.env.DIALER_DEMO_SECRET;
  if (!secret || secret.length < 16) {
    const err = new Error(
      "Twilio live calls need DIALER_DEMO_SECRET (16+ characters) in the Vercel project environment variables. " +
      "Add it in Vercel, redeploy, then try again."
    );
    err.code = "DIALER_DEMO_SECRET_MISSING";
    throw err;
  }
  return crypto.createHash("sha256").update(secret, "utf8").digest();
}

function encryptToken(payload) {
  const key = secretKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(payload), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ciphertext]).toString("base64url");
}

function decryptToken(token) {
  if (!token || typeof token !== "string" || token.length > 16000) {
    throw new Error("Invalid call session token");
  }
  const key = secretKey();
  let raw;
  try {
    raw = Buffer.from(token, "base64url");
  } catch (e) {
    throw new Error("Invalid call session token");
  }
  if (raw.length < 12 + 16 + 2) throw new Error("Invalid call session token");
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const ciphertext = raw.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  let plain;
  try {
    plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch (e) {
    throw new Error("Invalid or expired call session token");
  }
  const payload = JSON.parse(plain);
  if (!payload || typeof payload !== "object") throw new Error("Invalid call session payload");
  if (payload.exp && Date.now() > Number(payload.exp)) throw new Error("Call session expired");
  return payload;
}

function escapeXml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function voiceFor(language) {
  if (language === "es") return { sayLocale: "es-MX", voice: "Polly.Mia" };
  return { sayLocale: "en-US", voice: "Polly.Joanna" };
}

function gatherTwiml(language, actionUrl, promptText, fallbackText) {
  const v = voiceFor(language);
  const gatherLocale = language === "es" ? "es-MX" : "en-US";
  const escapedAction = escapeXml(actionUrl);
  const escapedPrompt = escapeXml(promptText);
  const escapedFallback = escapeXml(fallbackText || promptText);
  return "<Response>" +
    '<Gather input="speech" language="' + gatherLocale + '" speechTimeout="auto" action="' + escapedAction + '" method="POST">' +
    '<Say voice="' + v.voice + '" language="' + v.sayLocale + '">' + escapedPrompt + "</Say>" +
    "</Gather>" +
    '<Say voice="' + v.voice + '" language="' + v.sayLocale + '">' + escapedFallback + "</Say>" +
    "</Response>";
}

function sayHangupTwiml(language, text) {
  const v = voiceFor(language);
  return "<Response>" +
    '<Say voice="' + v.voice + '" language="' + v.sayLocale + '">' + escapeXml(text) + "</Say>" +
    "<Hangup/>" +
    "</Response>";
}

module.exports = {
  encryptToken: encryptToken,
  decryptToken: decryptToken,
  escapeXml: escapeXml,
  gatherTwiml: gatherTwiml,
  sayHangupTwiml: sayHangupTwiml,
};
