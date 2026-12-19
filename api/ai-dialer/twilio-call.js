"use strict";

const core = require("../../static/ai-dialer-demo/dialer-core");
const { encryptToken } = require("../../lib/ai-dialer/twilio-session");
const {
  sendJson,
  readJson,
  getOrigin,
  cleanString,
  cleanLlmConfig,
  validatePublicHttpUrl,
  callJson,
} = require("../../lib/ai-dialer/server");

const E164 = /^\+[1-9]\d{5,14}$/;

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "Use POST" });
    return;
  }
  try {
    const body = await readJson(req);
    const twilio = body.twilio || {};
    const accountSid = cleanString(twilio.accountSid, 64).trim();
    const authToken = cleanString(twilio.authToken, 128).trim();
    const fromNumber = cleanString(twilio.fromNumber, 32).trim();
    const toNumber = cleanString(twilio.toNumber, 32).trim();
    if (!/^AC[0-9a-fA-F]{32}$/.test(accountSid)) {
      sendJson(res, 400, { ok: false, error: "Twilio Account SID must look like AC followed by 32 hex characters" });
      return;
    }
    if (!authToken) {
      sendJson(res, 400, { ok: false, error: "Twilio Auth Token is required" });
      return;
    }
    if (!E164.test(fromNumber) || !E164.test(toNumber)) {
      sendJson(res, 400, { ok: false, error: "From and To phone numbers must use E.164 format, e.g. +15550100123" });
      return;
    }

    const language = core.langKey(body.language);
    const llm = cleanLlmConfig(body.llm);
    if (llm.mode === "openai-compatible") {
      if (!llm.baseUrl || !llm.model) {
        sendJson(res, 400, { ok: false, error: "OpenAI-compatible mode needs a base URL and model for the Twilio call" });
        return;
      }
      await validatePublicHttpUrl(llm.baseUrl);
    }

    const payload = {
      v: 1,
      language: language,
      state: core.newState(language),
      llm: llm,
      exp: Date.now() + 60 * 60 * 1000,
    };
    const token = encryptToken(payload);
    const origin = getOrigin(req);
    const voiceUrl = origin + "/api/ai-dialer/twilio-voice?token=" + encodeURIComponent(token);

    const form = new URLSearchParams();
    form.set("To", toNumber);
    form.set("From", fromNumber);
    form.set("Url", voiceUrl);
    form.set("Method", "POST");
    form.set("Timeout", "25");
    const credentials = Buffer.from(accountSid + ":" + authToken, "utf8").toString("base64");
    const twilioUrl = "https://api.twilio.com/2010-04-01/Accounts/" + encodeURIComponent(accountSid) + "/Calls.json";
    const tw = await callJson(twilioUrl, {
      method: "POST",
      headers: {
        "Authorization": "Basic " + credentials,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
    }, 20000);
    if (!tw.ok) {
      const message = tw.json && tw.json.message ? String(tw.json.message).slice(0, 240) : "Twilio rejected the call request";
      const code = tw.json && tw.json.code ? " (" + tw.json.code + ")" : "";
      sendJson(res, 502, { ok: false, error: "Twilio API error" + code + ": " + message });
      return;
    }
    sendJson(res, 200, {
      ok: true,
      callSid: tw.json && tw.json.sid ? tw.json.sid : null,
      status: tw.json && tw.json.status ? tw.json.status : "queued",
      to: toNumber,
      from: fromNumber,
      language: language,
    });
  } catch (err) {
    const status = err && err.code === "DIALER_DEMO_SECRET_MISSING" ? 503 : 400;
    sendJson(res, status, { ok: false, error: err && err.message ? err.message : "Twilio call could not be started" });
  }
};
