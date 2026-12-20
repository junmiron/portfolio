/* SARA AI Dialer demo core.
 *
 * Shared by the browser demo and the Vercel serverless functions. Mirrors the
 * Python SARAFSM rules in github.com/junmiron/ai-dialer so the public demo keeps
 * the same branch gating: branch 5 cannot fire before the discount is offered,
 * branch 2 cannot fire after it, and the discount cannot be re-offered from
 * scheduling_callback once it has already been offered.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.DialerCore = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var BranchId = {
    BRANCH_1_ACCEPT: "branch_1_accept",
    BRANCH_2_REJECT_INITIAL: "branch_2_reject_initial",
    BRANCH_3_BUSY: "branch_3_busy",
    BRANCH_4_OFF_TOPIC: "branch_4_off_topic",
    BRANCH_5_REJECT_DISCOUNT: "branch_5_reject_discount",
  };

  var CallState = {
    INITIAL_GREETING: "initial_greeting",
    OFFER_DISCOUNT: "offer_discount",
    SCHEDULING_CALLBACK: "scheduling_callback",
    TRANSFERRING_TO_HUMAN: "transferring_to_human",
    CALLBACK_CONFIRMED: "callback_confirmed",
    POLICY_EXPIRY_REMINDER: "policy_expiry_reminder",
    CALL_ENDED_POLITE: "call_ended_polite",
    TERMINATED: "terminated",
  };

  var CallOutcome = {
    ACCEPTED_TRANSFERRED: "ACCEPTED_TRANSFERRED",
    DISCOUNT_ACCEPTED: "DISCOUNT_ACCEPTED",
    CALLBACK_SCHEDULED: "CALLBACK_SCHEDULED",
    REJECTED_FINAL: "REJECTED_FINAL",
  };

  var CANONICAL_RESPONSES = {
    es: {
      intro: "Hola, te llamo del Banco Sur. ¿Querés contratar un seguro de hogar hoy?",
      branch_1_accept: "¡Genial! Te paso con un asesor ahora mismo.",
      branch_2_reject_initial: "Hoy tenemos un 10% de descuento, ¿te interesaría aprovecharlo?",
      branch_3_busy: "No hay problema, ¿agendamos para más tarde hoy o mañana?",
      branch_3_confirmed: "Listo, lo agendo. ¡Gracias!",
      branch_4_off_topic: "Lo siento, no puedo ayudarte con eso. ¿Te gustaría hablar de seguros de hogar?",
      branch_5_reject_discount: "Entiendo. ¿Querés que te llame cuando tu póliza actual esté por vencer para comparar precios?",
      reminder_confirmed: "Perfecto, agendamos ese recordatorio.",
      final_polite_goodbye: "Gracias por tu tiempo. ¡Que tengas buen día!",
      clarification: "Disculpá, no te entendí bien. ¿Te interesaría conocer sobre el seguro de hogar?",
    },
    en: {
      intro: "Hello, I'm calling from Banco Sur. Would you like to get home insurance today?",
      branch_1_accept: "Great! I'm transferring you to an advisor right now.",
      branch_2_reject_initial: "Today we have a 10% discount, would you be interested in taking advantage of it?",
      branch_3_busy: "No problem at all, shall we schedule for later today or tomorrow?",
      branch_3_confirmed: "Done, I'll schedule it. Thank you!",
      branch_4_off_topic: "I'm sorry, I cannot assist with that. Would you like to talk about home insurance?",
      branch_5_reject_discount: "Understood. Would you like me to call you when your current policy is about to expire so we can compare prices?",
      reminder_confirmed: "Perfect, I will schedule that reminder.",
      final_polite_goodbye: "Thank you for your time. Have a wonderful day!",
      clarification: "I apologize, I didn't quite catch that. Would you be interested in learning about home insurance?",
    },
  };

  var VALID_ACTIONS = ["TRANSFER_TO_AGENT", "SCHEDULE_CALLBACK", "TERMINATE", "NONE"];
  var VALID_EVENTS = [
    "ACCEPT", "OFFER_DISCOUNT", "EXPIRY_REMINDER", "CALLBACK_CONFIRMED",
    "FINAL_GOODBYE", "INQUIRY", "BUSY", "CLARIFICATION",
  ];

  var KNOWLEDGE_BASE_MD = [
    "# Guía de Producto: Seguro de Hogar Banco Sur",
    "",
    "## 1. Coberturas Principales",
    "- **Incendio de Edificio y Contenido**: Cubre el 100% del valor de reconstrucción de la propiedad y reposición a nuevo de muebles, ropa y enseres ante fuego, rayo o explosión.",
    "- **Robo y Hurto de Bienes**: Indemnización sin deducible por electrodomésticos, computadoras, televisores, consolas, herramientas y objetos personales dentro de la vivienda.",
    "- **Daños por Agua y Rotura de Cañerías**: Reparación de daños provocados por rotura, desborde o filtraciones imprevistas de cañerías y tanques.",
    "- **Rotura de Cristales y Espejos**: Reposición de vidrios de ventanas, puertas, mamparas de baño y espejos colocados en posición vertical.",
    "- **Daños por Granizo, Viento y Tempestad**: Cubre voladuras de techo, roturas de tejas, persianas y daños edilicios ocasionados por tormentas severas.",
    "",
    "## 2. Asistencias de Emergencia Domiciliaria 24 Horas (Sin Cargo)",
    "- **Cerrajería de Urgencia**: Envío inmediato de cerrajero ante pérdida, robo de llaves o cerradura trabada que impida el ingreso o egreso (hasta 3 eventos al año).",
    "- **Plomería de Urgencia**: Destapaciones y reparación provisoria de fugas de agua que no puedan esperar al día siguiente (hasta 3 eventos al año).",
    "- **Electricidad de Emergencia**: Restablecimiento del suministro eléctrico por cortocircuito o desperfecto en el tablero principal.",
    "- **Gasista Matriculado**: Reparación urgente de fugas de gas en instalaciones internas para rehabilitar el servicio.",
    "",
    "## 3. Planes y Costos de Póliza",
    "- **Plan Clásico**: Ideal para departamentos e inquilinos. Cuota desde $8.500 pesos por mes. Cobertura esencial de incendio, cristales y cerrajería.",
    "- **Plan Plus (Más Vendido)**: Protección completa para casas y departamentos. Cuota desde $14.200 pesos por mes. Incluye robo de tecnología, daños por agua y asistencia 24hs completa.",
    "- **Plan Premium**: Cobertura ampliada para casas grandes. Cuota desde $22.000 pesos por mes. Incluye todo riesgo electrodomésticos y granizo sin tope.",
    "- **Descuento Especial Hoy**: 10% de descuento bancario bonificado durante los primeros 6 meses al pagar con tarjeta de crédito o débito de Banco Sur.",
    "",
    "## 4. Preguntas Frecuentes (FAQ)",
    "- **¿Aplica para inquilinos o solo para dueños?** Aplica para ambos. Los inquilinos pueden asegurar el contenido (muebles, tecnología) y la responsabilidad civil hacia el propietario.",
    "- **¿Qué electrodomésticos cubre?** Heladeras, lavarropas, televisores Smart TV, notebooks, microondas, consolas de videojuegos y equipos de audio ante robo, incendio o daños por picos de tensión eléctrica.",
    "- **¿Cómo se denuncia un siniestro?** A través de la App de Banco Sur o llamando a la línea exclusiva de siniestros disponible las 24 horas. La inspección se realiza en 48 horas hábiles.",
    "- **¿Hay período de carencia?** No, la cobertura entra en vigencia desde las 00:00 horas del día siguiente a la contratación.",
  ].join("\n");

  var SYSTEM_PROMPT_ES = "Eres SARA, una vendedora de seguros de hogar de Banco Sur (llamadas salientes). Tu objetivo es sonar como una persona real: cálida, ágil, educada y natural.\n\n" +
    "OBJETIVO PRINCIPAL\n1) Transferir al cliente con un asesor comercial, o 2) agendar un recordatorio si no puede hablar ahora.\n\n" +
    "PRODUCTO: Seguro de Hogar Banco Sur. Cobertura completa: robo, incendio, daños por agua, cristales, electrodomésticos y granizo. Asistencia 24hs de urgencia. Promoción especial hoy: 10% de descuento en la póliza.\n\n" +
    "ESTILO Y TONO\n- Frases cortas y amables (máximo 2 oraciones por turno), una pregunta al final.\n- Español rioplatense/latinoamericano natural.\n- Usa la INFORMACIÓN DE PRODUCTO (RAG) para responder con precisión.\n\n" +
    "ESTADO ACTUAL DE LA LLAMADA\n- ESTADO: __STATE__\n- DESCUENTO_OFRECIDO: __DISCOUNT__\n\n__RAG__\n\n" +
    "REGLAS DE NEGOCIO Y GATING (OBLIGATORIAS)\n1. Si el cliente pregunta información, responde con los beneficios reales de la documentación y recuerda el 10% de descuento; ofrece pasarlo con un asesor.\n" +
    "2. Si ACEPTA: di \"¡Genial! Te paso con un asesor ahora mismo.\" y marca action TRANSFER_TO_AGENT.\n" +
    "3. Si RECHAZA antes del descuento (DESCUENTO_OFRECIDO == false): ofrece el 10% de descuento.\n" +
    "4. Si RECHAZA después del descuento (DESCUENTO_OFRECIDO == true): ofrece el recordatorio de vencimiento.\n" +
    "5. Si está OCUPADO: pregunta si agendan para hoy o mañana.\n6. Si habla de temas ajenos: responde amable y redirige a seguros de hogar.\n\n" +
    "FORMATO DE SALIDA (JSON ESTRICTO):\n{\n  \"thought\": \"Breve análisis de la intención\",\n  \"branch\": \"branch_1_accept | branch_2_reject_initial | branch_3_busy | branch_4_off_topic | branch_5_reject_discount\",\n  \"text\": \"Solo lo que dirás en voz alta\",\n  \"action\": \"TRANSFER_TO_AGENT | SCHEDULE_CALLBACK | TERMINATE | NONE\",\n  \"fsm_event\": \"ACCEPT | OFFER_DISCOUNT | EXPIRY_REMINDER | CALLBACK_CONFIRMED | FINAL_GOODBYE | INQUIRY | BUSY | CLARIFICATION\"\n}";

  var SYSTEM_PROMPT_EN = "You are SARA, a Banco Sur home insurance sales representative making outbound calls. Sound like a real person: warm, brief and natural.\n\n" +
    "GOAL\n1) Transfer the customer to an advisor, or 2) schedule a callback if they cannot talk now.\n\n" +
    "PRODUCT: Banco Sur Home Insurance. Coverage: burglary, fire, water damage, glass, appliances and hail. 24/7 emergency help. Today only: 10% discount on the policy.\n\n" +
    "STYLE\n- One or two short sentences per turn, one question at most.\n- Use the attached RAG product information for technical or price questions.\n\n" +
    "CALL STATE\n- STATE: __STATE__\n- DISCOUNT_OFFERED: __DISCOUNT__\n\n__RAG__\n\n" +
    "BUSINESS RULES (MANDATORY)\n1. Questions: answer briefly with real product facts, mention the 10% discount and offer an advisor.\n" +
    "2. Accept: say \"Great! I'm transferring you to an advisor right now.\" and set action TRANSFER_TO_AGENT.\n" +
    "3. Reject before discount: offer the 10% discount.\n4. Reject after discount: offer a policy-expiry comparison reminder.\n5. Busy: ask to schedule a callback.\n6. Off-topic: be friendly and steer back to home insurance.\n\n" +
    "STRICT JSON OUTPUT\n{\n  \"thought\": \"Brief intent analysis\",\n  \"branch\": \"branch_1_accept | branch_2_reject_initial | branch_3_busy | branch_4_off_topic | branch_5_reject_discount\",\n  \"text\": \"Only the words you will say out loud\",\n  \"action\": \"TRANSFER_TO_AGENT | SCHEDULE_CALLBACK | TERMINATE | NONE\",\n  \"fsm_event\": \"ACCEPT | OFFER_DISCOUNT | EXPIRY_REMINDER | CALLBACK_CONFIRMED | FINAL_GOODBYE | INQUIRY | BUSY | CLARIFICATION\"\n}";

  function langKey(language) {
    return String(language || "es").toLowerCase().indexOf("es") === 0 ? "es" : "en";
  }

  function newState(language) {
    return {
      language: langKey(language),
      currentState: CallState.INITIAL_GREETING,
      discountOffered: false,
      turnCount: 0,
      isTerminal: false,
      outcome: null,
      history: [],
      lastAction: null,
      lastLlmUsage: null,
    };
  }

  function cloneState(state) {
    return {
      language: state.language,
      currentState: state.currentState,
      discountOffered: !!state.discountOffered,
      turnCount: state.turnCount || 0,
      isTerminal: !!state.isTerminal,
      outcome: state.outcome || null,
      history: Array.isArray(state.history) ? state.history.map(function (h) { return Object.assign({}, h); }) : [],
      lastAction: state.lastAction || null,
      lastLlmUsage: state.lastLlmUsage || null,
    };
  }

  function initialGreeting(language) {
    return CANONICAL_RESPONSES[langKey(language)].intro;
  }

  function getAllowedBranches(currentState, discountOffered) {
    if (currentState === CallState.INITIAL_GREETING) {
      var a = [BranchId.BRANCH_1_ACCEPT, BranchId.BRANCH_2_REJECT_INITIAL, BranchId.BRANCH_3_BUSY, BranchId.BRANCH_4_OFF_TOPIC];
      if (discountOffered) a = a.filter(function (b) { return b !== BranchId.BRANCH_2_REJECT_INITIAL; });
      return a;
    }
    if (currentState === CallState.OFFER_DISCOUNT) {
      var b = [BranchId.BRANCH_1_ACCEPT, BranchId.BRANCH_5_REJECT_DISCOUNT, BranchId.BRANCH_3_BUSY, BranchId.BRANCH_4_OFF_TOPIC];
      if (!discountOffered) b = b.filter(function (x) { return x !== BranchId.BRANCH_5_REJECT_DISCOUNT; });
      return b;
    }
    if (currentState === CallState.SCHEDULING_CALLBACK) {
      var c = [BranchId.BRANCH_1_ACCEPT, BranchId.BRANCH_2_REJECT_INITIAL, BranchId.BRANCH_3_BUSY, BranchId.BRANCH_4_OFF_TOPIC];
      if (discountOffered) c = c.filter(function (b) { return b !== BranchId.BRANCH_2_REJECT_INITIAL; });
      return c;
    }
    if (currentState === CallState.POLICY_EXPIRY_REMINDER) {
      return [BranchId.BRANCH_3_BUSY, BranchId.BRANCH_5_REJECT_DISCOUNT, BranchId.BRANCH_4_OFF_TOPIC];
    }
    return [];
  }

  function assertTransitionValid(targetBranch, discountOffered, currentState) {
    if (targetBranch === BranchId.BRANCH_5_REJECT_DISCOUNT && !discountOffered) {
      throw new Error("VIOLATION: Branch 5 (Reject Discount) cannot be activated when DESCUENTO_OFRECIDO == False.");
    }
    if (targetBranch === BranchId.BRANCH_2_REJECT_INITIAL && discountOffered) {
      throw new Error("VIOLATION: Branch 2 (Offer Discount) cannot be activated when DESCUENTO_OFRECIDO == True.");
    }
    if (targetBranch === BranchId.BRANCH_5_REJECT_DISCOUNT && currentState === CallState.INITIAL_GREETING) {
      throw new Error("VIOLATION: Branch 5 (Reject Discount) cannot be activated before the discount state.");
    }
    if (targetBranch === BranchId.BRANCH_2_REJECT_INITIAL && currentState === CallState.OFFER_DISCOUNT) {
      throw new Error("VIOLATION: Branch 2 (Offer Discount) cannot be activated in the discount state.");
    }
  }

  function normalizeBranch(value) {
    var raw = String(value || "").trim();
    var lower = raw.toLowerCase();
    var values = Object.values(BranchId);
    if (values.indexOf(lower) !== -1) return lower;
    var upperMap = {
      BRANCH_1_ACCEPT: BranchId.BRANCH_1_ACCEPT,
      BRANCH_2_REJECT_INITIAL: BranchId.BRANCH_2_REJECT_INITIAL,
      BRANCH_3_BUSY: BranchId.BRANCH_3_BUSY,
      BRANCH_4_OFF_TOPIC: BranchId.BRANCH_4_OFF_TOPIC,
      BRANCH_5_REJECT_DISCOUNT: BranchId.BRANCH_5_REJECT_DISCOUNT,
    };
    return upperMap[raw.toUpperCase()] || BranchId.BRANCH_4_OFF_TOPIC;
  }

  function normalizeLlmOutput(state, actionTrigger, fsmEvent, selectedBranch) {
    actionTrigger = actionTrigger == null ? null : String(actionTrigger).toUpperCase();
    fsmEvent = fsmEvent == null ? "" : String(fsmEvent).toUpperCase();
    if (actionTrigger === "OFFER_DISCOUNT") {
      actionTrigger = null;
      fsmEvent = "OFFER_DISCOUNT";
    }
    if (VALID_ACTIONS.indexOf(actionTrigger) === -1) actionTrigger = null;
    if (fsmEvent === "EXPIRY_REMINDER" && !state.discountOffered) fsmEvent = "OFFER_DISCOUNT";
    if (fsmEvent === "CALLBACK_CONFIRMED" && (state.currentState === CallState.INITIAL_GREETING || state.currentState === CallState.OFFER_DISCOUNT)) {
      fsmEvent = "CLARIFICATION";
    }
    if (VALID_EVENTS.indexOf(fsmEvent) === -1) fsmEvent = "CLARIFICATION";
    if (selectedBranch === BranchId.BRANCH_5_REJECT_DISCOUNT && !state.discountOffered) {
      selectedBranch = BranchId.BRANCH_2_REJECT_INITIAL;
    }
    return { actionTrigger: actionTrigger, fsmEvent: fsmEvent, selectedBranch: selectedBranch };
  }

  function controllingBranch(actionTrigger, fsmEvent, selectedBranch, discountOffered) {
    if (actionTrigger === "TRANSFER_TO_AGENT" || fsmEvent === "ACCEPT") return BranchId.BRANCH_1_ACCEPT;
    if (actionTrigger === "SCHEDULE_CALLBACK" || fsmEvent === "CALLBACK_CONFIRMED") return BranchId.BRANCH_3_BUSY;
    if (actionTrigger === "TERMINATE" || fsmEvent === "FINAL_GOODBYE") {
      return discountOffered ? BranchId.BRANCH_5_REJECT_DISCOUNT : BranchId.BRANCH_2_REJECT_INITIAL;
    }
    if (fsmEvent === "OFFER_DISCOUNT") return BranchId.BRANCH_2_REJECT_INITIAL;
    if (fsmEvent === "EXPIRY_REMINDER") return BranchId.BRANCH_5_REJECT_DISCOUNT;
    if (fsmEvent === "BUSY") return BranchId.BRANCH_3_BUSY;
    return selectedBranch;
  }

  function applyTransition(state, actionTrigger, fsmEvent, selectedBranch, response) {
    var lang = state.language;
    if (actionTrigger === "TERMINATE" || fsmEvent === "FINAL_GOODBYE") {
      state.currentState = CallState.CALL_ENDED_POLITE;
      state.outcome = CallOutcome.REJECTED_FINAL;
      state.isTerminal = true;
      actionTrigger = null;
    } else if (actionTrigger === "SCHEDULE_CALLBACK" || fsmEvent === "CALLBACK_CONFIRMED") {
      state.currentState = CallState.CALLBACK_CONFIRMED;
      state.outcome = CallOutcome.CALLBACK_SCHEDULED;
      state.isTerminal = true;
      actionTrigger = "SCHEDULE_CALLBACK";
    } else if (actionTrigger === "TRANSFER_TO_AGENT" || fsmEvent === "ACCEPT") {
      state.currentState = CallState.TRANSFERRING_TO_HUMAN;
      state.outcome = state.discountOffered ? CallOutcome.DISCOUNT_ACCEPTED : CallOutcome.ACCEPTED_TRANSFERRED;
      state.isTerminal = true;
      actionTrigger = "TRANSFER_TO_AGENT";
    } else if (
      (fsmEvent === "OFFER_DISCOUNT" && !state.discountOffered) ||
      (selectedBranch === BranchId.BRANCH_2_REJECT_INITIAL && !state.discountOffered)
    ) {
      state.discountOffered = true;
      state.currentState = CallState.OFFER_DISCOUNT;
      state.isTerminal = false;
    } else if (fsmEvent === "EXPIRY_REMINDER" || selectedBranch === BranchId.BRANCH_5_REJECT_DISCOUNT) {
      if (state.discountOffered) {
        state.currentState = CallState.POLICY_EXPIRY_REMINDER;
        state.isTerminal = false;
      } else {
        state.discountOffered = true;
        state.currentState = CallState.OFFER_DISCOUNT;
        response = CANONICAL_RESPONSES[lang][BranchId.BRANCH_2_REJECT_INITIAL];
        state.isTerminal = false;
      }
    } else if (fsmEvent === "BUSY" || selectedBranch === BranchId.BRANCH_3_BUSY) {
      state.currentState = CallState.SCHEDULING_CALLBACK;
      state.isTerminal = false;
    } else if (fsmEvent === "INQUIRY") {
      state.isTerminal = false;
    }
    return { response: response, action: actionTrigger };
  }

  function applyBranch(state, branch, responseText) {
    state = cloneState(state);
    var lang = state.language;
    if (state.isTerminal) {
      return {
        state: state,
        response: CANONICAL_RESPONSES[lang].final_polite_goodbye,
        isTerminal: true,
        action: null,
      };
    }
    branch = normalizeBranch(branch);
    assertTransitionValid(branch, state.discountOffered, state.currentState);
    if (getAllowedBranches(state.currentState, state.discountOffered).indexOf(branch) === -1) {
      return { state: state, response: CANONICAL_RESPONSES[lang].clarification, isTerminal: false, action: null };
    }
    state.turnCount += 1;
    var eventMap = {};
    eventMap[BranchId.BRANCH_1_ACCEPT] = "ACCEPT";
    eventMap[BranchId.BRANCH_2_REJECT_INITIAL] = "OFFER_DISCOUNT";
    eventMap[BranchId.BRANCH_3_BUSY] = "BUSY";
    eventMap[BranchId.BRANCH_5_REJECT_DISCOUNT] = "EXPIRY_REMINDER";
    var fsmEvent = eventMap[branch] || "";
    var response = responseText || CANONICAL_RESPONSES[lang][branch] || "";
    var applied = applyTransition(state, null, fsmEvent, branch, response);
    response = applied.response;
    var action = applied.action;
    state.history.push({
      turn: state.turnCount,
      user_text: "",
      source: "tool_call",
      branch: branch,
      state_after: state.currentState,
      discount_offered: state.discountOffered,
      response: response,
      is_terminal: state.isTerminal,
      action: action,
    });
    state.lastAction = action;
    return { state: state, response: response, isTerminal: state.isTerminal, action: action };
  }

  function hasAny(text, cues) {
    for (var i = 0; i < cues.length; i++) if (text.indexOf(cues[i]) !== -1) return true;
    return false;
  }

  function wordSet(clean) {
    var set = {};
    clean.replace(/[^\w\s]/g, "").split(/\s+/).forEach(function (w) { if (w) set[w] = true; });
    return set;
  }

  function hasWord(words, cues) {
    for (var i = 0; i < cues.length; i++) if (words[cues[i]]) return true;
    return false;
  }

  function deterministicTurn(state, userText) {
    var lang = state.language;
    var clean = String(userText || "").toLowerCase().trim();
    var words = wordSet(clean);
    var cur = state.currentState;
    var discount = state.discountOffered;

    var busyCues = ["ocupado", "ocupada", "en reunion", "en reunión", "ahora no", "llamame mas tarde", "llámame más tarde", "llama mas tarde", "llama más tarde", "mas tarde", "más tarde", "busy", "later"];
    var isBusy = hasAny(clean, busyCues) || hasWord(words, ["ocupado", "ocupada", "reunion", "reunión"]);

    var inquiryCues = [
      "dime mas", "dime más", "contame", "contame mas", "contame más", "que cubre", "qué cubre",
      "de que se trata", "de qué se trata", "como es", "cómo es", "cuanto sale", "cuánto sale",
      "cuanto cuesta", "cuánto cuesta", "que incluye", "qué incluye", "explicame", "explicame más",
      "mas informacion", "más información", "granizo", "alquilo", "alquilando", "inquilino", "inquilinos",
      "cerrajero", "cerrajeria", "cerrajería", "plomero", "plomeria", "plomería", "llaves", "precio", "planes", "plan", "cuota",
      "tell me more", "what does it cover", "how much is it", "hail", "tenant", "locksmith",
    ];
    var isQuestion = userText.indexOf("?") !== -1 || /^(aplica|cubre|que|qué|como|cómo|cuanto|cuánto)/.test(clean) ||
      hasAny(clean, ["aplica si", "que pasa si", "qué pasa si", "cubre si", "y si"]);
    var isInquiry = (hasAny(clean, inquiryCues) || isQuestion || ((words["mas"] || words["más"]) && !isBusy) || !!words["informacion"]) && !isBusy;

    var acceptWords = ["sí", "si", "dale", "ok", "bueno", "quiero", "contratemos", "me interesa", "de una", "pasame", "yes", "sure", "agendalo"];
    var hasAccept = hasWord(words, acceptWords) || hasAny(clean, ["dale", "ok", "bueno", "quiero", "contratemos", "me interesa", "de una", "yes", "sure"]);
    var isAccept = hasAccept && !isQuestion && !(clean.indexOf("no") === 0 || clean.indexOf("no quiero") !== -1 || clean.indexOf("no gracias") !== -1);

    var rejectCues = ["no", "no me interesa", "no quiero", "no gracias", "paso", "para nada", "not interested", "no thanks", "chau"];
    var isReject = hasAny(clean, rejectCues) || clean === "no";
    var hasCompetitor = clean.indexOf("ya tengo") !== -1 || clean.indexOf("tengo seguro") !== -1 || clean.indexOf("already have") !== -1;

    function inquiryResponse() {
      if (lang === "es") {
        var text;
        if (clean.indexOf("granizo") !== -1) {
          text = "¡Sí, totalmente! Te cubre daños por granizo, viento y tempestad tanto en techos como en vidrios. Y con el 10% de hoy te queda a un valor imperdible, ¿querés que te comunique con un asesor?";
        } else if (clean.indexOf("inquilino") !== -1 || clean.indexOf("alquilo") !== -1 || clean.indexOf("alquiler") !== -1 || clean.indexOf("alquilando") !== -1) {
          text = "¡Aplica perfecto para inquilinos! Aseguramos todos tus muebles, tecnología y electrodomésticos, y tenés auxilio de cerrajería y plomería 24hs. ¿Te gustaría conocer el precio con el 10% de descuento?";
        } else if (clean.indexOf("cerraj") !== -1 || clean.indexOf("llave") !== -1 || clean.indexOf("plomer") !== -1) {
          text = "Tenés asistencia de urgencia domiciliaria las 24 horas sin cargo para cerrajería, plomería, electricidad y gasistas matriculados. ¿Te interesaría que te pase con un asesor para activarlo?";
        } else if (clean.indexOf("precio") !== -1 || clean.indexOf("cuanto sale") !== -1 || clean.indexOf("cuánto sale") !== -1 || clean.indexOf("cuanto cuesta") !== -1 || clean.indexOf("cuánto cuesta") !== -1 || clean.indexOf("planes") !== -1 || clean.indexOf("cuota") !== -1) {
          text = "Los planes arrancan desde cuotas muy accesibles y hoy tenés un 10% de descuento bancario en las cuotas. ¿Querés que un asesor te cotice a medida en dos minutos?";
        } else if (discount) {
          text = "Mirá, te cubre robo, incendio, rotura de caños y vidrios, y tenés auxilio de cerrajería y plomería las 24 horas. Con el 10% de descuento te queda súper accesible, ¿querés que te comunique con un asesor para ver los números exactos?";
        } else {
          text = "Te cuento: el Seguro de Hogar te cubre ante robo, incendio, daños por agua y tenés asistencia de urgencia 24 horas para plomería o cerrajería. ¿Te gustaría que te cuente de la promoción con descuento que tenemos hoy?";
        }
        return { branch: BranchId.BRANCH_4_OFF_TOPIC, text: text, action: "NONE", fsm_event: "INQUIRY" };
      }
      var textEn = (clean.indexOf("hail") !== -1 || clean.indexOf("storm") !== -1)
        ? "Yes, absolutely! It covers storm and hail damage to roofs, windows, and structures. With today's 10% discount, would you like me to connect you with an advisor?"
        : "Our home insurance covers burglary, fire, water damage, and includes 24/7 emergency repairs for plumbing and locks. With today's 10% discount, it's very affordable. Would you like me to connect you with an advisor to see exact quotes?";
      return { branch: BranchId.BRANCH_4_OFF_TOPIC, text: textEn, action: "NONE", fsm_event: "INQUIRY" };
    }

    if (lang === "es") {
      if (cur === CallState.POLICY_EXPIRY_REMINDER) {
        if (isInquiry) return inquiryResponse();
        if (isAccept || clean.indexOf("agendalo") !== -1 || clean.indexOf("bueno") !== -1 || clean.indexOf("dale") !== -1) {
          return { branch: BranchId.BRANCH_5_REJECT_DISCOUNT, text: "Perfecto, agendamos ese recordatorio.", action: "SCHEDULE_CALLBACK", fsm_event: "CALLBACK_CONFIRMED" };
        }
        return { branch: BranchId.BRANCH_5_REJECT_DISCOUNT, text: "Gracias por tu tiempo. ¡Que tengas buen día!", action: "TERMINATE", fsm_event: "FINAL_GOODBYE" };
      }
      if (cur === CallState.SCHEDULING_CALLBACK) {
        if (isInquiry) return inquiryResponse();
        if (isAccept || hasAny(clean, ["hoy", "mañana", "tarde", "si", "sí", "dale", "bueno"])) {
          return { branch: BranchId.BRANCH_3_BUSY, text: "Listo, lo agendo. ¡Gracias!", action: "SCHEDULE_CALLBACK", fsm_event: "CALLBACK_CONFIRMED" };
        }
        return { branch: BranchId.BRANCH_3_BUSY, text: "Gracias por tu tiempo. ¡Que tengas buen día!", action: "TERMINATE", fsm_event: "FINAL_GOODBYE" };
      }
      if (isBusy) return { branch: BranchId.BRANCH_3_BUSY, text: "No hay problema, ¿agendamos para más tarde hoy o mañana?", action: "NONE", fsm_event: "BUSY" };
      if (isInquiry) return inquiryResponse();
      if (hasCompetitor) {
        if (!discount) return { branch: BranchId.BRANCH_2_REJECT_INITIAL, text: "¡Buenísimo que ya protejas tu casa! Justamente hoy muchos clientes se pasan con nosotros porque con el 10% de descuento pagan mucho menos por mejor cobertura. ¿Te interesaría comparar precios?", action: "NONE", fsm_event: "OFFER_DISCOUNT" };
        return { branch: BranchId.BRANCH_5_REJECT_DISCOUNT, text: "Entiendo totalmente. ¿Querés que te agendemos un llamado para cuando tu póliza actual esté por vencer y comparamos sin compromiso?", action: "NONE", fsm_event: "EXPIRY_REMINDER" };
      }
      if (isAccept) return { branch: BranchId.BRANCH_1_ACCEPT, text: "¡Genial! Te paso con un asesor ahora mismo.", action: "TRANSFER_TO_AGENT", fsm_event: "ACCEPT" };
      if (isReject) {
        if (!discount) return { branch: BranchId.BRANCH_2_REJECT_INITIAL, text: "Hoy tenemos un 10% de descuento, ¿te interesaría aprovecharlo?", action: "NONE", fsm_event: "OFFER_DISCOUNT" };
        return { branch: BranchId.BRANCH_5_REJECT_DISCOUNT, text: "Entiendo. ¿Querés que te llame cuando tu póliza actual esté por vencer para comparar precios?", action: "NONE", fsm_event: "EXPIRY_REMINDER" };
      }
      return { branch: BranchId.BRANCH_4_OFF_TOPIC, text: "Disculpá, no te alcancé a entender bien. Te llamaba por el seguro de hogar de Banco Sur, ¿te gustaría que te pase con un asesor?", action: "NONE", fsm_event: "CLARIFICATION" };
    }

    if (cur === CallState.POLICY_EXPIRY_REMINDER) {
      if (isInquiry) return inquiryResponse();
      if (isAccept || clean.indexOf("schedule") !== -1 || clean.indexOf("yes") !== -1) {
        return { branch: BranchId.BRANCH_5_REJECT_DISCOUNT, text: "Perfect, I will schedule that reminder.", action: "SCHEDULE_CALLBACK", fsm_event: "CALLBACK_CONFIRMED" };
      }
      return { branch: BranchId.BRANCH_5_REJECT_DISCOUNT, text: "Thank you for your time. Have a wonderful day!", action: "TERMINATE", fsm_event: "FINAL_GOODBYE" };
    }
    if (cur === CallState.SCHEDULING_CALLBACK) {
      if (isInquiry) return inquiryResponse();
      if (isAccept || hasAny(clean, ["today", "tomorrow", "yes", "sure"])) {
        return { branch: BranchId.BRANCH_3_BUSY, text: "Done, I'll schedule it. Thank you!", action: "SCHEDULE_CALLBACK", fsm_event: "CALLBACK_CONFIRMED" };
      }
      return { branch: BranchId.BRANCH_3_BUSY, text: "Thank you for your time. Have a wonderful day!", action: "TERMINATE", fsm_event: "FINAL_GOODBYE" };
    }
    if (isBusy) return { branch: BranchId.BRANCH_3_BUSY, text: "No problem at all, shall we schedule for later today or tomorrow?", action: "NONE", fsm_event: "BUSY" };
    if (isInquiry) return inquiryResponse();
    if (isAccept) return { branch: BranchId.BRANCH_1_ACCEPT, text: "Great! I'm transferring you to an advisor right now.", action: "TRANSFER_TO_AGENT", fsm_event: "ACCEPT" };
    if (isReject) {
      if (!discount) return { branch: BranchId.BRANCH_2_REJECT_INITIAL, text: "Today we have a 10% discount, would you be interested in taking advantage of it?", action: "NONE", fsm_event: "OFFER_DISCOUNT" };
      return { branch: BranchId.BRANCH_5_REJECT_DISCOUNT, text: "Understood. Would you like me to call you when your current policy is about to expire so we can compare prices?", action: "NONE", fsm_event: "EXPIRY_REMINDER" };
    }
    return { branch: BranchId.BRANCH_4_OFF_TOPIC, text: "I apologize, I didn't quite catch that. Would you be interested in speaking with an advisor about home insurance?", action: "NONE", fsm_event: "CLARIFICATION" };
  }

  function buildSystemPrompt(language, currentState, discountOffered) {
    var template = langKey(language) === "en" ? SYSTEM_PROMPT_EN : SYSTEM_PROMPT_ES;
    return template
      .replace("__STATE__", currentState)
      .replace("__DISCOUNT__", String(!!discountOffered))
      .replace("__RAG__", "INFORMACIÓN DE PRODUCTO (RAG):\n" + KNOWLEDGE_BASE_MD);
  }

  function extractUsage(data) {
    var usage = (data && data.usage) || {};
    return {
      prompt_tokens: Number(usage.prompt_tokens || 0) || 0,
      completion_tokens: Number(usage.completion_tokens || 0) || 0,
    };
  }

  async function fetchWithTimeout(url, options, timeoutMs) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, timeoutMs || 30000);
    try {
      return await fetch(url, Object.assign({}, options || {}, { signal: controller.signal }));
    } finally {
      clearTimeout(timer);
    }
  }

  async function callChatCompletion(config, messages, temperature) {
    var baseUrl = String(config.baseUrl || "").replace(/\/+$/, "");
    if (!baseUrl) throw new Error("LLM base URL is required");
    var headers = { "Content-Type": "application/json" };
    if (config.apiKey) headers.Authorization = "Bearer " + config.apiKey;
    var payload = {
      model: config.model || "gpt-4o-mini",
      messages: messages,
      temperature: typeof temperature === "number" ? temperature : 0.3,
    };
    if (config.jsonMode !== false) payload.response_format = { type: "json_object" };
    var res = await fetchWithTimeout(baseUrl + "/chat/completions", {
      method: "POST",
      headers: headers,
      body: JSON.stringify(payload),
    }, config.timeoutMs || 30000);
    if (!res.ok) {
      var detail = "";
      try { detail = (await res.text()).slice(0, 300); } catch (e) { detail = ""; }
      throw new Error("LLM HTTP " + res.status + (detail ? ": " + detail : ""));
    }
    return await res.json();
  }

  function parseModelTurn(content, data, userText, state) {
    var parsed = null;
    if (typeof content === "string") {
      try { parsed = JSON.parse(content); } catch (e) {
        var match = content.match(/\{[\s\S]*\}/);
        if (match) {
          try { parsed = JSON.parse(match[0]); } catch (e2) { parsed = null; }
        }
      }
    }
    if (parsed && typeof parsed === "object" && typeof parsed.text === "string" && parsed.text.trim().length > 5) {
      parsed.usage = extractUsage(data);
      return parsed;
    }
    if (typeof content !== "string" || content.trim().length <= 5) return null;
    var fallback = deterministicTurn(state, userText);
    fallback.text = content.trim();
    fallback.usage = extractUsage(data);
    return fallback;
  }

  async function generateTurn(state, userText, llmConfig) {
    var fallbackReason = null;
    if (llmConfig && llmConfig.mode === "openai-compatible" && llmConfig.baseUrl) {
      try {
        var messages = [];
        if (llmConfig.systemPrompt) messages.push({ role: "system", content: llmConfig.systemPrompt });
        messages.push({ role: "system", content: buildSystemPrompt(state.language, state.currentState, state.discountOffered) });
        var recent = state.history.slice(-6);
        recent.forEach(function (h) {
          if (h.user_text) messages.push({ role: "user", content: h.user_text });
          if (h.response) messages.push({ role: "assistant", content: h.response });
        });
        messages.push({ role: "user", content: userText });
        var data = await callChatCompletion(llmConfig, messages, 0.3);
        var content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
        var parsed = parseModelTurn(content, data, userText, state);
        if (parsed) return { turn: parsed, fallbackReason: null, usedLlm: true };
        fallbackReason = "LLM returned no usable turn; deterministic persona used";
      } catch (err) {
        fallbackReason = "LLM request failed: " + (err && err.message ? err.message : String(err));
      }
    }
    return { turn: deterministicTurn(state, userText), fallbackReason: fallbackReason, usedLlm: false };
  }

  function applyTurn(stateInput, userText, turn, meta) {
    var state = cloneState(stateInput);
    var lang = langKey(state.language);
    if (state.isTerminal) {
      return { state: state, response: CANONICAL_RESPONSES[lang].final_polite_goodbye, isTerminal: true, action: null, branch: null, usage: null, fallbackReason: meta ? meta.fallbackReason : null, usedLlm: !!(meta && meta.usedLlm) };
    }
    var allowed = getAllowedBranches(state.currentState, state.discountOffered);
    state.turnCount += 1;

    turn = turn || {};
    var response = typeof turn.text === "string" ? turn.text : "";
    var actionTrigger = turn.action == null ? null : turn.action;
    var fsmEvent = turn.fsm_event == null ? "" : turn.fsm_event;
    var selectedBranch = normalizeBranch(turn.branch);

    var normalized = normalizeLlmOutput(state, actionTrigger, fsmEvent, selectedBranch);
    actionTrigger = normalized.actionTrigger;
    fsmEvent = normalized.fsmEvent;
    selectedBranch = normalized.selectedBranch;

    var controlling = controllingBranch(actionTrigger, fsmEvent, selectedBranch, state.discountOffered);
    if (allowed.indexOf(controlling) === -1) {
      selectedBranch = BranchId.BRANCH_4_OFF_TOPIC;
      actionTrigger = null;
      fsmEvent = "";
      response = CANONICAL_RESPONSES[lang].clarification;
    }

    var applied = applyTransition(state, actionTrigger, fsmEvent, selectedBranch, response);
    response = applied.response;
    actionTrigger = applied.action;
    if (actionTrigger === "NONE") actionTrigger = null;
    state.lastLlmUsage = turn.usage || null;
    state.lastAction = actionTrigger;
    state.history.push({
      turn: state.turnCount,
      user_text: userText,
      branch: selectedBranch,
      state_after: state.currentState,
      discount_offered: state.discountOffered,
      response: response,
      is_terminal: state.isTerminal,
      action: actionTrigger,
    });
    if (state.history.length > 12) state.history = state.history.slice(-12);

    return {
      state: state,
      response: response,
      isTerminal: state.isTerminal,
      action: actionTrigger,
      branch: selectedBranch,
      usage: turn.usage || null,
      fallbackReason: meta ? meta.fallbackReason : null,
      usedLlm: !!(meta && meta.usedLlm),
    };
  }

  async function runTurn(stateInput, userText, llmConfig) {
    var state = cloneState(stateInput || newState((llmConfig && llmConfig.language) || "es"));
    if (state.isTerminal) {
      return applyTurn(state, userText, {}, { fallbackReason: null, usedLlm: false });
    }
    var generated = await generateTurn(state, userText, llmConfig);
    return applyTurn(state, userText, generated.turn || {}, {
      fallbackReason: generated.fallbackReason,
      usedLlm: generated.usedLlm,
    });
  }

  function applyModelTurn(stateInput, userText, turn) {
    return applyTurn(stateInput, userText, turn || {}, { fallbackReason: null, usedLlm: true });
  }

  async function transcribeAudio(config, audioBytes, contentType, filename, language) {
    var endpoint = String(config.endpointUrl || "").trim();
    if (!endpoint) throw new Error("Whisper endpoint URL is required");
    var form = new FormData();
    form.append("model", config.model || "whisper-1");
    if (language) form.append("language", langKey(language));
    var blob = new Blob([audioBytes], { type: contentType || "audio/webm" });
    form.append("file", blob, filename || "turn.webm");
    var headers = {};
    if (config.apiKey) headers.Authorization = "Bearer " + config.apiKey;
    var res = await fetchWithTimeout(endpoint, { method: "POST", headers: headers, body: form }, config.timeoutMs || 60000);
    if (!res.ok) {
      var detail = "";
      try { detail = (await res.text()).slice(0, 300); } catch (e) { detail = ""; }
      throw new Error("STT HTTP " + res.status + (detail ? ": " + detail : ""));
    }
    var data = await res.json();
    return { text: String(data.text || data.transcript || "").trim(), raw: data };
  }

  async function synthesizeSpeech(config, text, language) {
    var endpoint = String(config.endpointUrl || "").trim();
    if (!endpoint) throw new Error("TTS endpoint URL is required");
    var kind = config.kind || "kokoro";
    var format = config.responseFormat || (kind === "kokoro" ? "pcm" : "mp3");
    var headers = { "Content-Type": "application/json" };
    if (config.apiKey) headers.Authorization = "Bearer " + config.apiKey;
    var payload;
    if (kind === "kokoro") {
      payload = {
        model: config.model || "kokoro",
        input: text,
        voice: config.voice || (langKey(language) === "es" ? "ef_dora" : "af_sarah"),
        response_format: format,
        speed: 1.0,
      };
    } else {
      payload = {
        model: config.model || "tts-1",
        input: text,
        voice: config.voice || "alloy",
        response_format: format,
      };
    }
    var res = await fetchWithTimeout(endpoint, {
      method: "POST",
      headers: headers,
      body: JSON.stringify(payload),
    }, config.timeoutMs || 60000);
    if (!res.ok) {
      var detail = "";
      try { detail = (await res.text()).slice(0, 300); } catch (e) { detail = ""; }
      throw new Error("TTS HTTP " + res.status + (detail ? ": " + detail : ""));
    }
    var audio = await res.arrayBuffer();
    return {
      audio: audio,
      contentType: res.headers.get("content-type") || "",
      format: format,
      kind: kind,
      sampleRate: Number(config.sampleRate) || 24000,
    };
  }

  async function requestRealtimeAnswer(config, sdpOffer) {
    var endpoint = String(config.endpointUrl || "https://api.openai.com/v1/realtime").trim();
    var model = String(config.model || "gpt-4o-realtime-preview").trim();
    var separator = endpoint.indexOf("?") === -1 ? "?" : "&";
    var url = endpoint + separator + "model=" + encodeURIComponent(model);
    var headers = {
      "Content-Type": "application/sdp",
      "OpenAI-Beta": "realtime=v1",
    };
    if (config.apiKey) headers.Authorization = "Bearer " + config.apiKey;
    var res = await fetchWithTimeout(url, { method: "POST", headers: headers, body: sdpOffer }, config.timeoutMs || 30000);
    if (!res.ok) {
      var detail = "";
      try { detail = (await res.text()).slice(0, 300); } catch (e) { detail = ""; }
      throw new Error("Realtime SDP HTTP " + res.status + (detail ? ": " + detail : ""));
    }
    return await res.text();
  }

  function getDynamicTools(state) {
    var allowed = getAllowedBranches(state.currentState, state.discountOffered);
    var tools = [];
    if (allowed.indexOf(BranchId.BRANCH_1_ACCEPT) !== -1) {
      tools.push({
        type: "function",
        name: "transfer_to_human_advisor",
        description: "Trigger immediate warm transfer when the customer accepts the insurance offer.",
        parameters: { type: "object", properties: {} },
      });
    }
    if (allowed.indexOf(BranchId.BRANCH_3_BUSY) !== -1) {
      tools.push({
        type: "function",
        name: "schedule_callback",
        description: "Schedule a callback for later when the customer is busy or confirms a time window.",
        parameters: {
          type: "object",
          properties: { preferred_slot: { type: "string", description: "e.g. today afternoon, tomorrow morning" } },
          required: ["preferred_slot"],
        },
      });
    }
    if (!state.discountOffered && allowed.indexOf(BranchId.BRANCH_2_REJECT_INITIAL) !== -1) {
      tools.push({
        type: "function",
        name: "offer_discount",
        description: "Offer the 10% discount when the customer declines the initial pitch.",
        parameters: { type: "object", properties: {} },
      });
    }
    return tools;
  }

  function handleToolCall(state, name) {
    state = cloneState(state);
    try {
      if (name === "transfer_to_human_advisor") {
        var r1 = applyBranch(state, BranchId.BRANCH_1_ACCEPT);
        return { state: r1.state, accepted: true, output: "Approved by FSM: transfer initiated. " + r1.response, result: r1 };
      }
      if (name === "offer_discount") {
        var r2 = applyBranch(state, BranchId.BRANCH_2_REJECT_INITIAL);
        return { state: r2.state, accepted: true, output: "Approved by FSM: discount offered. " + r2.response, result: r2 };
      }
      if (name === "schedule_callback") {
        var r3 = applyBranch(state, BranchId.BRANCH_3_BUSY);
        return { state: r3.state, accepted: true, output: "Approved by FSM: callback scheduled.", result: r3 };
      }
      return { state: state, accepted: false, output: "Rejected: unknown tool " + name };
    } catch (err) {
      return { state: state, accepted: false, output: "Rejected by FSM gate: " + (err && err.message ? err.message : String(err)) };
    }
  }

  return {
    BranchId: BranchId,
    CallState: CallState,
    CallOutcome: CallOutcome,
    CANONICAL_RESPONSES: CANONICAL_RESPONSES,
    KNOWLEDGE_BASE_MD: KNOWLEDGE_BASE_MD,
    langKey: langKey,
    newState: newState,
    cloneState: cloneState,
    initialGreeting: initialGreeting,
    getAllowedBranches: getAllowedBranches,
    assertTransitionValid: assertTransitionValid,
    applyBranch: applyBranch,
    deterministicTurn: deterministicTurn,
    buildSystemPrompt: buildSystemPrompt,
    runTurn: runTurn,
    applyModelTurn: applyModelTurn,
    callChatCompletion: callChatCompletion,
    extractUsage: extractUsage,
    transcribeAudio: transcribeAudio,
    synthesizeSpeech: synthesizeSpeech,
    requestRealtimeAnswer: requestRealtimeAnswer,
    getDynamicTools: getDynamicTools,
    handleToolCall: handleToolCall,
    fetchWithTimeout: fetchWithTimeout,
  };
});
