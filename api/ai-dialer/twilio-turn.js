"use strict";

const core = require("../../static/ai-dialer-demo/dialer-core");
const {
  encryptToken,
  decryptToken,
  gatherTwiml,
  sayHangupTwiml,
} = require("../../lib/ai-dialer/twilio-session");
const {
  sendText,
  readForm,
  getOrigin,
  cleanString,
} = require("../../lib/ai-dialer/server");

function tokenFromRequest(req) {
  const url = new URL(req.url || "/", "http://local");
  return url.searchParams.get("token") || "";
}

module.exports = async function handler(req, res) {
  let language = "es";
  try {
    const payload = decryptToken(tokenFromRequest(req));
    language = core.langKey(payload.language);
    const form = req.method === "POST" ? await readForm(req) : {};
    const speech = cleanString(form.SpeechResult || form.UnstableSpeechResult || "", 2000).trim();
    const origin = getOrigin(req);

    if (!speech) {
      payload.exp = Date.now() + 60 * 60 * 1000;
      const token = encryptToken(payload);
      const actionUrl = origin + "/api/ai-dialer/twilio-turn?token=" + encodeURIComponent(token);
      const prompt = core.CANONICAL_RESPONSES[language].clarification;
      const fallback = language === "es" ? "No alcancé a escucharte. ¡Que tengas buen día!" : "I didn't catch that. Have a wonderful day!";
      sendText(res, 200, gatherTwiml(language, actionUrl, prompt, fallback), "text/xml; charset=utf-8");
      return;
    }

    const result = await core.runTurn(payload.state, speech, payload.llm || { mode: "offline" });
    if (result.isTerminal) {
      sendText(res, 200, sayHangupTwiml(language, result.response), "text/xml; charset=utf-8");
      return;
    }
    payload.state = result.state;
    payload.exp = Date.now() + 60 * 60 * 1000;
    const nextToken = encryptToken(payload);
    const nextUrl = origin + "/api/ai-dialer/twilio-turn?token=" + encodeURIComponent(nextToken);
    const fallback = language === "es" ? "No alcancé a escucharte. ¡Que tengas buen día!" : "I didn't catch that. Have a wonderful day!";
    sendText(res, 200, gatherTwiml(language, nextUrl, result.response, fallback), "text/xml; charset=utf-8");
  } catch (err) {
    const message = language === "es"
      ? "Hubo un problema con la sesión del demo. Podés cortar y volver a intentar."
      : "There was a problem with the demo session. You can hang up and try again.";
    sendText(res, 200, sayHangupTwiml(language, message), "text/xml; charset=utf-8");
  }
};
