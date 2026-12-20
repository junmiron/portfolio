(function () {
  "use strict";

  var A = window.DialerAnalytics;
  var calls = [];
  var selectedId = null;
  var signatureCache = {};

  function $(id) { return document.getElementById(id); }

  function fmtCost(v) { return v == null ? "-" : "$" + Number(v).toFixed(4); }
  function fmtCost5(v) { return v == null ? "-" : "$" + Number(v).toFixed(5); }
  function fmtDuration(v) { return v == null ? "-" : Number(v).toFixed(1) + "s"; }
  function fmtPct(v) { return (Math.round(Number(v) * 1000) / 10).toFixed(1) + "%"; }
  function timeShort(iso) {
    try {
      var d = new Date(iso);
      return d.toISOString().slice(11, 19);
    } catch (e) { return iso; }
  }

  var OUTCOME_META = {
    ACCEPTED_TRANSFERRED: { label: "Transferred to advisor", color: "#a78bfa" },
    DISCOUNT_ACCEPTED: { label: "Discount accepted", color: "#4ade80" },
    CALLBACK_SCHEDULED: { label: "Callback scheduled", color: "#fbbf24" },
    REJECTED_FINAL: { label: "Not interested", color: "#f87171" },
    BUSY_NO_SCHEDULE: { label: "Retry later", color: "#fbbf24" },
    OUT_OF_SCOPE: { label: "Out of scope", color: "#f87171" },
    VOICEMAIL_DETECTED: { label: "Voicemail", color: "#9aa3b5" },
    FAILED_OR_NO_ANSWER: { label: "No answer", color: "#9aa3b5" },
    NOT_INTERESTED: { label: "Not interested", color: "#f87171" },
    RETRY_LATER: { label: "Retry later", color: "#fbbf24" },
    VOICEMAIL: { label: "Voicemail", color: "#9aa3b5" },
    NO_ANSWER: { label: "No answer", color: "#9aa3b5" },
  };

  function outcomeMeta(outcome) {
    return OUTCOME_META[outcome] || { label: String(outcome || "unknown").replace(/_/g, " ").toLowerCase(), color: "#64748b" };
  }

  function outcomeColor(outcome) {
    return outcomeMeta(outcome).color;
  }

  function outcomeLabel(outcome) {
    return outcomeMeta(outcome).label;
  }

  function badgeHtml(text, cls) {
    return '<span class="badge ' + (cls || "") + '">' + escapeHtml(text) + "</span>";
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function sentimentBadge(s) {
    if (s === "positive") return badgeHtml(s, "good");
    if (s === "negative") return badgeHtml(s, "bad");
    return badgeHtml(s, "info");
  }

  function outcomeBadge(outcome) {
    return '<span class="badge outcome-' + escapeHtml(outcome) + '" title="' + escapeHtml(outcome) + '">' + escapeHtml(outcomeLabel(outcome)) + "</span>";
  }

  function renderCampaign() {
    var summary = A.summarizeCampaign(calls);
    var avgSentiment = summary.avg_sentiment_score;
    var avgClass = avgSentiment > 0.25 ? "green" : (avgSentiment < -0.25 ? "red" : "blue");
    var stats = [
      ["Total calls", String(summary.total_calls), "blue"],
      ["Conversion (accepted)", fmtPct(summary.conversion_rate / 100), "green"],
      ["Avg duration", fmtDuration(summary.avg_duration_seconds), "blue"],
      ["Total spend", fmtCost(summary.total_spend_usd), "warn"],
      ["Compliance rate", summary.compliance_rate, summary.compliance_rate_value === 100 ? "green" : "warn"],
      ["Avg sentiment score", (avgSentiment > 0 ? "+" : "") + avgSentiment.toFixed(2), avgClass],
    ];
    var container = $("campaignStats");
    container.innerHTML = "";
    stats.forEach(function (item) {
      var div = document.createElement("div");
      div.className = "stat";
      var label = document.createElement("span");
      label.className = "stat-label";
      label.textContent = item[0];
      var value = document.createElement("span");
      value.className = "stat-value " + item[2];
      value.textContent = item[1];
      div.appendChild(label);
      div.appendChild(value);
      container.appendChild(div);
    });

    renderDonut(summary.outcomes, summary.total_calls);
    renderSentimentBars(summary.sentiment_distribution);
    renderCostBars(summary.cost_breakdown, summary.total_spend_usd);
  }

  function renderDonut(outcomes, total) {
    var canvas = $("outcomeDonut");
    var ctx = canvas.getContext("2d");
    var W = canvas.width, H = canvas.height, R = W / 2 - 8, r = R * 0.58;
    ctx.clearRect(0, 0, W, H);
    var keys = Object.keys(outcomes).filter(function (k) { return outcomes[k] > 0; });
    var start = -Math.PI / 2;
    var legend = [];
    keys.forEach(function (key) {
      var val = outcomes[key];
      var angle = (val / Math.max(total, 1)) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(W / 2, H / 2);
      ctx.arc(W / 2, H / 2, R, start, start + angle);
      ctx.closePath();
      ctx.fillStyle = outcomeColor(key);
      ctx.fill();
      start += angle;
      legend.push({ key: key, val: val, color: outcomeColor(key), pct: Math.round((val / Math.max(total, 1)) * 100) });
    });
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, r, 0, Math.PI * 2);
    ctx.fillStyle = "#12151c";
    ctx.fill();
    ctx.fillStyle = "#e6e9f0";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "bold 20px sans-serif";
    ctx.fillText(String(total), W / 2, H / 2 - 7);
    ctx.font = "11px sans-serif";
    ctx.fillStyle = "#9aa3b5";
    ctx.fillText("calls", W / 2, H / 2 + 11);

    var legendEl = $("outcomeLegend");
    legendEl.innerHTML = "";
    legend.forEach(function (l) {
      var row = document.createElement("div");
      row.className = "legend-item";
      var dot = document.createElement("span");
      dot.className = "legend-dot";
      dot.style.background = l.color;
      var label = document.createElement("span");
      label.textContent = outcomeLabel(l.key);
      label.title = l.key;
      var pct = document.createElement("span");
      pct.className = "pct";
      pct.textContent = l.val + " (" + l.pct + "%)";
      row.appendChild(dot);
      row.appendChild(label);
      row.appendChild(pct);
      legendEl.appendChild(row);
    });
  }

  function renderSentimentBars(dist) {
    var total = (dist.positive || 0) + (dist.neutral || 0) + (dist.negative || 0);
    var container = $("sentimentBars");
    container.innerHTML = "";
    ["positive", "neutral", "negative"].forEach(function (key) {
      var count = dist[key] || 0;
      var pct = total ? Math.round((count / total) * 100) : 0;
      var row = document.createElement("div");
      row.className = "bar-row";
      var label = document.createElement("span");
      label.className = "bar-label";
      label.textContent = key;
      var track = document.createElement("span");
      track.className = "bar-track";
      var fill = document.createElement("span");
      fill.className = "bar-fill fill-" + key;
      fill.style.width = pct + "%";
      track.appendChild(fill);
      var value = document.createElement("span");
      value.className = "bar-value";
      value.textContent = count + " / " + total + " (" + pct + "%)";
      row.appendChild(label);
      row.appendChild(track);
      row.appendChild(value);
      container.appendChild(row);
    });
  }

  function renderCostBars(breakdown, total) {
    var items = [
      ["STT", breakdown.stt_total, "fill-stt"],
      ["LLM", breakdown.llm_total, "fill-llm"],
      ["TTS", breakdown.tts_total, "fill-tts"],
      ["Telephony", breakdown.telephony_total, "fill-tel"],
    ];
    var container = $("costBars");
    container.innerHTML = "";
    items.forEach(function (item) {
      var pct = total > 0 ? Math.round((item[1] / total) * 100) : 0;
      var row = document.createElement("div");
      row.className = "bar-row";
      var label = document.createElement("span");
      label.className = "bar-label";
      label.textContent = item[0];
      var track = document.createElement("span");
      track.className = "bar-track";
      var fill = document.createElement("span");
      fill.className = "bar-fill " + item[2];
      fill.style.width = Math.max(pct, 2) + "%";
      track.appendChild(fill);
      var value = document.createElement("span");
      value.className = "bar-value";
      value.textContent = fmtCost(item[1]) + " (" + pct + "%)";
      row.appendChild(label);
      row.appendChild(track);
      row.appendChild(value);
      container.appendChild(row);
    });
  }

  function populateFilters() {
    var outcomeSel = $("filterOutcome");
    var outcomes = [];
    calls.forEach(function (c) { if (outcomes.indexOf(c.outcome) === -1) outcomes.push(c.outcome); });
    outcomes.sort().forEach(function (o) {
      var opt = document.createElement("option");
      opt.value = o;
      opt.textContent = outcomeLabel(o);
      outcomeSel.appendChild(opt);
    });
  }

  function filteredCalls() {
    var outcome = $("filterOutcome").value;
    var language = $("filterLanguage").value;
    var sentiment = $("filterSentiment").value;
    var compliance = $("filterCompliance").value;
    var search = $("filterSearch").value.trim().toLowerCase();
    return calls.filter(function (c) {
      if (outcome && c.outcome !== outcome) return false;
      if (language && c.language !== language) return false;
      if (sentiment && c.sentiment.overall_sentiment !== sentiment) return false;
      if (compliance === "pass" && !c.sentiment.compliance_passed) return false;
      if (compliance === "fail" && c.sentiment.compliance_passed) return false;
      if (search && c.call_id.toLowerCase().indexOf(search) === -1 && c.phone_number.indexOf(search) === -1) return false;
      return true;
    });
  }

  function renderTable() {
    var rows = filteredCalls();
    var body = $("callTableBody");
    body.innerHTML = "";
    $("callCount").textContent = "Showing " + rows.length + " of " + calls.length + " synthetic calls";
    if (!rows.length) {
      var empty = document.createElement("tr");
      empty.className = "empty-table";
      var td = document.createElement("td");
      td.colSpan = 10;
      td.textContent = "No synthetic calls match these filters.";
      empty.appendChild(td);
      body.appendChild(empty);
      return;
    }
    rows.forEach(function (c) {
      var tr = document.createElement("tr");
      tr.dataset.id = c.call_id;
      if (c.call_id === selectedId) tr.className = "selected";
      var outboxCls = c.outbox.status === "delivered" ? "good" : (c.outbox.status === "retrying" ? "warn" : "bad");
      tr.innerHTML =
        '<td class="td-id">' + escapeHtml(c.call_id) + "</td>" +
        "<td>" + escapeHtml(c.phone_number) + "</td>" +
        "<td>" + escapeHtml(c.language) + "</td>" +
        "<td>" + outcomeBadge(c.outcome) + "</td>" +
        "<td>" + fmtDuration(c.duration_seconds) + "</td>" +
        "<td>" + fmtCost5(c.cost.total_cost_usd) + "</td>" +
        "<td>" + sentimentBadge(c.sentiment.overall_sentiment) + " " + (c.sentiment.sentiment_score > 0 ? "+" : "") + c.sentiment.sentiment_score.toFixed(2) + "</td>" +
        "<td>" + (c.sentiment.compliance_passed ? badgeHtml("passed", "good") : badgeHtml("flagged", "bad")) + "</td>" +
        "<td>" + badgeHtml(c.outbox.status + " (" + c.outbox.attempts + ")", outboxCls) + "</td>" +
        "<td>" + escapeHtml(timeShort(c.created_at)) + "</td>";
      tr.addEventListener("click", function () { selectCall(c.call_id); });
      body.appendChild(tr);
    });
  }

  function selectCall(callId) {
    selectedId = callId;
    var rows = filteredCalls();
    if (!rows.some(function (c) { return c.call_id === callId; })) {
      selectedId = rows.length ? rows[0].call_id : null;
    }
    renderTable();
    renderDetail();
  }

  function selectedCall() {
    for (var i = 0; i < calls.length; i++) if (calls[i].call_id === selectedId) return calls[i];
    return calls[0];
  }

  function renderDetail() {
    var c = selectedCall();
    if (!c) {
      $("detailContent").innerHTML = '<div class="empty-state">Select a call to inspect its report.</div>';
      return;
    }
    $("detailId").textContent = c.call_id + " · synthetic";
    var s = c.sentiment;
    var traj = s.sentiment_trajectory;
    var html = "";
    html += '<div class="detail-header">' +
      "<h3>" + escapeHtml(outcomeLabel(c.outcome)) + "</h3>" +
      outcomeBadge(c.outcome) +
      sentimentBadge(s.overall_sentiment) +
      (s.compliance_passed ? badgeHtml("compliance passed", "good") : badgeHtml("compliance flagged", "bad")) +
      "</div>";
    html += '<p class="exec-summary">' + escapeHtml(s.executive_summary) + "</p>";

    html += '<div class="trajectory-grid">' +
      '<div class="traj-card ' + escAttr(traj.start_sentiment) + '"><span class="k">Start sentiment</span><span class="v">' + escapeHtml(traj.start_sentiment) + "</span></div>" +
      '<div class="traj-card ' + escAttr(traj.mid_sentiment) + '"><span class="k">Mid sentiment</span><span class="v">' + escapeHtml(traj.mid_sentiment) + "</span></div>" +
      '<div class="traj-card ' + escAttr(traj.end_sentiment) + '"><span class="k">End sentiment</span><span class="v">' + escapeHtml(traj.end_sentiment) + "</span></div>" +
      "</div>";
    var markerPct = ((Number(traj.overall_score) + 1) / 2) * 100;
    html += '<div class="traj-score">' +
      '<span>Overall score ' + (Number(traj.overall_score) > 0 ? "+" : "") + Number(traj.overall_score).toFixed(2) + '</span>' +
      '<span class="gauge"><span class="gauge-marker" style="left:' + markerPct + '%"></span></span>' +
      '<span>-1 … +1</span>' +
      "</div>";

    html += '<div class="detail-section"><h4>Primary objections</h4>' +
      (s.primary_objections.length
        ? '<div class="chips-row">' + s.primary_objections.map(function (o) { return "<span>" + escapeHtml(o) + "</span>"; }).join("") + "</div>"
        : '<div class="muted small">None detected.</div>') + "</div>";

    html += '<div class="detail-section"><h4>Compliance audit</h4>' +
      '<div class="audit-box ' + (s.compliance_passed ? "pass" : "fail") + '">' +
      "<strong>" + (s.compliance_passed ? "Passed" : "Flagged") + "</strong> — " +
      (s.compliance_passed ? "No repeated discount offer detected in the transcript." : "Discount cue appeared more than once in the transcript.") +
      (s.compliance_notes.length ? "<ul>" + s.compliance_notes.map(function (n) { return "<li>" + escapeHtml(n) + "</li>"; }).join("") + "</ul>" : "") +
      "</div></div>";

    html += '<div class="detail-section"><h4>Cost breakdown &amp; usage</h4>' +
      '<div class="cost-mini-grid">' +
      '<div class="cost-mini"><span class="k">STT</span><span class="v">' + fmtCost5(c.cost.stt_cost_usd) + "</span></div>" +
      '<div class="cost-mini"><span class="k">LLM</span><span class="v">' + fmtCost5(c.cost.llm_cost_usd) + "</span></div>" +
      '<div class="cost-mini"><span class="k">TTS</span><span class="v">' + fmtCost5(c.cost.tts_cost_usd) + "</span></div>" +
      '<div class="cost-mini"><span class="k">Telephony</span><span class="v">' + fmtCost5(c.cost.telephony_cost_usd) + "</span></div>" +
      '<div class="cost-mini"><span class="k">Total</span><span class="v">' + fmtCost5(c.cost.total_cost_usd) + "</span></div>" +
      "</div>" +
      '<div class="usage-line">Duration ' + fmtDuration(c.duration_seconds) +
      " · STT " + Number(c.usage.stt_audio_seconds || 0).toFixed(1) + "s" +
      " · LLM " + Number(c.usage.llm_prompt_tokens || 0) + " prompt / " + Number(c.usage.llm_completion_tokens || 0) + " completion tokens" +
      " · TTS " + Number(c.usage.tts_character_count || 0) + " chars</div></div>";

    html += '<div class="detail-section"><h4>Transcript &amp; turns</h4>';
    if (c.history.length) {
      html += '<div class="transcript-list">';
      c.history.forEach(function (turn) {
        html += '<div class="bubble user"><span class="who">Customer</span><span class="bubble-text">' + escapeHtml(turn.user_text) + "</span></div>";
        html += '<div class="bubble assistant"><span class="who">SARA</span><span class="bubble-text">' + escapeHtml(turn.response) + "</span></div>";
      });
      html += "</div>";
    } else {
      html += '<div class="empty-state">No speech detected — synthetic voicemail / no-answer call. The analyzer returns a neutral report and the webhook queues retry state in the outbox.</div>';
    }
    html += "</div>";

    $("detailContent").innerHTML = html;
    renderWebhook(c);
  }

  function escAttr(v) {
    return String(v || "").replace(/[^a-z]/g, "");
  }

  function renderWebhook(c) {
    var outbox = c.outbox;
    var badge = $("outboxBadge");
    badge.className = "pill " + (outbox.status === "delivered" ? "pill-live" : (outbox.status === "retrying" ? "pill-warn" : "pill-ended"));
    badge.textContent = outbox.status;
    var info = $("outboxInfo");
    info.innerHTML =
      '<div class="line"><strong>' + escapeHtml(c.call_id) + "</strong> → CRM webhook</div>" +
      '<div class="line">outbox status: <strong>' + escapeHtml(outbox.status) + "</strong>, attempts: " + escapeHtml(String(outbox.attempts)) + "</div>" +
      (outbox.note ? '<div class="line">' + escapeHtml(outbox.note) + "</div>" : "") +
      '<div class="line">payload built from call record + cost + sentiment + transcript; signed with the synthetic demo secret.</div>';
    var outboxAll = $("outboxAll");
    if (outboxAll) {
      var rows = calls.map(function (item) {
        var cls = item.outbox.status === "delivered" ? "good" : (item.outbox.status === "retrying" ? "warn" : "bad");
        return '<div class="outbox-all-row' + (item.call_id === c.call_id ? " selected" : "") + '">' +
          '<span class="mono">' + escapeHtml(item.call_id) + "</span>" +
          badgeHtml(item.outbox.status + " (" + item.outbox.attempts + ")", cls) +
          "</div>";
      }).join("");
      outboxAll.innerHTML = '<div class="outbox-all-title">Outbox across synthetic calls</div><div class="outbox-all-list">' + rows + "</div>";
    }
    $("webhookPayload").textContent = JSON.stringify(c.webhook_payload, null, 2);
    $("signatureLine").textContent = signatureCache[c.call_id] || "X-SARA-Signature: computing...";
    computeSignature(c).then(function (line) {
      signatureCache[c.call_id] = line;
      if (selectedCall() && selectedCall().call_id === c.call_id) $("signatureLine").textContent = line;
    }).catch(function () {
      $("signatureLine").textContent = "X-SARA-Signature: sha256=(web crypto unavailable)";
    });
  }

  async function computeSignature(c) {
    if (!window.crypto || !window.crypto.subtle) throw new Error("no subtle crypto");
    var payload = c.webhook_payload;
    var timestamp = String(Math.round(Number(payload.timestamp || 0)));
    var nonce = "synthetic-nonce";
    var body = JSON.stringify(payload);
    var keyData = new TextEncoder().encode("synthetic-demo-signing-secret");
    var key = await window.crypto.subtle.importKey("raw", keyData, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    var sig = await window.crypto.subtle.sign("HMAC", key, new TextEncoder().encode(timestamp + "." + nonce + "." + body));
    var bytes = new Uint8Array(sig);
    var hex = "";
    for (var i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, "0");
    return "X-SARA-Signature: sha256=" + hex.slice(0, 24) + "...";
  }

  function bindFilters() {
    ["filterOutcome", "filterLanguage", "filterSentiment", "filterCompliance"].forEach(function (id) {
      $(id).addEventListener("change", function () { selectCall(selectedId); });
    });
    $("filterSearch").addEventListener("input", function () { selectCall(selectedId); });
  }

  function applyQueryParams() {
    var params = new URLSearchParams(window.location.search);
    if (params.get("embed") === "1") document.body.classList.add("embed");
    var focus = params.get("focus") || "";
    if (focus === "campaign" || focus === "detail" || focus === "webhook") {
      document.body.classList.add("focus-" + focus);
    }
    var map = {
      outcome: "filterOutcome",
      language: "filterLanguage",
      sentiment: "filterSentiment",
      compliance: "filterCompliance",
      search: "filterSearch",
    };
    Object.keys(map).forEach(function (key) {
      var val = params.get(key);
      if (val != null && val !== "") {
        var el = $(map[key]);
        if (el) el.value = val;
      }
    });
    var callParam = params.get("call");
    if (callParam) {
      for (var i = 0; i < calls.length; i++) {
        if (calls[i].call_id === callParam) {
          selectedId = callParam;
          break;
        }
      }
    }
  }

  function init() {
    calls = A.enrichCalls(A.syntheticCalls());
    selectedId = calls[0].call_id;
    populateFilters();
    bindFilters();
    applyQueryParams();
    renderCampaign();
    renderTable();
    renderDetail();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
