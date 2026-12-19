"use strict";

const core = require("../../static/ai-dialer-demo/dialer-core");
const {
  encryptToken,
  decryptToken,
  gatherTwiml,
  sayHangupTwiml,
} = require("../../lib/ai-dialer/twilio-session");
const { sendText, getOrigin } = require("../../lib/ai-dialer/server");

function tokenFromRequest(req) {
  const url = new URL(req.url || "/", "http://local");
  return url.searchParams.get("token") || "";
}

module.exports = async function handler(req, res) {
  let language = "es";
  try {
    const payload = decryptToken(tokenFromRequest(req));
    language = core.langKey(payload.language);
    const greeting = core.initialGreeting(language);
    const token = encryptToken(payload);
    const actionUrl = getOrigin(req) + "/api/ai-dialer/twilio-turn?token=" + encodeURIComponent(token);
    const fallback = language === "es"
      ? "No alcancé a escucharte. ¡Que tengas buen día!"
      : "I didn't catch that. Have a wonderful day!";
    sendText(res, 200, gatherTwiml(language, actionUrl, greeting, fallback), "text/xml; charset=utf-8");
  } catch (err) {
    const message = language === "es"
      ? "No pude iniciar la llamada de demostración. Revisá la configuración del demo y volvé a intentar."
      : "I could not start the demo call. Check the demo configuration and try again.";
    sendText(res, 200, sayHangupTwiml(language, message), "text/xml; charset=utf-8");
  }
};
