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
    const text = cleanString(body.text, 2000).trim();
    if (!text) {
      sendJson(res, 400, { ok: false, error: "text is required" });
      return;
    }
    const cfg = body.config || {};
    await validatePublicHttpUrl(cfg.endpointUrl);
    const kind = cfg.kind === "openai" ? "openai" : "kokoro";
    const result = await core.synthesizeSpeech(
      {
        endpointUrl: cleanString(cfg.endpointUrl, 500).trim(),
        model: cleanString(cfg.model, 200).trim(),
        voice: cleanString(cfg.voice, 100).trim(),
        apiKey: cleanString(cfg.apiKey, 500).trim(),
        kind: kind,
        responseFormat: cleanString(cfg.responseFormat, 20).trim(),
        sampleRate: Number(cfg.sampleRate) || 24000,
        timeoutMs: 60000,
      },
      text,
      core.langKey(body.language)
    );
    const audioBase64 = Buffer.from(result.audio).toString("base64");
    sendJson(res, 200, {
      ok: true,
      audioBase64: audioBase64,
      contentType: result.contentType,
      format: result.format,
      kind: result.kind,
      sampleRate: result.sampleRate,
    });
  } catch (err) {
    sendJson(res, 502, { ok: false, error: err && err.message ? err.message : "Speech synthesis failed" });
  }
};
