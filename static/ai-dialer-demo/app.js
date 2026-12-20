(function () {
  "use strict";

  var C = window.DialerCore;
  var STORAGE_KEY = "sara-ai-dialer-demo-settings-v1";

  function $(id) { return document.getElementById(id); }

  var FIELD_IDS = [
    "language", "brainMode",
    "llmTransport", "llmBaseUrl", "llmModel", "llmApiKey",
    "rtEndpoint", "rtModel", "rtApiKey", "rtVoice",
    "sttMode", "sttTransport", "sttEndpoint", "sttModel", "sttApiKey",
    "ttsMode", "ttsTransport", "ttsEndpoint", "ttsModel", "ttsVoice", "ttsFormat", "ttsSampleRate", "ttsApiKey", "ttsBrowserVoice",
    "rememberKeys",
    "twSid", "twToken", "twFrom", "twTo",
  ];

  var settings = {};
  var call = {
    active: false,
    busy: false,
    state: null,
    startedAt: 0,
    usage: { prompt_tokens: 0, completion_tokens: 0 },
    audio: null,
    audioUrl: null,
    transcriptEl: null,
    realtime: null,
    mediaRecorder: null,
    mediaStream: null,
    recordChunks: [],
    recordTimer: null,
    recognition: null,
    fallbackReason: null,
  };

  function readSettings() {
    var out = {};
    FIELD_IDS.forEach(function (id) {
      var el = $(id);
      if (!el) return;
      if (el.type === "checkbox") out[id] = !!el.checked;
      else out[id] = el.value;
    });
    return out;
  }

  function applySettingsToForm(saved) {
    if (!saved || typeof saved !== "object") return;
    FIELD_IDS.forEach(function (id) {
      var el = $(id);
      if (!el || !(id in saved)) return;
      if (el.type === "checkbox") el.checked = !!saved[id];
      else el.value = saved[id] == null ? "" : String(saved[id]);
    });
  }

  function persistSettings() {
    settings = readSettings();
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
      if (settings.rememberKeys) localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
      else localStorage.removeItem(STORAGE_KEY);
    } catch (e) { /* storage can be blocked; the demo still works in memory */ }
  }

  function loadSettings() {
    var raw = null;
    try {
      raw = localStorage.getItem(STORAGE_KEY) || sessionStorage.getItem(STORAGE_KEY);
    } catch (e) { raw = null; }
    if (raw) {
      try { applySettingsToForm(JSON.parse(raw)); } catch (e) { /* ignore corrupt storage */ }
    }
    settings = readSettings();
  }

  function syncVisibility() {
    settings = readSettings();
    var brain = settings.brainMode;
    $("llmFields").classList.toggle("hidden", brain !== "openai-compatible");
    $("realtimeFields").classList.toggle("hidden", brain !== "realtime");
    $("sttFields").classList.toggle("hidden", brain === "realtime");
    $("ttsFields").classList.toggle("hidden", brain === "realtime");

    var sttDetail = $("sttDetail");
    if (sttDetail) sttDetail.classList.toggle("hidden", settings.sttMode !== "whisper");
    var ttsDetail = $("ttsDetail");
    if (ttsDetail) ttsDetail.classList.toggle("hidden", settings.ttsMode === "browser" || settings.ttsMode === "text");
    var testVoice = $("testVoiceBtn");
    if (testVoice) testVoice.classList.toggle("hidden", brain === "realtime" || settings.ttsMode === "text");
    var browserVoiceWrap = $("browserVoiceWrap");
    if (browserVoiceWrap) browserVoiceWrap.classList.toggle("hidden", brain === "realtime" || settings.ttsMode !== "browser");
    if (brain !== "realtime" && settings.ttsMode === "browser") populateBrowserVoices();

    var realtime = brain === "realtime";
    $("chatForm").classList.toggle("hidden", realtime);
    $("micBtn").classList.toggle("hidden", realtime);
    $("startBtn").textContent = realtime ? "Start Realtime call" : "Start call";

    var micHint = $("micHint");
    if (realtime) {
      micHint.textContent = "Realtime mode streams your microphone over WebRTC while the call is active. Use End call to stop.";
    } else if (settings.sttMode === "browser") {
      micHint.textContent = "Push to talk uses the browser Web Speech API (Chromium-based browsers). You can always type instead.";
    } else if (settings.sttMode === "whisper") {
      micHint.textContent = "Push to talk records a short clip and sends it to your transcription endpoint; press again to stop and transcribe.";
    } else {
      micHint.textContent = "Text-only input is active. Type your reply in the box below.";
    }
    refreshButtons();
  }

  function refreshButtons() {
    var active = call.active;
    var realtime = settings.brainMode === "realtime";
    $("startBtn").disabled = active;
    $("endBtn").disabled = !active;
    var canInput = active && !call.busy && !realtime;
    $("userText").disabled = !canInput;
    $("sendBtn").disabled = !canInput;
    var canMic = active && !call.busy && !realtime && settings.sttMode !== "text";
    var mic = $("micBtn");
    mic.disabled = !canMic;
    if (settings.sttMode === "whisper" && call.mediaRecorder && call.mediaRecorder.state === "recording") {
      mic.textContent = "Stop & transcribe";
      mic.classList.add("recording");
    } else if (settings.sttMode === "browser" && call.recognition) {
      mic.textContent = "Listening...";
      mic.classList.add("recording");
    } else {
      mic.textContent = "Push to talk";
      mic.classList.remove("recording");
    }
  }

  function setStatus(kind, text) {
    var el = $("callStatus");
    el.className = "pill pill-" + kind;
    el.textContent = text;
  }

  function addBubble(role, text) {
    var box = $("transcript");
    var empty = box.querySelector(".empty-chat");
    if (empty) empty.remove();
    var bubble = document.createElement("div");
    bubble.className = "bubble " + role;
    var who = document.createElement("span");
    who.className = "who";
    who.textContent = role === "assistant" ? "SARA" : (role === "user" ? "Customer" : "System");
    bubble.appendChild(who);
    var body = document.createElement("span");
    body.className = "bubble-text";
    body.textContent = text;
    bubble.appendChild(body);
    box.appendChild(bubble);
    box.scrollTop = box.scrollHeight;
    return bubble;
  }

  function clearTranscript() {
    $("transcript").innerHTML = '<div class="empty-chat">Start a call to hear SARA\'s opening line. You can speak through the mic or type below.</div>';
  }

  function updateInspector() {
    var state = call.state || C.newState(settings.language);
    $("stState").textContent = state.currentState || "—";
    $("stDiscount").textContent = state.discountOffered ? "true" : "false";
    $("stTurns").textContent = String(state.turnCount || 0);
    $("stAction").textContent = state.lastAction || "—";
    var allowed = C.getAllowedBranches(state.currentState, state.discountOffered);
    var chips = $("allowedBranches");
    chips.innerHTML = "";
    var all = [C.BranchId.BRANCH_1_ACCEPT, C.BranchId.BRANCH_2_REJECT_INITIAL, C.BranchId.BRANCH_3_BUSY, C.BranchId.BRANCH_4_OFF_TOPIC, C.BranchId.BRANCH_5_REJECT_DISCOUNT];
    all.forEach(function (branch) {
      var span = document.createElement("span");
      span.textContent = branch.replace("branch_", "B");
      if (allowed.indexOf(branch) === -1) span.className = "blocked";
      chips.appendChild(span);
    });
    var note = $("fallbackNote");
    if (call.fallbackReason) {
      note.textContent = call.fallbackReason;
      note.classList.remove("hidden");
    } else {
      note.classList.add("hidden");
    }
  }

  function showSummary() {
    var el = $("summary");
    var state = call.state || C.newState(settings.language);
    var seconds = call.startedAt ? Math.max(0, (Date.now() - call.startedAt) / 1000) : 0;
    var tokens = (call.usage.prompt_tokens || 0) + (call.usage.completion_tokens || 0);
    var isRealtime = settings.brainMode === "realtime";
    el.innerHTML = "";
    var strong = document.createElement("strong");
    strong.textContent = "Call summary: ";
    el.appendChild(strong);
    el.appendChild(document.createTextNode(
      (isRealtime ? "Realtime" : "Browser") + " call, " + seconds.toFixed(1) + "s, " +
      (state.turnCount || 0) + " turn(s), state " + (state.currentState || "—") +
      ", outcome " + (state.outcome || "in_progress") +
      (isRealtime ? "." : (", tokens " + tokens + "."))
    ));
    el.classList.remove("hidden");
  }

  function hideSummary() { $("summary").classList.add("hidden"); }

  function stopAudio() {
    browserSpeechToken++;
    if ("speechSynthesis" in window) {
      try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    }
    if (call.audio) {
      try { call.audio.pause(); } catch (e) { /* ignore */ }
      call.audio = null;
    }
    if (call.audioUrl) {
      try { URL.revokeObjectURL(call.audioUrl); } catch (e) { /* ignore */ }
      call.audioUrl = null;
    }
  }

  function base64ToArrayBuffer(b64) {
    var binary = atob(b64);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }

  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var result = String(reader.result || "");
        var idx = result.indexOf(",");
        resolve(idx === -1 ? result : result.slice(idx + 1));
      };
      reader.onerror = function () { reject(new Error("Could not read audio clip")); };
      reader.readAsDataURL(blob);
    });
  }

  function pcm16ToWavBlob(arrayBuffer, sampleRate) {
    var pcm = new Uint8Array(arrayBuffer);
    var dataLength = pcm.length - (pcm.length % 2);
    var buffer = new ArrayBuffer(44 + dataLength);
    var view = new DataView(buffer);
    function writeStr(offset, s) { for (var i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i)); }
    var rate = sampleRate || 24000;
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + dataLength, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, dataLength, true);
    new Uint8Array(buffer, 44).set(pcm.subarray(0, dataLength));
    return new Blob([buffer], { type: "audio/wav" });
  }

  function playAudio(arrayBuffer, contentType, format, sampleRate) {
    stopAudio();
    var fmt = String(format || "").toLowerCase();
    var ct = String(contentType || "").toLowerCase();
    var blob;
    if (fmt === "pcm" || ct.indexOf("pcm") !== -1 || ct.indexOf("octet-stream") !== -1) {
      blob = pcm16ToWavBlob(arrayBuffer, sampleRate || 24000);
    } else {
      var type = contentType || (fmt === "mp3" ? "audio/mpeg" : "audio/wav");
      blob = new Blob([arrayBuffer], { type: type });
    }
    var url = URL.createObjectURL(blob);
    call.audioUrl = url;
    var audio = new Audio(url);
    call.audio = audio;
    audio.onended = function () { stopAudio(); };
    audio.play().catch(function () { /* autoplay policy or decode error; no-op */ });
  }

  var browserSpeechToken = 0;

  function populateBrowserVoices() {
    var sel = $("ttsBrowserVoice");
    if (!sel) return;
    var V = window.DialerVoice;
    var voices = V ? V.listVoices(settings.language) : [];
    var saved = settings.ttsBrowserVoice || sel.value || "";
    var sig = settings.language + "|" + voices.map(function (v) { return v.name; }).join("|");
    if (sel.getAttribute("data-sig") !== sig) {
      sel.setAttribute("data-sig", sig);
      sel.innerHTML = '<option value="">Auto (prefer natural voices)</option>';
      voices.forEach(function (v) {
        var opt = document.createElement("option");
        opt.value = v.name;
        opt.textContent = v.label;
        sel.appendChild(opt);
      });
    }
    var found = false;
    for (var i = 0; i < sel.options.length; i++) if (sel.options[i].value === saved) found = true;
    sel.value = found ? saved : "";
    settings.ttsBrowserVoice = sel.value;
  }

  function speakBrowser(text) {
    return new Promise(function (resolve) {
      if (!("speechSynthesis" in window) || !window.SpeechSynthesisUtterance) { resolve(); return; }
      var V = window.DialerVoice;
      var lang = settings.language;
      var voiceSet = V ? V.pickVoices(lang, settings.ttsBrowserVoice) : { sara: null, same: true };
      var basePitch = voiceSet.same ? 1.12 : 1.0;
      var segments = V
        ? V.segmentsFor("assistant", text, lang, { baseRate: 1.0, basePitch: basePitch })
        : [{ text: text, pitch: 1.0, rate: 1.0, volume: 1 }];
      var myToken = ++browserSpeechToken;
      try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
      var idx = 0;
      function finish() {
        if (myToken === browserSpeechToken) resolve();
      }
      function nextSegment() {
        if (myToken !== browserSpeechToken) return;
        if (idx >= segments.length) { finish(); return; }
        var seg = segments[idx++];
        var utterance = new SpeechSynthesisUtterance(seg.text);
        var saraVoice = voiceSet.sara;
        utterance.lang = (saraVoice && saraVoice.lang)
          ? saraVoice.lang
          : (voiceSet.lang || (V ? V.speechLang(lang) : (lang === "es" ? "es-AR" : "en-US")));
        if (saraVoice) utterance.voice = saraVoice;
        utterance.rate = Math.min(2, Math.max(0.5, seg.rate));
        utterance.pitch = Math.min(2, Math.max(0.1, seg.pitch));
        utterance.volume = seg.volume == null ? 1 : seg.volume;
        var finished = false;
        var safety = null;
        function doneOne() {
          if (finished) return;
          finished = true;
          if (safety) clearTimeout(safety);
          if (myToken !== browserSpeechToken) return;
          nextSegment();
        }
        utterance.onend = doneOne;
        utterance.onerror = doneOne;
        safety = setTimeout(doneOne, Math.max(3500, Math.min(25000, seg.text.length * 110 + 2500)));
        try {
          window.speechSynthesis.speak(utterance);
        } catch (e) {
          doneOne();
        }
      }
      nextSegment();
    });
  }

  function apiPost(path, payload) {
    return fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        if (!res.ok || !data || data.ok === false) {
          var message = data && data.error ? data.error : ("Request failed (" + res.status + ")");
          throw new Error(message);
        }
        return data;
      });
    });
  }

  function apiPostText(path, payload) {
    return fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).then(function (res) {
      return res.text().then(function (text) {
        if (!res.ok) {
          var message = "Request failed (" + res.status + ")";
          try {
            var parsed = JSON.parse(text);
            if (parsed && parsed.error) message = parsed.error;
          } catch (e) { if (text) message = text.slice(0, 300); }
          throw new Error(message);
        }
        return text;
      });
    });
  }

  function buildLlmConfig() {
    if (settings.brainMode === "openai-compatible" && settings.llmBaseUrl && settings.llmModel) {
      return {
        mode: "openai-compatible",
        baseUrl: settings.llmBaseUrl,
        model: settings.llmModel,
        apiKey: settings.llmApiKey,
        timeoutMs: 30000,
      };
    }
    return { mode: "offline" };
  }

  function buildSttConfig() {
    return {
      endpointUrl: settings.sttEndpoint,
      model: settings.sttModel || "whisper-1",
      apiKey: settings.sttApiKey,
      timeoutMs: 60000,
    };
  }

  function buildTtsConfig() {
    var kind = settings.ttsMode === "kokoro" ? "kokoro" : "openai";
    return {
      kind: kind,
      endpointUrl: settings.ttsEndpoint,
      model: settings.ttsModel || (kind === "kokoro" ? "kokoro" : "tts-1"),
      voice: settings.ttsVoice || (kind === "kokoro" ? (settings.language === "es" ? "ef_dora" : "af_sarah") : "alloy"),
      responseFormat: settings.ttsFormat || (kind === "kokoro" ? "pcm" : "mp3"),
      sampleRate: Number(settings.ttsSampleRate) || 24000,
      apiKey: settings.ttsApiKey,
      timeoutMs: 60000,
    };
  }

  async function speak(text) {
    if (!text || settings.brainMode === "realtime" || settings.ttsMode === "text") return;
    stopAudio();
    try {
      if (settings.ttsMode === "browser") {
        await speakBrowser(text);
        return;
      }
      var cfg = buildTtsConfig();
      var bytes;
      var contentType = "";
      var format = cfg.responseFormat;
      var sampleRate = cfg.sampleRate;
      if (settings.ttsTransport === "proxy") {
        var data = await apiPost("/api/ai-dialer/tts", {
          text: text,
          language: settings.language,
          config: {
            kind: cfg.kind,
            endpointUrl: cfg.endpointUrl,
            model: cfg.model,
            voice: cfg.voice,
            responseFormat: cfg.responseFormat,
            sampleRate: cfg.sampleRate,
            apiKey: cfg.apiKey,
          },
        });
        bytes = base64ToArrayBuffer(data.audioBase64);
        contentType = data.contentType || "";
        format = data.format || cfg.responseFormat;
        sampleRate = Number(data.sampleRate) || cfg.sampleRate;
      } else {
        var result = await window.DialerCore.synthesizeSpeech(cfg, text, settings.language);
        bytes = result.audio;
        contentType = result.contentType || "";
        format = result.format || cfg.responseFormat;
        sampleRate = result.sampleRate || cfg.sampleRate;
      }
      playAudio(bytes, contentType, format, sampleRate);
    } catch (err) {
      addBubble("system", "TTS failed (" + err.message + "); using the browser voice.");
      await speakBrowser(text);
    }
  }

  async function startCall() {
    if (call.active) return;
    stopAudio();
    call.active = true;
    call.busy = false;
    call.startedAt = Date.now();
    call.usage = { prompt_tokens: 0, completion_tokens: 0 };
    call.state = C.newState(settings.language);
    call.fallbackReason = null;
    call.transcriptEl = null;
    clearTranscript();
    hideSummary();
    updateInspector();
    setStatus("live", "Live");
    refreshButtons();
    if (settings.brainMode === "realtime") {
      await startRealtimeSession();
      return;
    }
    var greeting = C.initialGreeting(settings.language);
    addBubble("assistant", greeting);
    await speak(greeting);
  }

  async function endCall() {
    if (!call.active) return;
    stopListening();
    stopAudio();
    if (call.realtime) endRealtimeSession();
    call.active = false;
    call.busy = false;
    setStatus("ended", "Ended");
    updateInspector();
    showSummary();
    refreshButtons();
  }

  async function runTurnAndRespond(userText) {
    if (!call.active || call.busy) return;
    if (settings.brainMode === "realtime") return;
    var text = String(userText || "").trim();
    if (!text) return;
    addBubble("user", text);
    call.busy = true;
    call.fallbackReason = null;
    updateInspector();
    setStatus("live", "Thinking...");
    refreshButtons();
    try {
      var result;
      if (settings.brainMode === "openai-compatible" && settings.llmTransport === "proxy") {
        var llm = buildLlmConfig();
        var data = await apiPost("/api/ai-dialer/turn", {
          language: settings.language,
          state: call.state,
          userText: text,
          llm: { mode: "openai-compatible", baseUrl: llm.baseUrl, model: llm.model, apiKey: llm.apiKey },
        });
        result = data.result;
      } else {
        result = await C.runTurn(call.state, text, buildLlmConfig());
      }
      call.state = result.state;
      if (result.usage) {
        call.usage.prompt_tokens += Number(result.usage.prompt_tokens || 0);
        call.usage.completion_tokens += Number(result.usage.completion_tokens || 0);
      }
      call.fallbackReason = result.fallbackReason || null;
      updateInspector();
      addBubble("assistant", result.response);
      await speak(result.response);
      if (result.isTerminal && call.active) {
        await endCall();
      }
    } catch (err) {
      addBubble("system", "Turn failed: " + err.message);
    } finally {
      call.busy = false;
      if (call.active) setStatus("live", "Live");
      refreshButtons();
    }
  }

  function stopListening() {
    if (call.recognition) {
      try { call.recognition.stop(); } catch (e) { /* ignore */ }
      call.recognition = null;
    }
    if (call.recordTimer) { clearTimeout(call.recordTimer); call.recordTimer = null; }
    if (call.mediaRecorder) {
      try { if (call.mediaRecorder.state !== "inactive") call.mediaRecorder.stop(); } catch (e) { /* ignore */ }
      call.mediaRecorder = null;
    }
    if (call.mediaStream) {
      call.mediaStream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* ignore */ } });
      call.mediaStream = null;
    }
    refreshButtons();
  }

  function startBrowserRecognition() {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      addBubble("system", "This browser does not expose the Web Speech API; switch STT to Whisper or type your reply.");
      return;
    }
    if (call.recognition) { stopListening(); return; }
    var rec = new SR();
    call.recognition = rec;
    rec.lang = settings.language === "es" ? "es-ES" : "en-US";
    rec.interimResults = false;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    rec.onresult = function (event) {
      var text = "";
      try { text = event.results[0][0].transcript || ""; } catch (e) { text = ""; }
      call.recognition = null;
      refreshButtons();
      if (text) runTurnAndRespond(text);
    };
    rec.onerror = function (event) {
      call.recognition = null;
      refreshButtons();
      addBubble("system", "Speech recognition error: " + (event && event.error ? event.error : "unknown") + ". Try typing or Whisper instead.");
    };
    rec.onend = function () {
      call.recognition = null;
      refreshButtons();
    };
    refreshButtons();
    try { rec.start(); } catch (e) {
      call.recognition = null;
      refreshButtons();
      addBubble("system", "Could not start speech recognition: " + e.message);
    }
  }

  async function startWhisperRecording() {
    if (call.mediaRecorder && call.mediaRecorder.state === "recording") {
      call.mediaRecorder.stop();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      addBubble("system", "This browser cannot record audio; switch STT to browser speech or text.");
      return;
    }
    try {
      var stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      call.mediaStream = stream;
      var chunks = [];
      call.recordChunks = chunks;
      var mime = "";
      if (window.MediaRecorder.isTypeSupported) {
        if (window.MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) mime = "audio/webm;codecs=opus";
        else if (window.MediaRecorder.isTypeSupported("audio/webm")) mime = "audio/webm";
      }
      var recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      call.mediaRecorder = recorder;
      recorder.ondataavailable = function (event) { if (event.data && event.data.size) chunks.push(event.data); };
      recorder.onstop = function () {
        var type = recorder.mimeType || "audio/webm";
        if (call.mediaStream) {
          call.mediaStream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* ignore */ } });
          call.mediaStream = null;
        }
        call.mediaRecorder = null;
        if (call.recordTimer) { clearTimeout(call.recordTimer); call.recordTimer = null; }
        refreshButtons();
        var blob = new Blob(chunks, { type: type });
        if (blob.size > 0) sendAudioForTranscription(blob);
      };
      recorder.start();
      call.recordTimer = setTimeout(function () {
        if (call.mediaRecorder && call.mediaRecorder.state === "recording") call.mediaRecorder.stop();
      }, 15000);
      refreshButtons();
    } catch (err) {
      addBubble("system", "Microphone access failed: " + err.message);
      stopListening();
    }
  }

  async function sendAudioForTranscription(blob) {
    if (call.busy) return;
    call.busy = true;
    setStatus("live", "Transcribing...");
    refreshButtons();
    try {
      var text = "";
      if (settings.sttTransport === "proxy") {
        var audioBase64 = await blobToBase64(blob);
        var cfg = buildSttConfig();
        var data = await apiPost("/api/ai-dialer/stt", {
          audioBase64: audioBase64,
          mimeType: blob.type || "audio/webm",
          filename: "turn.webm",
          language: settings.language,
          config: { endpointUrl: cfg.endpointUrl, model: cfg.model, apiKey: cfg.apiKey },
        });
        text = String(data.text || "").trim();
      } else {
        var cfgDirect = buildSttConfig();
        var buf = await blob.arrayBuffer();
        var res = await C.transcribeAudio(cfgDirect, buf, blob.type || "audio/webm", "turn.webm", settings.language);
        text = res.text;
      }
      call.busy = false;
      if (!text) {
        addBubble("system", "No speech was recognized in that clip. Try again or type your reply.");
        if (call.active) setStatus("live", "Live");
        refreshButtons();
        return;
      }
      await runTurnAndRespond(text);
    } catch (err) {
      call.busy = false;
      addBubble("system", "Transcription failed: " + err.message);
      if (call.active) setStatus("live", "Live");
    } finally {
      call.busy = false;
      refreshButtons();
    }
  }

  function realtimeInstructions(state) {
    var es = settings.language === "es";
    var stateName = state.currentState;
    var allowed = C.getAllowedBranches(state.currentState, state.discountOffered);
    var branchList = allowed.map(function (b) { return b.replace("branch_", "B"); }).join(", ");
    if (es) {
      return "Eres SARA, vendedora de seguros de hogar de Banco Sur en una llamada saliente. Habla en español rioplatense, frases cortas, una pregunta por turno. " +
        "Reglas obligatorias: nunca inventes precios ni condiciones; usa las herramientas para transiciones. " +
        "Si el cliente acepta, usá transfer_to_human_advisor. Si rechaza antes del descuento, usá offer_discount. Si está ocupado, usá schedule_callback. " +
        "El estado actual es " + stateName + " y DESCUENTO_OFRECIDO=" + state.discountOffered + ". Ramas permitidas ahora: " + branchList + ". " +
        "Si una herramienta devuelve Rejected by FSM gate, disculpate y seguí la conversación sin cambiar de estado. Producto: Seguro de Hogar Banco Sur, coberturas robo, incendio, daños por agua, granizo, asistencia 24hs y 10% de descuento hoy.";
    }
    return "You are SARA, a Banco Sur home insurance outbound sales representative. Speak brief natural English, one question per turn. " +
      "Mandatory rules: never invent prices or terms; use the tools for transitions. " +
      "If the customer accepts, call transfer_to_human_advisor. If they reject before the discount, call offer_discount. If busy, call schedule_callback. " +
      "Current state is " + stateName + " and DISCOUNT_OFFERED=" + state.discountOffered + ". Allowed branches now: " + branchList + ". " +
      "If a tool returns Rejected by FSM gate, apologize and continue without changing state. Product: Banco Sur Home Insurance covering burglary, fire, water damage, hail, 24/7 emergency help and a 10% discount today.";
  }

  function rtSessionUpdate() {
    if (!call.realtime || !call.realtime.dc || call.realtime.dc.readyState !== "open") return;
    var dc = call.realtime.dc;
    dc.send(JSON.stringify({
      type: "session.update",
      session: {
        instructions: realtimeInstructions(call.state),
        modalities: ["audio", "text"],
        voice: settings.rtVoice || "alloy",
        input_audio_format: "pcm16",
        output_audio_format: "pcm16",
        turn_detection: { type: "server_vad" },
        tools: C.getDynamicTools(call.state),
        tool_choice: "auto",
      },
    }));
  }

  function rtSendResponseCreate() {
    if (!call.realtime || !call.realtime.dc || call.realtime.dc.readyState !== "open") return;
    call.realtime.dc.send(JSON.stringify({
      type: "response.create",
      response: {
        instructions: settings.language === "es"
          ? "Iniciá la llamada ahora: saludá como SARA con la apertura del Banco Sur y esperá la respuesta."
          : "Start the call now: greet the customer as SARA with the Banco Sur opening and wait for their reply.",
      },
    }));
  }

  function handleRealtimeToolCall(name, callId, argsText) {
    if (!name) return;
    if (!call.realtime) return;
    var key = (callId || "") + ":" + name;
    if (call.realtime.processedCalls[key]) return;
    call.realtime.processedCalls[key] = true;
    var out = C.handleToolCall(call.state, name);
    call.state = out.state;
    updateInspector();
    addBubble("system", "FSM gate [" + name + "]: " + (out.accepted ? "approved" : "blocked") + (out.accepted ? "" : " — " + out.output));
    var dc = call.realtime.dc;
    if (dc && dc.readyState === "open") {
      try {
        dc.send(JSON.stringify({
          type: "conversation.item.create",
          item: { type: "function_call_output", call_id: callId || key, output: out.output },
        }));
        rtSessionUpdate();
        dc.send(JSON.stringify({ type: "response.create" }));
      } catch (e) { /* ignore closed socket */ }
    }
  }

  function appendRealtimeAssistant(text) {
    if (!call.realtime) return;
    if (!call.realtime.assistantBubble) {
      call.realtime.assistantBubble = addBubble("assistant", "");
      call.realtime.assistantText = "";
    }
    call.realtime.assistantText += text;
    var body = call.realtime.assistantBubble.querySelector(".bubble-text");
    if (body) body.textContent = call.realtime.assistantText;
    var box = $("transcript");
    box.scrollTop = box.scrollHeight;
  }

  function clearRealtimeAssistant() {
    if (!call.realtime) return;
    call.realtime.assistantBubble = null;
    call.realtime.assistantText = "";
  }

  function handleRealtimeEvent(event) {
    var type = event.type || "";
    if (type === "response.audio_transcript.delta" || type === "response.output_audio_transcript.delta") {
      if (event.delta) appendRealtimeAssistant(event.delta);
      return;
    }
    if (type === "response.audio_transcript.done" || type === "response.output_audio_transcript.done") {
      clearRealtimeAssistant();
      return;
    }
    if (type === "conversation.item.input_audio_transcription.completed") {
      if (event.transcript) addBubble("user", event.transcript);
      return;
    }
    if (type === "response.function_call_arguments.done") {
      handleRealtimeToolCall(event.name, event.call_id, event.arguments);
      return;
    }
    if (type === "response.output_item.done") {
      var item = event.item || {};
      if (item.type === "function_call") handleRealtimeToolCall(item.name, item.call_id, item.arguments);
      return;
    }
    if (type === "response.done") {
      clearRealtimeAssistant();
      if (call.state && call.state.isTerminal) {
        setTimeout(function () { if (call.active) endCall(); }, 1600);
      }
      return;
    }
    if (type === "error") {
      var msg = event.error && event.error.message ? event.error.message : "unknown Realtime error";
      addBubble("system", "Realtime error: " + msg);
      return;
    }
  }

  function endRealtimeSession() {
    if (!call.realtime) return;
    var rt = call.realtime;
    try { if (rt.dc) rt.dc.close(); } catch (e) { /* ignore */ }
    try { if (rt.pc) rt.pc.close(); } catch (e) { /* ignore */ }
    try { if (rt.stream) rt.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* ignore */ }
    var audioEl = $("realtimeAudio");
    if (audioEl) audioEl.srcObject = null;
    call.realtime = null;
  }

  async function startRealtimeSession() {
    try {
      if (!window.RTCPeerConnection) throw new Error("WebRTC is not available in this browser");
      if (!settings.rtApiKey) throw new Error("Enter your OpenAI API key in the Realtime settings");
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error("Microphone access is not available");
      var stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      var pc = new RTCPeerConnection();
      call.realtime = { pc: pc, stream: stream, dc: null, processedCalls: {}, assistantBubble: null, assistantText: "" };
      stream.getTracks().forEach(function (track) { pc.addTrack(track, stream); });
      var audioEl = $("realtimeAudio");
      audioEl.srcObject = null;
      pc.ontrack = function (ev) {
        if (ev.streams && ev.streams[0]) {
          audioEl.srcObject = ev.streams[0];
          audioEl.play().catch(function () { /* ignore */ });
        }
      };
      var dc = pc.createDataChannel("oai-events");
      call.realtime.dc = dc;
      pc.onconnectionstatechange = function () {
        if (pc.connectionState === "failed" || pc.connectionState === "disconnected" || pc.connectionState === "closed") {
          if (call.active) {
            addBubble("system", "Realtime connection closed.");
            endCall();
          }
        }
      };
      dc.onmessage = function (ev) {
        var event;
        try { event = JSON.parse(ev.data); } catch (e) { return; }
        handleRealtimeEvent(event);
      };
      dc.onopen = function () {
        rtSessionUpdate();
        rtSendResponseCreate();
      };
      var offer = await pc.createOffer({ offerToReceiveAudio: true });
      await pc.setLocalDescription(offer);
      var sdpAnswer = await apiPostText("/api/ai-dialer/realtime", {
        endpointUrl: settings.rtEndpoint,
        apiKey: settings.rtApiKey,
        model: settings.rtModel,
        sdp: offer.sdp,
      });
      await pc.setRemoteDescription({ type: "answer", sdp: sdpAnswer });
      addBubble("system", "Realtime session connected. Speak after SARA's greeting.");
    } catch (err) {
      addBubble("system", "Realtime failed: " + err.message);
      endRealtimeSession();
      if (call.active) {
        call.active = false;
        setStatus("idle", "Idle");
        refreshButtons();
      }
    }
  }

  async function startTwilioCall() {
    var status = $("twStatus");
    if (!$("twConfirm").checked) {
      status.className = "status-text err";
      status.textContent = "Tick the confirmation box first.";
      return;
    }
    if (settings.brainMode === "realtime") {
      status.className = "status-text err";
      status.textContent = "Twilio calls use the OpenAI-compatible LLM or Offline brain. Switch the dialogue brain off Realtime first.";
      return;
    }
    var llm = settings.brainMode === "openai-compatible" ? buildLlmConfig() : { mode: "offline" };
    if (settings.brainMode === "openai-compatible" && (!llm.baseUrl || !llm.model)) {
      status.className = "status-text err";
      status.textContent = "Add the LLM base URL and model before calling.";
      return;
    }
    var button = $("twCallBtn");
    button.disabled = true;
    status.className = "status-text";
    status.textContent = "Starting Twilio call...";
    try {
      var data = await apiPost("/api/ai-dialer/twilio-call", {
        language: settings.language,
        twilio: {
          accountSid: settings.twSid,
          authToken: settings.twToken,
          fromNumber: settings.twFrom,
          toNumber: settings.twTo,
        },
        llm: {
          mode: llm.mode,
          baseUrl: llm.baseUrl || "",
          model: llm.model || "",
          apiKey: llm.apiKey || "",
        },
      });
      status.className = "status-text ok";
      status.textContent = "Calling " + data.to + " from " + data.from + " (SID " + (data.callSid || "pending") + ", status " + data.status + ").";
    } catch (err) {
      status.className = "status-text err";
      status.textContent = err.message;
    } finally {
      button.disabled = false;
    }
  }

  function applyPreset(preset) {
    if (!preset) return;
    if (preset === "openai") {
      $("llmBaseUrl").value = "https://api.openai.com/v1";
      $("llmModel").value = "gpt-4o-mini";
    } else if (preset === "groq") {
      $("llmBaseUrl").value = "https://api.groq.com/openai/v1";
      $("llmModel").value = "llama-3.3-70b-versatile";
    } else if (preset === "hf") {
      $("llmBaseUrl").value = "https://router.huggingface.co/v1";
      $("llmModel").value = $("llmModel").value || "";
      $("llmModel").placeholder = "meta-llama/Llama-3.3-70B-Instruct (model id)";
    } else if (preset === "ollama") {
      $("llmBaseUrl").value = "http://localhost:11434/v1";
      $("llmModel").value = $("llmModel").value || "qwen2.5:7b-instruct";
      $("llmTransport").value = "direct";
    }
    persistSettings();
    syncVisibility();
  }

  function onTtsModeChange() {
    var mode = $("ttsMode").value;
    if (mode === "kokoro") {
      if (!$("ttsEndpoint").value) $("ttsEndpoint").value = "http://localhost:8002/v1/audio/speech";
      if (!$("ttsVoice").value) $("ttsVoice").value = settings.language === "es" ? "ef_dora" : "af_sarah";
      if (!$("ttsModel").value) $("ttsModel").value = "kokoro";
      $("ttsFormat").value = "pcm";
      $("ttsSampleRate").value = "24000";
    } else if (mode === "openai-speech") {
      if (!$("ttsEndpoint").value) $("ttsEndpoint").value = "https://api.openai.com/v1/audio/speech";
      if (!$("ttsVoice").value) $("ttsVoice").value = "alloy";
      if (!$("ttsModel").value) $("ttsModel").value = "tts-1";
      $("ttsFormat").value = "mp3";
    }
    persistSettings();
    syncVisibility();
  }

  function onSttModeChange() {
    if ($("sttMode").value === "whisper") {
      if (!$("sttEndpoint").value) $("sttEndpoint").value = "https://api.openai.com/v1/audio/transcriptions";
      if (!$("sttModel").value) $("sttModel").value = "whisper-1";
    }
    persistSettings();
    syncVisibility();
  }

  function bindEvents() {
    FIELD_IDS.forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.addEventListener("change", function () {
        if (id === "llmPreset") applyPreset(el.value);
        else if (id === "ttsMode") onTtsModeChange();
        else if (id === "sttMode") onSttModeChange();
        else if (id === "language" && settings.brainMode !== "realtime") {
          persistSettings();
          syncVisibility();
        } else {
          persistSettings();
          syncVisibility();
        }
      });
      if (el.tagName === "INPUT" && (el.type === "text" || el.type === "url" || el.type === "password" || el.type === "tel" || el.type === "number")) {
        el.addEventListener("input", persistSettings);
      }
    });

    $("clearKeysBtn").addEventListener("click", function () {
      ["llmApiKey", "rtApiKey", "sttApiKey", "ttsApiKey", "twToken"].forEach(function (id) {
        if ($(id)) $(id).value = "";
      });
      $("rememberKeys").checked = false;
      try {
        localStorage.removeItem(STORAGE_KEY);
        sessionStorage.removeItem(STORAGE_KEY);
      } catch (e) { /* ignore */ }
      persistSettings();
      syncVisibility();
    });

    var testVoiceBtn = $("testVoiceBtn");
    if (testVoiceBtn) {
      testVoiceBtn.addEventListener("click", function () {
        var line = settings.language === "es"
          ? "Hola, soy SARA del Banco Sur. Así se escucha el audio de la demo."
          : "Hi, I'm SARA from Banco Sur. This is how the demo audio sounds.";
        speak(line);
      });
    }

    $("startBtn").addEventListener("click", startCall);
    $("endBtn").addEventListener("click", endCall);
    $("micBtn").addEventListener("click", function () {
      if (settings.sttMode === "browser") startBrowserRecognition();
      else if (settings.sttMode === "whisper") startWhisperRecording();
    });
    $("chatForm").addEventListener("submit", function (event) {
      event.preventDefault();
      if (!call.active) {
        addBubble("system", "Start a call first.");
        return;
      }
      if (call.busy) return;
      var input = $("userText");
      var text = input.value.trim();
      if (!text) return;
      input.value = "";
      runTurnAndRespond(text);
    });
    $("twCallBtn").addEventListener("click", startTwilioCall);
    $("twConfirm").addEventListener("change", persistSettings);
  }

  function init() {
    loadSettings();
    bindEvents();
    if ("speechSynthesis" in window) {
      try {
        window.speechSynthesis.onvoiceschanged = function () {
          populateBrowserVoices();
        };
      } catch (e) { /* ignore */ }
    }
    populateBrowserVoices();
    syncVisibility();
    updateInspector();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
