(function () {
  "use strict";

  var C = window.DialerCore;
  var A = window.DialerAnalytics;

  var CHAPTERS = [
    { id: "offline", title: "Offline FSM call (Spanish)", feature: "Deterministic persona, discount gate, RAG inquiry, transfer" },
    { id: "llm", title: "LLM output and tool gating", feature: "OpenAI-compatible LLM, illegal branch rejection, tool gate, fallback" },
    { id: "english", title: "English callback flow", feature: "Bilingual prompts and callback_scheduled outcome" },
    { id: "voice", title: "Whisper STT + Kokoro TTS", feature: "Speech endpoints via relay or direct browser mode" },
    { id: "realtime", title: "OpenAI Realtime WebRTC", feature: "Speech-to-speech with FSM-gated Realtime tools" },
    { id: "twilio", title: "Real Twilio phone call", feature: "Gather/Say voice, encrypted session token, FSM per webhook" },
    { id: "reports", title: "Reports & sentiment (synthetic)", feature: "Embedded report page: campaign, sentiment trajectory, compliance, CRM outbox" },
    { id: "summary", title: "Explore reports & next steps", feature: "Full embedded reports dashboard, features recap and live demo links" }
  ];

  function xmlEscape(s) {
    return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  async function buildScript() {
    var steps = [];
    var cur = null;

    function chapterIndex(id) {
      for (var i = 0; i < CHAPTERS.length; i++) if (CHAPTERS[i].id === id) return i;
      return 0;
    }

    function start(chapterId, overrides) {
      cur = {
        chapter: chapterId,
        provider: {
          brain: "Offline deterministic",
          stt: "Browser speech / text",
          tts: "Browser speech / text",
          telephony: "Browser simulator",
        },
        state: C.newState("es"),
        active: false,
        status: "Idle",
        statusKind: "idle",
        transcript: [],
        inspector: { title: "Scripted payload", body: "" },
        fallbackNote: null,
        summary: null,
        phone: null,
        wave: false,
        view: "call",
        reportUrl: null,
      };
      if (overrides) {
        Object.keys(overrides).forEach(function (k) { cur[k] = overrides[k]; });
      }
    }

    function add(role, text) { cur.transcript.push({ role: role, text: text }); }
    function setInspector(title, body) { cur.inspector = { title: title, body: body }; }
    function record(title, note, ms) {
      var snap = JSON.parse(JSON.stringify(cur));
      snap.title = title;
      snap.note = note;
      snap.ms = ms || 2400;
      steps.push(snap);
    }

    // ------------------------------------------------------------------
    // 1. Offline deterministic call (Spanish)
    // ------------------------------------------------------------------
    start("offline");
    cur.active = true;
    cur.status = "Live";
    cur.statusKind = "live";
    add("assistant", C.initialGreeting("es"));
    setInspector("No-key turn path", "startCall() -> DialerCore.newState('es')\n\n{\n  \"response\": \"" + C.initialGreeting("es") + "\",\n  \"state\": \"initial_greeting\",\n  \"discount_offered\": false,\n  \"allowed_branches\": [\"branch_1_accept\", \"branch_2_reject_initial\", \"branch_3_busy\", \"branch_4_off_topic\"]\n}\n\nBranch B5 (reject discount) is blocked until the discount is offered.");
    record("Outbound call starts with the canonical greeting", "No keys, no network: the demo runs the SARA FSM core directly in the browser with the offline persona.", 2700);

    var r = await C.runTurn(cur.state, "No, no quiero", { mode: "offline" });
    cur.state = r.state;
    add("user", "No, no quiero");
    add("assistant", r.response);
    setInspector("Turn 1 / deterministic persona", JSON.stringify({
      input: "No, no quiero",
      branch: r.branch,
      fsm_event: "OFFER_DISCOUNT",
      state_after: r.state.currentState,
      discount_offered: r.state.discountOffered,
      response: r.response
    }, null, 2));
    record("Rejection offers the 10% discount", "The persona classifies the rejection; the FSM flips DESCUENTO_OFRECIDO to true and blocks branch B2 from now on.", 3000);

    r = await C.runTurn(cur.state, "dime más", { mode: "offline" });
    cur.state = r.state;
    add("user", "dime más");
    add("assistant", r.response);
    setInspector("Grounded product inquiry", JSON.stringify({
      input: "dime más",
      branch: r.branch,
      fsm_event: "INQUIRY",
      state_after: r.state.currentState,
      discount_offered: r.state.discountOffered,
      grounded_in: "knowledge_base/seguros_hogar_banco_sur.md",
      response: r.response
    }, null, 2));
    record("Product question is answered from the RAG document", "The answer is grounded in the product docs; an inquiry keeps the conversation in offer_discount without mutating state.", 3000);

    r = await C.runTurn(cur.state, "Bueno dale, me interesa", { mode: "offline" });
    cur.state = r.state;
    cur.active = false;
    cur.status = "Ended";
    cur.statusKind = "ended";
    cur.summary = "Browser call - outcome " + cur.state.outcome + " after " + cur.state.turnCount + " turns.";
    add("user", "Bueno dale, me interesa");
    add("assistant", r.response);
    setInspector("Terminal turn", JSON.stringify({
      input: "Bueno dale, me interesa",
      branch: r.branch,
      action: r.action,
      is_terminal: r.isTerminal,
      state_after: r.state.currentState,
      outcome: r.state.outcome
    }, null, 2));
    record("Customer accepts: immediate transfer and terminal state", "Branch B1 maps to TRANSFER_TO_AGENT. Because the discount was already offered, the outcome is DISCOUNT_ACCEPTED -> transferring_to_human.", 3200);

    // ------------------------------------------------------------------
    // 2. LLM output and tool gating
    // ------------------------------------------------------------------
    start("llm", {
      provider: {
        brain: "OpenAI-compatible LLM",
        stt: "Whisper endpoint / browser speech",
        tts: "Kokoro endpoint / browser speech",
        telephony: "Browser simulator",
      },
      active: true,
      status: "Live",
      statusKind: "live",
    });
    add("assistant", C.initialGreeting("es"));
    var turnGood = {
      branch: "branch_2_reject_initial",
      action: "NONE",
      fsm_event: "OFFER_DISCOUNT",
      text: "Hoy tenemos un 10% de descuento, ¿te interesaría aprovecharlo?",
      usage: { prompt_tokens: 412, completion_tokens: 47 },
    };
    var good = C.applyModelTurn(cur.state, "No me interesa", turnGood);
    cur.state = good.state;
    add("user", "No me interesa");
    add("assistant", good.response);
    setInspector("POST <baseUrl>/chat/completions (scripted model reply)", JSON.stringify({
      transport: "Vercel relay (keys sent per request) or browser-direct",
      model: "<your model>",
      response: {
        branch: turnGood.branch,
        fsm_event: turnGood.fsm_event,
        action: turnGood.action,
        text: turnGood.text
      },
      usage: turnGood.usage,
      fsm_gate: {
        allowed: true,
        branch: good.branch,
        state_after: good.state.currentState,
        discount_offered: good.state.discountOffered
      }
    }, null, 2));
    record("LLM proposes a valid branch: the gate approves it", "Works with OpenAI, Groq, the Hugging Face router, vLLM, Ollama or any /chat/completions endpoint. The model proposes the branch; the FSM still decides.", 3200);

    var turnBad = {
      branch: "branch_2_reject_initial",
      action: "NONE",
      fsm_event: "INQUIRY",
      text: "Claro, te ofrezco otro 10% extra por ser cliente nuevo.",
      usage: { prompt_tokens: 388, completion_tokens: 52 },
    };
    var bad = C.applyModelTurn(cur.state, "¿Me hacés otro descuento?", turnBad);
    cur.state = bad.state;
    add("user", "¿Me hacés otro descuento?");
    add("system", "FSM gate blocked branch_2_reject_initial: clarification returned, state unchanged.");
    add("assistant", bad.response);
    setInspector("Blocked model output", JSON.stringify({
      model_proposed: {
        branch: turnBad.branch,
        fsm_event: turnBad.fsm_event,
        text: turnBad.text
      },
      allowed_branches: C.getAllowedBranches(good.state.currentState, good.state.discountOffered),
      fsm_gate: {
        accepted: false,
        branch_replaced_with: bad.branch,
        response: bad.response,
        state_after: bad.state.currentState,
        discount_offered: bad.state.discountOffered
      }
    }, null, 2));
    record("Blocked model output: duplicate discount attempt is rejected", "The prompt also tells the model not to repeat the discount, but the FSM enforces it. A branch outside the allowed set becomes a clarification with no state mutation.", 3400);

    var toolGate = C.handleToolCall(cur.state, "offer_discount");
    cur.state = toolGate.state;
    add("system", "Tool call [offer_discount] -> " + (toolGate.accepted ? "approved" : "blocked by FSM gate"));
    setInspector("Tool-call gate", JSON.stringify({
      event: "response.function_call_arguments.done",
      tool_call: "offer_discount",
      accepted: toolGate.accepted,
      gate_output: toolGate.output,
      state_after: toolGate.state.currentState,
      discount_offered: toolGate.state.discountOffered
    }, null, 2));
    record("Tool calls pass through the same gate", "OpenAI Realtime and tool-calling providers can request offer_discount, transfer_to_human_advisor or schedule_callback. An unauthorized call raises an invariant error and leaves state unchanged.", 3200);

    var schedBusy = C.applyModelTurn(cur.state, "Estoy ocupado, llamame más tarde", {
      branch: "branch_3_busy",
      action: "NONE",
      fsm_event: "BUSY",
      text: "No hay problema, ¿agendamos para más tarde hoy o mañana?",
    });
    var schedBlocked = C.applyModelTurn(schedBusy.state, "¿Me hacés otro descuento?", {
      branch: "branch_2_reject_initial",
      action: "NONE",
      fsm_event: "OFFER_DISCOUNT",
      text: "Claro, te ofrezco otro 10% extra.",
    });
    add("system", "FSM gate blocked branch_2_reject_initial from scheduling_callback with discount_offered=true: clarification returned, state unchanged.");
    setInspector("Duplicate discount from scheduling_callback", JSON.stringify({
      state_before: schedBusy.state.currentState,
      discount_offered: schedBusy.state.discountOffered,
      allowed_branches: C.getAllowedBranches(schedBusy.state.currentState, schedBusy.state.discountOffered),
      model_proposed: {
        branch: "branch_2_reject_initial",
        fsm_event: "OFFER_DISCOUNT",
        text: "Claro, te ofrezco otro 10% extra."
      },
      fsm_gate: {
        accepted: false,
        branch_replaced_with: schedBlocked.branch,
        response: schedBlocked.response,
        state_after: schedBlocked.state.currentState,
        discount_offered: schedBlocked.state.discountOffered
      }
    }, null, 2));
    record("Scheduling-callback discount bypass is closed", "When a customer becomes busy after the discount was already offered, branch_2 is removed from the allowed set. A model that tries to re-offer the discount from scheduling_callback gets a clarification with no state mutation.", 3400);

    var fallbackTurn = await C.runTurn(cur.state, "Bueno dale, me interesa", { mode: "offline" });
    cur.state = fallbackTurn.state;
    cur.active = false;
    cur.status = "Ended";
    cur.statusKind = "ended";
    cur.fallbackNote = "LLM request failed (upstream timeout) - deterministic persona used";
    cur.summary = "Fallback turn still gated: " + cur.state.outcome + ", action " + (fallbackTurn.action || "-") + ".";
    add("user", "Bueno dale, me interesa");
    add("assistant", fallbackTurn.response);
    setInspector("Provider failure -> graceful fallback", JSON.stringify({
      request: "POST /api/ai-dialer/turn",
      provider_error: "upstream timeout (scripted example)",
      fallback_used: true,
      response: fallbackTurn.response,
      state_after: fallbackTurn.state.currentState,
      outcome: fallbackTurn.state.outcome
    }, null, 2));
    record("Provider failure falls back without breaking the call", "When the configured LLM is unreachable, the turn falls back to the deterministic persona through the same FSM gate and the warning is surfaced in the UI.", 3200);

    // ------------------------------------------------------------------
    // 3. English callback flow
    // ------------------------------------------------------------------
    start("english", { state: C.newState("en") });
    cur.active = true;
    cur.status = "Live";
    cur.statusKind = "live";
    add("assistant", C.initialGreeting("en"));
    record("English call starts", "The same FSM, prompt rules, canonical responses and offline persona are bilingual (es / en).", 2400);

    r = await C.runTurn(cur.state, "I'm in a meeting, call me later", { mode: "offline" });
    cur.state = r.state;
    add("user", "I'm in a meeting, call me later");
    add("assistant", r.response);
    setInspector("Busy branch", JSON.stringify({
      input: "I'm in a meeting, call me later",
      branch: r.branch,
      fsm_event: "BUSY",
      state_after: r.state.currentState,
      response: r.response
    }, null, 2));
    record("Busy customer routes to callback scheduling", "The FSM moves to scheduling_callback and asks for a time window instead of pushing the sale.", 2800);

    r = await C.runTurn(cur.state, "Tomorrow morning works", { mode: "offline" });
    cur.state = r.state;
    cur.active = false;
    cur.status = "Ended";
    cur.statusKind = "ended";
    cur.summary = "English call - outcome " + cur.state.outcome + " after " + cur.state.turnCount + " turns.";
    add("user", "Tomorrow morning works");
    add("assistant", r.response);
    setInspector("Callback confirmed", JSON.stringify({
      input: "Tomorrow morning works",
      branch: r.branch,
      action: r.action,
      is_terminal: r.isTerminal,
      state_after: r.state.currentState,
      outcome: r.state.outcome
    }, null, 2));
    record("Callback confirmed: terminal callback_scheduled", "The call ends with outcome CALLBACK_SCHEDULED; the branch and action are still validated against the allowed set first.", 3000);

    // ------------------------------------------------------------------
    // 4. Whisper STT + Kokoro TTS
    // ------------------------------------------------------------------
    start("voice", {
      provider: {
        brain: "Offline deterministic (or LLM)",
        stt: "Whisper endpoint (relay)",
        tts: "Kokoro endpoint (relay)",
        telephony: "Browser simulator",
      },
      active: true,
      status: "Live",
      statusKind: "live",
    });
    add("assistant", C.initialGreeting("es"));
    setInspector("POST /api/ai-dialer/stt", JSON.stringify({
      request: {
        audioBase64: "<clip recorded with MediaRecorder>",
        mimeType: "audio/webm",
        filename: "turn.webm",
        language: "es",
        config: {
          endpointUrl: "https://<your-whisper-host>/v1/audio/transcriptions",
          model: "whisper-1",
          apiKey: "*** kept in browser ***"
        }
      },
      response: { ok: true, text: "No, no quiero" },
      note: "Use direct browser mode for localhost hosts with CORS enabled."
    }, null, 2));
    add("user", "No, no quiero (transcribed by Whisper)");
    record("Microphone clip -> Whisper endpoint -> transcript", "The browser records a short clip and sends it through the relay, or directly when the endpoint is local and CORS-enabled. Keys never leave the browser except on the per-request path.", 3300);

    r = await C.runTurn(cur.state, "No, no quiero", { mode: "offline" });
    cur.state = r.state;
    add("assistant", r.response);
    cur.wave = true;
    setInspector("POST /api/ai-dialer/tts", JSON.stringify({
      request: {
        text: r.response,
        language: "es",
        config: {
          kind: "kokoro",
          endpointUrl: "https://<your-kokoro-host>/v1/audio/speech",
          model: "kokoro",
          voice: "ef_dora",
          responseFormat: "pcm",
          sampleRate: 24000,
          apiKey: "*** kept in browser ***"
        }
      },
      response: {
        ok: true,
        contentType: "audio/pcm",
        format: "pcm",
        sampleRate: 24000,
        audio: "<PCM16 payload decoded to WAV in the browser>"
      }
    }, null, 2));
    record("Kokoro speaks SARA's reply", "Kokoro returns raw PCM16; the demo wraps it into a WAV and plays it. OpenAI-compatible speech endpoints work the same way. A TTS failure falls back to the browser voice.", 3400);

    // ------------------------------------------------------------------
    // 5. OpenAI Realtime WebRTC
    // ------------------------------------------------------------------
    start("realtime", {
      provider: {
        brain: "OpenAI Realtime (WebRTC)",
        stt: "Realtime audio track",
        tts: "Realtime audio track",
        telephony: "Browser simulator",
      },
      active: true,
      status: "Live",
      statusKind: "live",
    });
    add("system", "WebRTC session connected. tools: transfer_to_human_advisor, schedule_callback, offer_discount");
    setInspector("POST /api/ai-dialer/realtime", JSON.stringify({
      sdpOffer: "v=0 ... (browser WebRTC offer)",
      sdpAnswer: "v=0 ... (from Realtime endpoint)",
      session: {
        modalities: ["audio", "text"],
        voice: "alloy",
        turn_detection: "server_vad",
        tools: ["transfer_to_human_advisor", "schedule_callback", "offer_discount"]
      },
      note: "The SDP exchange is relayed through Vercel; audio then flows directly between browser and provider."
    }, null, 2));
    record("Realtime session connects over WebRTC", "The browser exchanges SDP through the Vercel relay using your OpenAI key, then streams audio directly to the Realtime API. Dynamic tools follow the current FSM state.", 3400);

    add("assistant", C.initialGreeting("es"));
    setInspector("Realtime event: response.output_audio_transcript.delta", "SARA (audio transcript): \"" + C.initialGreeting("es") + "\"\n\nAudio plays from the WebRTC media track; text deltas are mirrored in the transcript.");
    record("SARA speaks through the Realtime audio track", "The model runs full speech-to-speech, but every state transition still has to pass through tool calls checked by the FSM.", 2600);

    var rtDiscount = C.handleToolCall(cur.state, "offer_discount");
    cur.state = rtDiscount.state;
    add("user", "No, gracias");
    add("system", "Tool call [offer_discount] -> approved");
    add("assistant", C.CANONICAL_RESPONSES.es.branch_2_reject_initial);
    setInspector("Realtime tool call: offer_discount", JSON.stringify({
      event: "response.function_call_arguments.done",
      name: "offer_discount",
      fsm_gate: "approved",
      tool_output: rtDiscount.output,
      state_after: rtDiscount.state.currentState,
      discount_offered: rtDiscount.state.discountOffered,
      tools_updated: ["transfer_to_human_advisor", "schedule_callback"]
    }, null, 2));
    record("Realtime tool call offer_discount is approved by the FSM", "The tool is available while discount_offered is false. Once approved, the discount flag flips to true and the offer_discount tool is removed from the session tools.", 3200);

    var rtBlocked = C.handleToolCall(cur.state, "offer_discount");
    cur.state = rtBlocked.state;
    add("system", "Tool call [offer_discount] -> blocked by FSM gate");
    add("assistant", C.CANONICAL_RESPONSES.es.clarification);
    setInspector("Realtime unauthorized tool call", JSON.stringify({
      name: "offer_discount",
      fsm_gate: "blocked",
      tool_output: rtBlocked.output,
      state_after: rtBlocked.state.currentState,
      discount_offered: rtBlocked.state.discountOffered
    }, null, 2));
    record("Unauthorized duplicate discount tool call is blocked", "Even if the Realtime model ignores the dynamic tool list and calls offer_discount again, the FSM invariant rejects it and state stays at offer_discount.", 3400);

    var rtTransfer = C.handleToolCall(cur.state, "transfer_to_human_advisor");
    cur.state = rtTransfer.state;
    cur.active = false;
    cur.status = "Ended";
    cur.statusKind = "ended";
    cur.summary = "Realtime call - outcome " + cur.state.outcome + " via FSM-gated tool call.";
    add("user", "Bueno, dale");
    add("system", "Tool call [transfer_to_human_advisor] -> approved");
    add("assistant", C.CANONICAL_RESPONSES.es.branch_1_accept);
    setInspector("Realtime tool call: transfer_to_human_advisor", JSON.stringify({
      name: "transfer_to_human_advisor",
      fsm_gate: "approved",
      tool_output: rtTransfer.output,
      state_after: rtTransfer.state.currentState,
      is_terminal: rtTransfer.state.isTerminal,
      outcome: rtTransfer.state.outcome
    }, null, 2));
    record("Transfer tool call ends the call through the gate", "The approved tool call moves the FSM to transferring_to_human with outcome DISCOUNT_ACCEPTED and ends the call.", 3200);

    // ------------------------------------------------------------------
    // 6. Twilio real phone call
    // ------------------------------------------------------------------
    start("twilio", {
      provider: {
        brain: "OpenAI-compatible LLM or Offline",
        stt: "Twilio <Gather> speech",
        tts: "Twilio <Say> (Polly.Mia)",
        telephony: "Twilio Programmable Voice",
      },
      status: "Dialing",
      statusKind: "live",
      phone: { status: "Calling +15550100124...", detail: "from +15550100123", state: "dialing" },
    });
    setInspector("POST /api/ai-dialer/twilio-call", JSON.stringify({
      request: {
        twilio: {
          accountSid: "AC" + "***",
          authToken: "*** kept in browser ***",
          fromNumber: "+15550100123",
          toNumber: "+15550100124"
        },
        language: "es",
        llm: {
          mode: "openai-compatible",
          baseUrl: "https://<llm-host>/v1",
          model: "<model>",
          apiKey: "*** kept in browser ***"
        }
      },
      response: {
        ok: true,
        callSid: "CA" + "1".repeat(32),
        status: "queued",
        to: "+15550100124",
        language: "es"
      },
      note: "The webhook URL carries an AES-256-GCM token (DIALER_DEMO_SECRET) with FSM state and LLM config."
    }, null, 2));
    record("Twilio outbound call starts with the visitor's credentials", "The relay calls Twilio's Calls API with a webhook URL whose encrypted session token carries FSM state and LLM configuration. Twilio auth tokens and model keys are never stored.", 3400);

    cur.phone = { status: "Answered - Twilio requests TwiML", detail: "<Gather> + <Say>", state: "answered" };
    cur.active = true;
    cur.status = "Live";
    cur.statusKind = "live";
    add("system", "Twilio answered the call and fetched the webhook TwiML.");
    add("assistant", C.initialGreeting("es"));
    setInspector("POST /api/ai-dialer/twilio-voice?token=<encrypted>", "<Response><Gather input=\"speech\" language=\"es-MX\" speechTimeout=\"auto\" action=\"https://.../api/ai-dialer/twilio-turn?token=<encrypted>\" method=\"POST\"><Say voice=\"Polly.Mia\" language=\"es-MX\">" + xmlEscape(C.initialGreeting("es")) + "</Say></Gather><Say voice=\"Polly.Mia\" language=\"es-MX\">...</Say></Response>");
    record("Phone answers: Twilio speaks the greeting and listens", "Twilio handles speech recognition and voice with <Gather>/<Say>; no WebSocket media stream is needed, so the flow fits Vercel serverless functions. The scripted tour runs the FSM with the offline persona; the live function uses your configured LLM.", 3600);

    r = await C.runTurn(cur.state, "No, no quiero", { mode: "offline" });
    cur.state = r.state;
    cur.phone = { status: "Connected - turn 1 complete", detail: "SpeechResult -> FSM -> next <Gather>", state: "connected" };
    add("user", "No, no quiero (SpeechResult)");
    add("assistant", r.response);
    setInspector("POST /api/ai-dialer/twilio-turn?token=<encrypted>", "Twilio form: SpeechResult=No, no quiero\n\nFSM: branch_2_reject_initial -> discount_offered=true -> offer_discount\n\n<Response><Gather input=\"speech\" language=\"es-MX\" speechTimeout=\"auto\" action=\"https://.../api/ai-dialer/twilio-turn?token=<fresh encrypted token>\" method=\"POST\"><Say voice=\"Polly.Mia\" language=\"es-MX\">" + xmlEscape(r.response) + "</Say></Gather><Say voice=\"Polly.Mia\" language=\"es-MX\">...</Say></Response>");
    record("First phone turn: rejection triggers the discount offer", "Each Twilio webhook decrypts state, runs one FSM turn and returns TwiML with a fresh encrypted token for the next turn.", 3400);

    r = await C.runTurn(cur.state, "Bueno dale, me interesa", { mode: "offline" });
    cur.state = r.state;
    cur.phone = { status: "Call ended - terminal state", detail: "Outcome " + cur.state.outcome, state: "ended" };
    cur.active = false;
    cur.status = "Ended";
    cur.statusKind = "ended";
    cur.summary = "Twilio call - outcome " + cur.state.outcome + " after " + cur.state.turnCount + " turns.";
    add("user", "Bueno dale, me interesa (SpeechResult)");
    add("assistant", r.response);
    setInspector("POST /api/ai-dialer/twilio-turn -> terminal", "SpeechResult=Bueno dale, me interesa\n\n<Response><Say voice=\"Polly.Mia\" language=\"es-MX\">" + xmlEscape(r.response) + "</Say><Hangup/></Response>");
    record("Customer accepts: Twilio says goodbye and hangs up", "The FSM returns is_terminal=true and the webhook answers with <Say> + <Hangup/>. The live Twilio path needs DIALER_DEMO_SECRET in the Vercel project environment variables.", 3600);

    // ------------------------------------------------------------------
    // 7. Reports & sentiment analysis (synthetic dataset)
    // ------------------------------------------------------------------
    var syntheticCalls = A.enrichCalls(A.syntheticCalls());
    var callOne = syntheticCalls[0];
    var callCompliance = syntheticCalls[6];
    var callRetry = syntheticCalls[7];

    start("reports", {
      view: "reports",
      reportUrl: "../reports/?embed=1&focus=campaign",
      provider: {
        brain: "reports page (embedded)",
        stt: "cost_tracker.py rates",
        tts: "sentiment_analyzer.py heuristic",
        telephony: "8 synthetic calls",
      },
      state: Object.assign(C.newState("es"), {
        currentState: "transferring_to_human",
        discountOffered: true,
        turnCount: 3,
        isTerminal: true,
        outcome: callOne.outcome,
        lastAction: "TRANSFER_TO_AGENT",
      }),
    });
    record("Campaign report from synthetic calls", "This embedded view is the actual synthetic Reports page: campaign KPIs, outcome and sentiment charts, and the itemized cost breakdown computed in the browser with the repo's cost rates.", 5600);

    cur.reportUrl = "../reports/?embed=1&focus=detail&call=" + encodeURIComponent(callOne.call_id);
    record("Per-call sentiment trajectory and objections", "The embedded report page is focused on synthetic call " + callOne.call_id + ": Start/Mid/End trajectory, objections, compliance audit, itemized cost, usage and transcript, with the CRM webhook alongside.", 5600);

    cur.reportUrl = "../reports/?embed=1&focus=detail&call=" + encodeURIComponent(callCompliance.call_id);
    record("Compliance audit flags a repeated discount", "Synthetic call " + callCompliance.call_id + " intentionally offers the 10% discount twice; the embedded report page flags the compliance audit and explains the violation.", 5600);

    cur.reportUrl = "../reports/?embed=1&focus=webhook&call=" + encodeURIComponent(callRetry.call_id);
    record("CRM webhook payload and durable outbox", "Focused on the webhook panel: the signed call.completed payload, the selected call's retry state, and the outbox status across all synthetic calls (delivered, retried, retrying).", 5600);

    // ------------------------------------------------------------------
    // 8. Explore the full reports page and next steps
    // ------------------------------------------------------------------
    start("summary", {
      view: "reports",
      reportUrl: "../reports/?embed=1",
      provider: {
        brain: "full reports page (embedded)",
        stt: "campaign + call log + detail",
        tts: "webhook + outbox",
        telephony: "8 synthetic calls",
      },
    });
    record("Explore the full synthetic reports page", "This is the real Reports page embedded with no focus filter: browse the campaign summary, filter the call log, open any call report, and inspect webhook payloads and outbox states. Use the link above the frame to open it full-page.", 6000);

    cur.reportUrl = "../reports/?embed=1";
    record("Tour complete - open the live demo or the reports page", "All demo features are covered: offline FSM calls, LLM and tool gating, English callbacks, Whisper + Kokoro, OpenAI Realtime, Twilio live calls, and the synthetic reports with sentiment analysis, compliance audit and CRM outbox. Open the live demo for your own keys or the full Reports page to interact with the data.", 6000);

    return steps;
  }

  var steps = [];
  var index = 0;
  var playing = false;
  var speed = 1;
  var timer = null;
  var soundEnabled = true;
  var scheduleToken = 0;
  var audioToken = 0;
  var voicesCache = [];

  function cleanSpeechText(text) {
    return String(text || "").replace(/\s*\([^)]*\)\s*$/, "").trim();
  }

  function annotateSpeech(allSteps) {
    var prev = [];
    var prevChapter = null;
    allSteps.forEach(function (step) {
      if (step.chapter !== prevChapter) {
        prev = [];
        prevChapter = step.chapter;
      }
      var t = step.transcript || [];
      var common = 0;
      while (common < prev.length && common < t.length && prev[common].role === t[common].role && prev[common].text === t[common].text) {
        common++;
      }
      var events = [];
      for (var i = common; i < t.length; i++) {
        if ((t[i].role === "assistant" || t[i].role === "user") && t[i].text) {
          var text = cleanSpeechText(t[i].text);
          if (text) events.push({ index: i, role: t[i].role, text: text });
        }
      }
      step.voiceEvents = events;
      prev = t;
    });
  }

  function $(id) { return document.getElementById(id); }

  function chaptersWithIndices() {
    return CHAPTERS.map(function (ch, i) {
      var first = -1;
      var count = 0;
      for (var j = 0; j < steps.length; j++) {
        if (steps[j].chapter === ch.id) {
          if (first === -1) first = j;
          count++;
        }
      }
      return { id: ch.id, title: ch.title, feature: ch.feature, index: i, first: first, count: count };
    });
  }

  function renderChapters(activeChapter, currentIdx) {
    var list = $("chapterList");
    var meta = chaptersWithIndices();
    list.innerHTML = "";
    meta.forEach(function (ch) {
      var li = document.createElement("li");
      li.className = "chapter-item";
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chapter-btn";
      if (ch.id === activeChapter) btn.classList.add("active");
      if (ch.index < currentIdx) btn.classList.add("done");
      var num = document.createElement("span");
      num.className = "num";
      num.textContent = ch.index < currentIdx ? "✓" : String(ch.index + 1);
      var text = document.createElement("span");
      var ct = document.createElement("span");
      ct.className = "ct";
      ct.textContent = ch.title;
      var cf = document.createElement("span");
      cf.className = "cf";
      cf.textContent = ch.feature;
      text.appendChild(ct);
      text.appendChild(cf);
      btn.appendChild(num);
      btn.appendChild(text);
      btn.addEventListener("click", function () {
        if (ch.first >= 0) goTo(ch.first, false);
      });
      li.appendChild(btn);
      list.appendChild(li);
    });
  }

  function renderBubble(entry) {
    var bubble = document.createElement("div");
    bubble.className = "bubble " + (entry.role || "system");
    var who = document.createElement("span");
    who.className = "who";
    who.textContent = entry.role === "assistant" ? "SARA" : (entry.role === "user" ? "Customer" : "System");
    var text = document.createElement("span");
    text.className = "bubble-text";
    text.textContent = entry.text;
    bubble.appendChild(who);
    bubble.appendChild(text);
    return bubble;
  }

  function renderStep() {
    var step = steps[index];
    if (!step) return;
    var meta = chaptersWithIndices();
    var ci = 0;
    for (var i = 0; i < meta.length; i++) if (meta[i].id === step.chapter) ci = meta[i].index;

    var isReports = step.view === "reports";
    $("providerStrip").classList.toggle("hidden", isReports);
    $("stageGrid").classList.toggle("hidden", isReports);
    var reportView = $("reportView");
    reportView.classList.toggle("hidden", !isReports);
    if (isReports) {
      var reportUrl = step.reportUrl || "../reports/?embed=1";
      $("reportViewLabel").textContent = step.title;
      $("reportOpenLink").href = reportUrl;
      var frame = $("reportFrame");
      if (frame.getAttribute("data-src") !== reportUrl) {
        frame.setAttribute("data-src", reportUrl);
        frame.src = reportUrl;
      }
    }

    $("chapterBadge").textContent = "Chapter " + (ci + 1) + " / " + CHAPTERS.length;
    $("stepTitle").textContent = step.title;
    $("stepNote").textContent = step.note;
    $("stepCounter").textContent = (index + 1) + " / " + steps.length;
    $("progressBar").style.width = Math.round(((index + 1) / steps.length) * 100) + "%";

    var strip = $("providerStrip");
    strip.innerHTML = "";
    [
      ["Brain", step.provider.brain],
      ["Speech-to-text", step.provider.stt],
      ["Text-to-speech", step.provider.tts],
      ["Telephony", step.provider.telephony],
    ].forEach(function (pair) {
      var card = document.createElement("div");
      card.className = "provider-card";
      var k = document.createElement("span");
      k.className = "k";
      k.textContent = pair[0];
      var v = document.createElement("span");
      v.className = "v";
      v.title = pair[1];
      v.textContent = pair[1];
      card.appendChild(k);
      card.appendChild(v);
      strip.appendChild(card);
    });

    var state = step.state || C.newState("es");
    $("stState").textContent = state.currentState || "—";
    $("stDiscount").textContent = state.discountOffered ? "true" : "false";
    $("stTurns").textContent = String(state.turnCount || 0);
    $("stAction").textContent = state.lastAction || "—";

    var statusEl = $("callStatus");
    statusEl.className = "pill pill-" + (step.statusKind || "idle");
    statusEl.textContent = step.status || "Idle";

    var chips = $("allowedBranches");
    chips.innerHTML = "";
    var allowed = C.getAllowedBranches(state.currentState, state.discountOffered);
    [C.BranchId.BRANCH_1_ACCEPT, C.BranchId.BRANCH_2_REJECT_INITIAL, C.BranchId.BRANCH_3_BUSY, C.BranchId.BRANCH_4_OFF_TOPIC, C.BranchId.BRANCH_5_REJECT_DISCOUNT].forEach(function (branch) {
      var span = document.createElement("span");
      span.textContent = branch.replace("branch_", "B");
      if (allowed.indexOf(branch) === -1) span.className = "blocked";
      else span.className = "branch-ok";
      chips.appendChild(span);
    });

    var fallback = $("fallbackNote");
    if (step.fallbackNote) {
      fallback.textContent = step.fallbackNote;
      fallback.classList.remove("hidden");
    } else {
      fallback.classList.add("hidden");
    }

    var phone = $("phone");
    if (step.phone) {
      phone.classList.remove("hidden");
      phone.classList.toggle("ended", step.phone.state === "ended");
      $("phoneStatus").textContent = step.phone.status;
      $("phoneDetail").textContent = step.phone.detail;
    } else {
      phone.classList.add("hidden");
    }

    var transcript = $("transcript");
    transcript.innerHTML = "";
    (step.transcript || []).forEach(function (entry) {
      transcript.appendChild(renderBubble(entry));
    });
    transcript.scrollTop = transcript.scrollHeight;

    var wave = $("wave");
    if (step.wave) {
      if (!wave.children.length) {
        for (var b = 0; b < 28; b++) {
          var bar = document.createElement("span");
          bar.style.animationDelay = ((b % 7) * 0.09) + "s";
          bar.style.animationDuration = (0.65 + (b % 5) * 0.07) + "s";
          wave.appendChild(bar);
        }
      }
      wave.classList.remove("hidden");
    } else {
      wave.classList.add("hidden");
    }

    var summary = $("summary");
    if (step.summary) {
      summary.textContent = "Call summary: " + step.summary;
      summary.classList.remove("hidden");
    } else {
      summary.classList.add("hidden");
    }

    $("payloadTitle").textContent = (step.inspector && step.inspector.title) || "Scripted payload";
    $("payloadBody").textContent = (step.inspector && step.inspector.body) || "";

    renderChapters(step.chapter, ci);
    updatePlayButton();
  }

  function updatePlayButton() {
    var btn = $("playBtn");
    if (playing) btn.textContent = "Pause";
    else if (index >= steps.length - 1) btn.textContent = "Replay";
    else btn.textContent = "Play";
  }

  function clearSpeakingBubbles() {
    var active = document.querySelectorAll("#transcript .bubble.speaking");
    active.forEach(function (el) { el.classList.remove("speaking"); });
  }

  function cancelSpeech() {
    audioToken++;
    if ("speechSynthesis" in window) {
      try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    }
    clearSpeakingBubbles();
  }

  function speakCurrentStep(onDone) {
    cancelSpeech();
    var myToken = audioToken;
    var step = steps[index];
    var events = (step && step.voiceEvents) || [];
    if (!soundEnabled || !events.length || !("speechSynthesis" in window) || !window.SpeechSynthesisUtterance) {
      if (onDone) onDone(false);
      return;
    }
    var V = window.DialerVoice;
    var lang = (step.state && step.state.language === "en") ? "en" : "es";
    var langCode = V ? V.speechLang(lang) : (lang === "en" ? "en-US" : "es-AR");
    var voiceSet = V ? V.pickVoices(lang) : { sara: null, caller: null, same: true };
    if (!voicesCache.length) {
      try { voicesCache = window.speechSynthesis.getVoices() || []; } catch (e) { voicesCache = []; }
    }
    var bubbles = document.querySelectorAll("#transcript .bubble");
    var baseRate = Math.min(1.6, Math.max(0.8, 0.95 * Math.sqrt(speed)));
    var queue = [];
    events.forEach(function (ev) {
      var basePitch = voiceSet.same
        ? (ev.role === "assistant" ? 1.12 : 0.72)
        : (ev.role === "assistant" ? 1.0 : 0.9);
      var segments = V
        ? V.segmentsFor(ev.role, ev.text, lang, { baseRate: baseRate, basePitch: basePitch })
        : [{ text: ev.text, pitch: basePitch, rate: baseRate, volume: 1 }];
      segments.forEach(function (seg) {
        queue.push({
          text: seg.text,
          pitch: Math.min(2, Math.max(0.1, seg.pitch)),
          rate: Math.min(2.2, Math.max(0.5, seg.rate)),
          volume: seg.volume,
          role: ev.role,
          index: ev.index,
        });
      });
    });
    var idx = 0;

    function finish() {
      if (myToken !== audioToken) return;
      if (onDone) onDone(true);
    }

    function next() {
      if (myToken !== audioToken) return;
      if (idx >= queue.length) {
        finish();
        return;
      }
      var item = queue[idx++];
      var utterance = new SpeechSynthesisUtterance(item.text);
      var voice = item.role === "assistant" ? voiceSet.sara : voiceSet.caller;
      var roleLang = voice && voice.lang ? voice.lang : (item.role === "assistant" ? voiceSet.lang : voiceSet.callerLang) || langCode;
      utterance.lang = roleLang;
      if (voice) utterance.voice = voice;
      utterance.rate = item.rate;
      utterance.pitch = item.pitch;
      utterance.volume = item.volume;
      var el = bubbles[item.index] || null;
      if (el) el.classList.add("speaking");
      var finished = false;
      var safety = null;
      function doneOne() {
        if (finished) return;
        finished = true;
        if (safety) clearTimeout(safety);
        if (el) el.classList.remove("speaking");
        if (myToken !== audioToken) return;
        next();
      }
      utterance.onend = doneOne;
      utterance.onerror = doneOne;
      safety = setTimeout(doneOne, Math.max(3500, Math.min(25000, item.text.length * 110 + 2500)));
      try {
        window.speechSynthesis.speak(utterance);
      } catch (e) {
        doneOne();
      }
    }
    next();
  }

  function clearSchedule() {
    scheduleToken++;
    if (timer) { clearTimeout(timer); timer = null; }
  }

  function advance() {
    if (index < steps.length - 1) {
      index += 1;
      renderStep();
      schedule();
    }
  }

  function schedule() {
    if (timer) { clearTimeout(timer); timer = null; }
    var token = ++scheduleToken;
    if (!playing || index >= steps.length - 1) {
      cancelSpeech();
      return;
    }
    var step = steps[index];
    var minDelay = Math.max(700, step.ms / speed);
    var hasSpeech = soundEnabled && step.voiceEvents && step.voiceEvents.length > 0 && ("speechSynthesis" in window);
    if (!hasSpeech) {
      cancelSpeech();
      timer = setTimeout(function () {
        if (!playing || token !== scheduleToken) return;
        timer = null;
        advance();
      }, minDelay);
      return;
    }
    speakCurrentStep(function (didSpeak) {
      if (token !== scheduleToken) return;
      var delay = didSpeak ? Math.max(550, 700 / speed) : minDelay;
      timer = setTimeout(function () {
        if (!playing || token !== scheduleToken) return;
        timer = null;
        advance();
      }, delay);
    });
  }

  function setPlaying(next) {
    if (!next) {
      playing = false;
      clearSchedule();
      cancelSpeech();
      updatePlayButton();
      return;
    }
    if (index >= steps.length - 1) {
      index = 0;
      renderStep();
    }
    playing = true;
    updatePlayButton();
    schedule();
  }

  function goTo(newIndex, shouldPlay) {
    if (newIndex < 0) newIndex = 0;
    if (newIndex > steps.length - 1) newIndex = steps.length - 1;
    clearSchedule();
    cancelSpeech();
    index = newIndex;
    playing = !!shouldPlay;
    renderStep();
    if (playing) schedule();
    else if (soundEnabled) speakCurrentStep(function () { /* manual jump: speak once */ });
    updatePlayButton();
  }

  function stepNext() {
    clearSchedule();
    cancelSpeech();
    playing = false;
    if (index < steps.length - 1) index += 1;
    renderStep();
    updatePlayButton();
    if (soundEnabled) speakCurrentStep(function () { /* single-shot on manual step */ });
  }

  function bindControls() {
    $("playBtn").addEventListener("click", function () { setPlaying(!playing); });
    $("restartBtn").addEventListener("click", function () { goTo(0, true); });
    $("nextBtn").addEventListener("click", stepNext);
    $("speed").addEventListener("change", function () {
      speed = parseFloat($("speed").value) || 1;
      if (playing) schedule();
    });
    $("soundToggle").addEventListener("change", function () {
      soundEnabled = $("soundToggle").checked;
      if (!soundEnabled) cancelSpeech();
      if (playing) schedule();
      else if (soundEnabled) speakCurrentStep(function () { /* speak once when re-enabled */ });
    });
  }

  async function init() {
    try {
      var params = new URLSearchParams(window.location.search);
      playing = params.get("autoplay") === "1";
      if (params.get("sound") === "0") {
        soundEnabled = false;
        $("soundToggle").checked = false;
      }
      if (params.get("speed")) {
        var sp = parseFloat(params.get("speed"));
        if (sp > 0) speed = sp;
      }
      if (params.get("step")) {
        var startAt = parseInt(params.get("step"), 10);
        if (!Number.isNaN(startAt)) index = startAt;
      }
      if ("speechSynthesis" in window) {
        try { voicesCache = window.speechSynthesis.getVoices() || []; } catch (e) { voicesCache = []; }
        window.speechSynthesis.onvoiceschanged = function () {
          try { voicesCache = window.speechSynthesis.getVoices() || []; } catch (e) { voicesCache = []; }
        };
      }
      steps = await buildScript();
      annotateSpeech(steps);
      if (index < 0) index = 0;
      if (index > steps.length - 1) index = steps.length - 1;
      $("speed").value = String(speed);
      bindControls();
      renderStep();
      if (playing) schedule();
      window.__scriptedDemo = {
        stepCount: steps.length,
        get index() { return index; },
        get playing() { return playing; },
        get soundEnabled() { return soundEnabled; },
        goTo: goTo,
        next: stepNext,
        setPlaying: setPlaying,
        speakCurrentStep: speakCurrentStep,
        steps: steps,
      };
    } catch (err) {
      $("stepTitle").textContent = "Scripted tour failed to load";
      $("stepNote").textContent = err && err.message ? err.message : String(err);
      $("payloadBody").textContent = err && err.stack ? err.stack : "";
      console.error(err);
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
