/* SARA AI Dialer analytics core.
 *
 * Mirrors analytics/cost_tracker.py, analytics/sentiment_analyzer.py and
 * analytics/reporter.py so the portfolio demo can compute synthetic campaign
 * reports, per-call sentiment, compliance audits and CRM payloads in the browser.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.DialerAnalytics = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var RATES = {
    stt_per_minute: 0.0043,
    llm_prompt_per_1m_tokens: 0.59,
    llm_completion_per_1m_tokens: 0.79,
    tts_per_1k_chars: 0.015,
    telephony_per_minute: 0.0040,
  };

  function round(value, digits) {
    var factor = Math.pow(10, digits);
    return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
  }

  function computeCost(usage) {
    usage = usage || {};
    var sttMinutes = Number(usage.stt_audio_seconds || 0) / 60;
    var sttCost = sttMinutes * RATES.stt_per_minute;
    var promptCost = (Number(usage.llm_prompt_tokens || 0) / 1000000) * RATES.llm_prompt_per_1m_tokens;
    var completionCost = (Number(usage.llm_completion_tokens || 0) / 1000000) * RATES.llm_completion_per_1m_tokens;
    var llmCost = promptCost + completionCost;
    var ttsCost = (Number(usage.tts_character_count || 0) / 1000) * RATES.tts_per_1k_chars;
    var telephonyCost = (Number(usage.duration_seconds || 0) / 60) * RATES.telephony_per_minute;
    var total = sttCost + llmCost + ttsCost + telephonyCost;
    return {
      stt_cost_usd: round(sttCost, 6),
      llm_cost_usd: round(llmCost, 6),
      tts_cost_usd: round(ttsCost, 6),
      telephony_cost_usd: round(telephonyCost, 6),
      total_cost_usd: round(total, 6),
    };
  }

  function scoreToLabel(score) {
    if (score > 0.25) return "positive";
    if (score < -0.25) return "negative";
    return "neutral";
  }

  function normalizeText(text) {
    var lowered = String(text == null ? "" : text).toLowerCase();
    if (lowered.normalize) lowered = lowered.normalize("NFKD");
    var stripped = lowered.replace(/[\u0300-\u036f]/g, "");
    var cleaned = stripped.replace(/[^\w\s%]/g, " ");
    return cleaned.replace(/\s+/g, " ").trim();
  }

  function hasCue(normalizedText, cue) {
    var normalizedCue = normalizeText(cue);
    if (!normalizedCue) return false;
    return (" " + normalizedText + " ").indexOf(" " + normalizedCue + " ") !== -1;
  }

  function analyzeSentiment(callId, history, language) {
    history = Array.isArray(history) ? history : [];
    if (!history.length) {
      return {
        call_id: callId,
        overall_sentiment: "neutral",
        sentiment_score: 0,
        sentiment_trajectory: {
          start_sentiment: "neutral",
          mid_sentiment: "neutral",
          end_sentiment: "neutral",
          overall_score: 0,
        },
        primary_objections: [],
        compliance_passed: true,
        compliance_notes: [],
        executive_summary: "Empty call record.",
      };
    }

    var objections = [];
    var scores = [];
    var isSpanish = String(language || "").toLowerCase().indexOf("es") === 0;
    var negativeIndicators = isSpanish
      ? ["no me interesa", "no quiero", "no gracias", "negativo", "chau"]
      : ["not interested", "dont want", "don't want", "no thanks", "no"];
    var positiveIndicators = isSpanish
      ? ["sí", "si", "dale", "ok", "bueno", "quiero", "acepto"]
      : ["yes", "sure", "great", "ok", "interested", "agree"];
    var busyIndicators = isSpanish
      ? ["ocupado", "reunión", "reunion", "luego", "más tarde", "mas tarde"]
      : ["busy", "meeting", "later", "call back"];
    var discountCue = isSpanish ? "10% de descuento" : "10% discount";

    history.forEach(function (turn) {
      var userText = normalizeText(turn.user_text);
      var score = 0;
      var isNeg = negativeIndicators.some(function (cue) { return hasCue(userText, cue); }) || userText === "no";
      var isBusy = busyIndicators.some(function (cue) { return hasCue(userText, cue); });
      var isPos = positiveIndicators.some(function (cue) { return hasCue(userText, cue); }) && !isNeg;
      if (isNeg) {
        score -= 0.8;
        objections.push("Uninterested in home insurance");
      } else if (isBusy) {
        score -= 0.2;
        objections.push("Time constraint / In meeting");
      } else if (isPos) {
        score += 0.8;
      }
      scores.push(score);
    });

    var avgScore = scores.reduce(function (a, b) { return a + b; }, 0) / Math.max(scores.length, 1);
    avgScore = Math.max(-1, Math.min(1, avgScore));

    var startLabel = scores.length ? scoreToLabel(scores[0]) : "neutral";
    var midLabel = scores.length ? scoreToLabel(scores[Math.floor(scores.length / 2)]) : "neutral";
    var endLabel = scores.length ? scoreToLabel(scores[scores.length - 1]) : "neutral";

    var compliancePassed = true;
    var complianceNotes = [];
    var discountTurns = history.filter(function (t) {
      return hasCue(normalizeText(t.response), discountCue);
    });
    if (discountTurns.length > 1) {
      compliancePassed = false;
      complianceNotes.push("VIOLATION: Discount offered multiple times in one call.");
    }

    var uniqueObjections = [];
    objections.forEach(function (o) { if (uniqueObjections.indexOf(o) === -1) uniqueObjections.push(o); });
    var overallLabel = scoreToLabel(avgScore);
    var summary = "Call completed with final sentiment '" + overallLabel + "' (" + round(avgScore, 2).toFixed(2) + "). Identified " + uniqueObjections.length + " objection(s).";

    return {
      call_id: callId,
      overall_sentiment: overallLabel,
      sentiment_score: round(avgScore, 2),
      sentiment_trajectory: {
        start_sentiment: startLabel,
        mid_sentiment: midLabel,
        end_sentiment: endLabel,
        overall_score: round(avgScore, 2),
      },
      primary_objections: uniqueObjections,
      compliance_passed: compliancePassed,
      compliance_notes: complianceNotes,
      executive_summary: summary,
    };
  }

  function leadStatusFor(outcome) {
    if (["ACCEPTED", "TRANSFERRED", "ACCEPTED_TRANSFERRED", "DISCOUNT_ACCEPTED"].indexOf(outcome) !== -1) {
      return "HOT_LEAD_TRANSFERRED";
    }
    if (["EXPIRY", "CALLBACK_SCHEDULED"].indexOf(outcome) !== -1) return "CALLBACK_SCHEDULED";
    if (["BUSY", "BUSY_NO_SCHEDULE", "RETRY_LATER"].indexOf(outcome) !== -1) return "RETRY_LATER";
    if (["REJECTED", "REJECTED_FINAL", "OUT_OF_SCOPE", "NOT_INTERESTED"].indexOf(outcome) !== -1) return "NOT_INTERESTED";
    if (["VOICEMAIL_DETECTED", "VOICEMAIL"].indexOf(outcome) !== -1) return "VOICEMAIL";
    if (["FAILED_OR_NO_ANSWER", "NO_ANSWER", "FAILED"].indexOf(outcome) !== -1) return "NO_ANSWER";
    return "UNKNOWN";
  }

  function buildWebhookPayload(call, sentiment, cost, campaignName) {
    var usage = call.usage || {};
    var timestamp = call.created_at ? Date.parse(call.created_at) / 1000 : Date.now() / 1000;
    return {
      event: "call.completed",
      timestamp: round(timestamp, 3),
      campaign: campaignName || "banco_sur_seguros (synthetic demo)",
      call: {
        id: call.call_id,
        phone_number: call.phone_number,
        language: call.language,
        duration_seconds: round(Number(call.duration_seconds || usage.duration_seconds || 0), 2),
        outcome: call.outcome,
        lead_status: leadStatusFor(call.outcome),
      },
      sentiment_analysis: {
        overall: sentiment.overall_sentiment,
        score: round(sentiment.sentiment_score, 2),
        compliance_passed: sentiment.compliance_passed,
        objections: sentiment.primary_objections,
        trajectory: {
          start: sentiment.sentiment_trajectory.start_sentiment,
          mid: sentiment.sentiment_trajectory.mid_sentiment,
          end: sentiment.sentiment_trajectory.end_sentiment,
          score: sentiment.sentiment_trajectory.overall_score,
        },
      },
      financials: {
        total_cost_usd: round(cost.total_cost_usd, 5),
        stt_cost_usd: round(cost.stt_cost_usd, 5),
        llm_cost_usd: round(cost.llm_cost_usd, 5),
        tts_cost_usd: round(cost.tts_cost_usd, 5),
        telephony_cost_usd: round(cost.telephony_cost_usd, 5),
        token_usage: {
          prompt_tokens: Number(usage.llm_prompt_tokens || 0),
          completion_tokens: Number(usage.llm_completion_tokens || 0),
          tts_chars: Number(usage.tts_character_count || 0),
        },
      },
      transcript: call.history || [],
    };
  }

  function summarizeCampaign(calls) {
    var outcomeCounts = {};
    var sentimentDist = { positive: 0, neutral: 0, negative: 0 };
    var sttTotal = 0;
    var llmTotal = 0;
    var ttsTotal = 0;
    var telephonyTotal = 0;
    var spendTotal = 0;
    var durationTotal = 0;
    var complianceSum = 0;
    var scoreSum = 0;
    var turnsTotal = 0;
    var acceptedOutcomes = ["ACCEPTED_TRANSFERRED", "DISCOUNT_ACCEPTED"];
    var acceptedCount = 0;

    calls.forEach(function (call) {
      outcomeCounts[call.outcome] = (outcomeCounts[call.outcome] || 0) + 1;
      if (acceptedOutcomes.indexOf(call.outcome) !== -1) acceptedCount += 1;
      var cost = call.cost || computeCost(call.usage);
      var sentiment = call.sentiment || analyzeSentiment(call.call_id, call.history, call.language);
      var distKey = sentiment.overall_sentiment || "neutral";
      if (sentimentDist[distKey] == null) sentimentDist[distKey] = 0;
      sentimentDist[distKey] += 1;
      sttTotal += cost.stt_cost_usd;
      llmTotal += cost.llm_cost_usd;
      ttsTotal += cost.tts_cost_usd;
      telephonyTotal += cost.telephony_cost_usd;
      spendTotal += cost.total_cost_usd;
      durationTotal += Number(call.duration_seconds || 0);
      complianceSum += sentiment.compliance_passed ? 1 : 0;
      scoreSum += Number(sentiment.sentiment_score || 0);
      turnsTotal += (call.history || []).length;
    });

    var total = calls.length;
    return {
      total_calls: total,
      accepted_calls: acceptedCount,
      conversion_rate: total ? round((acceptedCount / total) * 100, 1) : 0,
      avg_duration_seconds: total ? round(durationTotal / total, 1) : 0,
      total_spend_usd: round(spendTotal, 4),
      outcomes: outcomeCounts,
      compliance_rate: total ? (round((complianceSum / total) * 100, 1)).toFixed(1) + "%" : "100%",
      compliance_rate_value: total ? round((complianceSum / total) * 100, 1) : 100,
      sentiment_distribution: sentimentDist,
      avg_sentiment_score: total ? round(scoreSum / total, 2) : 0,
      total_transcript_turns: turnsTotal,
      cost_breakdown: {
        stt_total: round(sttTotal, 4),
        llm_total: round(llmTotal, 4),
        tts_total: round(ttsTotal, 4),
        telephony_total: round(telephonyTotal, 4),
      },
    };
  }

  function defineCall(callId, phoneNumber, language, outcome, durationSeconds, usage, history, createdAt, outbox) {
    usage = Object.assign({}, usage, { duration_seconds: durationSeconds });
    return {
      call_id: callId,
      phone_number: phoneNumber,
      language: language,
      outcome: outcome,
      duration_seconds: durationSeconds,
      usage: usage,
      history: history,
      created_at: createdAt,
      outbox: outbox || { status: "delivered", attempts: 1 },
      synthetic: true,
    };
  }

  function syntheticCalls() {
    return [
      defineCall("synth_0001", "+15550100101", "es", "DISCOUNT_ACCEPTED", 68.4,
        { stt_audio_seconds: 51.0, llm_prompt_tokens: 1840, llm_completion_tokens: 310, tts_character_count: 412 },
        [
          { user_text: "No me interesa", response: "Hoy tenemos un 10% de descuento, ¿te interesaría aprovecharlo?" },
          { user_text: "Bueno, dale", response: "¡Genial! Te paso con un asesor ahora mismo." },
          { user_text: "Sí, quiero que me pases", response: "Perfecto, te paso ahora." },
        ],
        "2026-12-19T14:02:10Z", { status: "delivered", attempts: 1 }),
      defineCall("synth_0002", "+15550100102", "es", "ACCEPTED_TRANSFERRED", 41.2,
        { stt_audio_seconds: 28.5, llm_prompt_tokens: 1120, llm_completion_tokens: 190, tts_character_count: 240 },
        [
          { user_text: "Sí, me interesa", response: "¡Genial! Te paso con un asesor ahora mismo." },
          { user_text: "Dale, pasame", response: "Listo, ya te comunico." },
        ],
        "2026-12-19T14:05:44Z", { status: "delivered", attempts: 1 }),
      defineCall("synth_0003", "+15550100103", "es", "CALLBACK_SCHEDULED", 52.8,
        { stt_audio_seconds: 37.0, llm_prompt_tokens: 1450, llm_completion_tokens: 250, tts_character_count: 330 },
        [
          { user_text: "Estoy en reunión, llamame más tarde", response: "No hay problema, ¿agendamos para más tarde hoy o mañana?" },
          { user_text: "Mañana a la mañana", response: "Listo, lo agendo. ¡Gracias!" },
        ],
        "2026-12-19T14:09:30Z", { status: "delivered", attempts: 1 }),
      defineCall("synth_0004", "+15550100104", "es", "REJECTED_FINAL", 36.5,
        { stt_audio_seconds: 24.2, llm_prompt_tokens: 980, llm_completion_tokens: 170, tts_character_count: 290 },
        [
          { user_text: "No gracias", response: "Hoy tenemos un 10% de descuento, ¿te interesaría aprovecharlo?" },
          { user_text: "No me interesa", response: "Entiendo. ¿Querés que te llame cuando tu póliza actual esté por vencer?" },
          { user_text: "No quiero", response: "Gracias por tu tiempo. ¡Que tengas buen día!" },
        ],
        "2026-12-19T14:12:05Z", { status: "delivered", attempts: 1 }),
      defineCall("synth_0005", "+15550100105", "en", "ACCEPTED_TRANSFERRED", 47.1,
        { stt_audio_seconds: 32.0, llm_prompt_tokens: 1300, llm_completion_tokens: 220, tts_character_count: 275 },
        [
          { user_text: "Not interested", response: "Today we have a 10% discount, would you be interested?" },
          { user_text: "Actually yes, sure", response: "Great! I'm transferring you to an advisor right now." },
          { user_text: "Great, thanks", response: "Connecting you now." },
        ],
        "2026-12-19T14:15:20Z", { status: "delivered", attempts: 2, note: "attempt 1 returned HTTP 503; retry succeeded with backoff" }),
      defineCall("synth_0006", "+15550100106", "en", "CALLBACK_SCHEDULED", 38.9,
        { stt_audio_seconds: 26.0, llm_prompt_tokens: 1050, llm_completion_tokens: 180, tts_character_count: 250 },
        [
          { user_text: "I'm in a meeting, can you call later?", response: "No problem, shall we schedule later today or tomorrow?" },
          { user_text: "Tomorrow morning works", response: "Done, I'll schedule it. Thank you!" },
        ],
        "2026-12-19T14:18:52Z", { status: "delivered", attempts: 1 }),
      defineCall("synth_0007", "+15550100107", "es", "ACCEPTED_TRANSFERRED", 54.3,
        { stt_audio_seconds: 39.0, llm_prompt_tokens: 1520, llm_completion_tokens: 280, tts_character_count: 365 },
        [
          { user_text: "No me interesa", response: "Hoy tenemos un 10% de descuento, ¿te interesaría aprovecharlo?" },
          { user_text: "Dime más", response: "Te cubre robo e incendio. Además, hoy tenemos un 10% de descuento extra." },
          { user_text: "Bueno, sí, dale", response: "¡Genial! Te paso con un asesor ahora mismo." },
        ],
        "2026-12-19T14:22:11Z", { status: "delivered", attempts: 1, note: "synthetic anomaly included to exercise the compliance audit" }),
      defineCall("synth_0008", "+15550100108", "es", "FAILED_OR_NO_ANSWER", 22.0,
        { stt_audio_seconds: 18.0, llm_prompt_tokens: 0, llm_completion_tokens: 0, tts_character_count: 0 },
        [],
        "2026-12-19T14:25:40Z", { status: "retrying", attempts: 1, note: "attempt 1 CRM endpoint timeout; queued for retry with backoff" }),
    ];
  }

  function enrichCalls(calls) {
    return (calls || syntheticCalls()).map(function (call) {
      var cost = computeCost(call.usage);
      var sentiment = analyzeSentiment(call.call_id, call.history, call.language);
      return Object.assign({}, call, {
        cost: cost,
        sentiment: sentiment,
        webhook_payload: buildWebhookPayload(call, sentiment, cost),
      });
    });
  }

  return {
    RATES: RATES,
    computeCost: computeCost,
    analyzeSentiment: analyzeSentiment,
    normalizeText: normalizeText,
    buildWebhookPayload: buildWebhookPayload,
    summarizeCampaign: summarizeCampaign,
    syntheticCalls: syntheticCalls,
    enrichCalls: enrichCalls,
    leadStatusFor: leadStatusFor,
  };
});
