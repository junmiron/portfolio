"use strict";

const { sendJson } = require("../../lib/ai-dialer/server");

module.exports = async function handler(req, res) {
  sendJson(res, 200, {
    ok: true,
    service: "ai-dialer-demo",
    runtime: "vercel-node",
    twilioLiveCallsConfigured: Boolean(process.env.DIALER_DEMO_SECRET && process.env.DIALER_DEMO_SECRET.length >= 16),
  });
};
