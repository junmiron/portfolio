"use strict";

const core = require("../../static/ai-dialer-demo/dialer-core");
const {
  sendText,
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
    const apiKey = cleanString(body.apiKey, 500).trim();
    if (!apiKey) {
      sendJson(res, 400, { ok: false, error: "OpenAI API key is required for Realtime" });
      return;
    }
    const sdp = typeof body.sdp === "string" ? body.sdp : "";
    if (!sdp || sdp.length > 200000) {
      sendJson(res, 400, { ok: false, error: "SDP offer is required" });
      return;
    }
    const endpoint = cleanString(body.endpointUrl, 500).trim() || "https://api.openai.com/v1/realtime";
    await validatePublicHttpUrl(endpoint);
    const model = cleanString(body.model, 200).trim() || "gpt-4o-realtime-preview";
    const answerSdp = await core.requestRealtimeAnswer(
      { endpointUrl: endpoint, apiKey: apiKey, model: model, timeoutMs: 30000 },
      sdp
    );
    sendText(res, 200, answerSdp, "application/sdp");
  } catch (err) {
    const message = err && err.message ? err.message : "Realtime session failed";
    sendJson(res, 502, { ok: false, error: message });
  }
};
