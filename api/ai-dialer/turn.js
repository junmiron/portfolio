"use strict";

const core = require("../../static/ai-dialer-demo/dialer-core");
const {
  sendJson,
  readJson,
  cleanString,
  cleanLlmConfig,
  validatePublicHttpUrl,
} = require("../../lib/ai-dialer/server");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "Use POST" });
    return;
  }
  try {
    const body = await readJson(req);
    const language = core.langKey(body.language);
    const userText = cleanString(body.userText, 2000).trim();
    if (!userText) {
      sendJson(res, 400, { ok: false, error: "userText is required" });
      return;
    }
    const state = body.state && typeof body.state === "object" ? body.state : core.newState(language);
    state.language = language;
    if (Array.isArray(state.history) && state.history.length > 12) {
      state.history = state.history.slice(-12);
    }
    const llm = cleanLlmConfig(body.llm);
    if (llm.mode === "openai-compatible" && llm.baseUrl) {
      await validatePublicHttpUrl(llm.baseUrl);
    }
    const result = await core.runTurn(state, userText, llm);
    sendJson(res, 200, { ok: true, result: result });
  } catch (err) {
    sendJson(res, 400, { ok: false, error: err && err.message ? err.message : "Turn failed" });
  }
};
