"use strict";

const core = require("../../static/ai-dialer-demo/dialer-core");
const {
  sendJson,
  readJson,
  cleanString,
  validatePublicHttpUrl,
} = require("../../lib/ai-dialer/server");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "Use POST" });
    return;
  }
  try {
    const body = await readJson(req);
    const audioBase64 = typeof body.audioBase64 === "string" ? body.audioBase64 : "";
    if (!audioBase64) {
      sendJson(res, 400, { ok: false, error: "audioBase64 is required" });
      return;
    }
    if (audioBase64.length > 6_000_000) {
      sendJson(res, 413, { ok: false, error: "Audio clip is too large (max ~4.5 MB)" });
      return;
    }
    const cfg = body.config || {};
    await validatePublicHttpUrl(cfg.endpointUrl);
    const audio = Buffer.from(audioBase64, "base64");
    const language = core.langKey(body.language);
    const result = await core.transcribeAudio(
      {
        endpointUrl: cleanString(cfg.endpointUrl, 500).trim(),
        model: cleanString(cfg.model, 200).trim() || "whisper-1",
        apiKey: cleanString(cfg.apiKey, 500).trim(),
        timeoutMs: 60000,
      },
      audio,
      cleanString(body.mimeType, 100) || "audio/webm",
      cleanString(body.filename, 120) || "turn.webm",
      language
    );
    sendJson(res, 200, { ok: true, text: result.text });
  } catch (err) {
    sendJson(res, 502, { ok: false, error: err && err.message ? err.message : "Transcription failed" });
  }
};
