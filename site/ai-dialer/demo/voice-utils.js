/* Shared browser speech helpers: distinct Sara / customer voices, natural-voice
 * preference and seller-style prosody for discount offers. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.DialerVoice = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var FEMALE_HINTS = [
    "female", "woman", "mujer", "aria", "jenny", "sonia", "libby", "samantha", "victoria", "karen",
    "moira", "tessa", "ava", "emma", "michelle", "joanna", "salli", "kendra", "kimberly", "ivy",
    "megan", "olivia", "amy", "emily", "chloe", "grace", "nicky", "allison", "serena", "kate",
    "heather", "catherine", "sara", "sarah", "linda", "lisa", "mary", "jessica", "ashley", "angela",
    "anna", "clara", "elena", "elvira", "ines", "inés", "irene", "maría", "maria", "carmen", "pilar",
    "rocio", "rocío", "alba", "julia", "claudia", "paloma", "paz", "renata", "valeria", "alexa",
    "helena", "sabina", "laura", "elvira", "monica", "mónica", "paulina", "marisol", "camila",
    "sofia", "sofía", "lucia", "lucía", "penelope", "penélope", "mia", "lupe", "zira", "hazel",
    "susan", "liliana", "ximena", "valentina", "dalia", "catalina", "isabela",
  ];
  var MALE_HINTS = [
    "male", "man", "hombre", "pablo", "jorge", "diego", "juan", "carlos", "raul", "raúl", "enrique",
    "alvaro", "álvaro", "mateo", "sebastian", "sebastián", "tito", "dario", "darío", "gerardo",
    "andres", "andrés", "luis", "pedro", "miguel", "fernando", "ricardo", "roberto", "javier",
    "francisco", "david", "mark", "george", "guy", "ryan", "alex", "daniel", "eric", "christopher",
    "brian", "steffan", "thomas", "oliver", "arthur", "william", "james", "john", "michael",
    "richard", "joseph", "tony", "tom", "lee", "andrew", "russell", "peter", "sean", "matthew",
    "aaron", "liam", "connor", "kevin", "justin", "brandon", "jacob", "logan", "tyler", "raul",
    "rodrigo", "gonzalo", "santiago", "tomas", "tomás", "lorenzo", "emilio", "julian", "julián",
  ];

  function speechLang(lang) {
    return /^es/i.test(String(lang || "es")) ? "es-AR" : "en-US";
  }

  function getVoices() {
    try {
      if (typeof window !== "undefined" && window.speechSynthesis && window.speechSynthesis.getVoices) {
        return window.speechSynthesis.getVoices() || [];
      }
    } catch (e) { /* ignore */ }
    return [];
  }

  function normLang(v) {
    return String(v && v.lang ? v.lang : "").toLowerCase().replace("_", "-");
  }

  function matchesLanguage(voice, lang) {
    var target = speechLang(lang).toLowerCase();
    var prefix = target.slice(0, 2);
    var vl = normLang(voice);
    return vl === target || vl.indexOf(prefix) === 0;
  }

  function classifyVoice(voice) {
    var name = String(voice && voice.name ? voice.name : "").toLowerCase();
    for (var i = 0; i < FEMALE_HINTS.length; i++) {
      if (name.indexOf(FEMALE_HINTS[i]) !== -1) return "female";
    }
    for (var j = 0; j < MALE_HINTS.length; j++) {
      if (name.indexOf(MALE_HINTS[j]) !== -1) return "male";
    }
    return "unknown";
  }

  function scoreVoice(voice, lang, preferGender) {
    if (!voice || !matchesLanguage(voice, lang)) return -1000;
    var name = String(voice.name || "").toLowerCase();
    var target = speechLang(lang).toLowerCase();
    var vl = normLang(voice);
    var score;
    if (/^es/i.test(String(lang || "es"))) {
      // Spanish Argentina first (matches the previously preferred demo voice),
      // then other Latin American Spanish locales, then Spain Spanish.
      if (vl === "es-ar") score = 260;
      else if (["es-419", "es-mx", "es-us", "es-uy", "es-cl", "es-co", "es-pe", "es-ve", "es-cr", "es-pa", "es-do", "es-ec", "es-gt", "es-hn", "es-ni", "es-pr", "es-py", "es-sv", "es-bo"].indexOf(vl) !== -1) score = 140;
      else if (vl === "es-es") score = 55;
      else score = 35;
    } else {
      score = vl === target ? 60 : 30;
    }
    if (voice.localService === false) score += 8;
    if (name.indexOf("natural") !== -1) score += 80;
    if (name.indexOf("neural") !== -1) score += 55;
    if (name.indexOf("premium") !== -1 || name.indexOf("enhanced") !== -1) score += 45;
    if (name.indexOf("online") !== -1) score += 35;
    if (name.indexOf("google") !== -1) score += 30;
    if (name.indexOf("wavenet") !== -1 || name.indexOf("studio") !== -1) score += 35;
    if (name.indexOf("desktop") !== -1) score -= 45;
    if (name.indexOf("compact") !== -1) score -= 60;
    if (name.indexOf("espeak") !== -1) score -= 200;
    var gender = classifyVoice(voice);
    if (gender === preferGender) score += 45;
    else if (preferGender && gender !== "unknown") score -= 10;
    return score;
  }

  function candidateVoices(lang) {
    var list = getVoices().filter(function (v) { return matchesLanguage(v, lang); });
    return list.sort(function (a, b) { return scoreVoice(b, lang, "female") - scoreVoice(a, lang, "female"); });
  }

  function findVoiceByName(lang, nameOrUri) {
    if (!nameOrUri) return null;
    var list = candidateVoices(lang);
    for (var i = 0; i < list.length; i++) {
      if (list[i].name === nameOrUri || list[i].voiceURI === nameOrUri) return list[i];
    }
    return null;
  }

  function pickVoices(lang, forcedSaraVoice) {
    var target = speechLang(lang);
    var list = candidateVoices(lang);
    if (!list.length) return { sara: null, caller: null, same: true, lang: target, candidates: [] };
    var sara = findVoiceByName(lang, forcedSaraVoice);
    if (!sara) {
      var saraSorted = list.slice().sort(function (a, b) {
        return scoreVoice(b, lang, "female") - scoreVoice(a, lang, "female");
      });
      sara = saraSorted[0];
    }
    var callerCandidates = list.filter(function (v) {
      return v !== sara && (v.voiceURI !== sara.voiceURI || v.name !== sara.name);
    });
    callerCandidates.sort(function (a, b) {
      return scoreVoice(b, lang, "male") - scoreVoice(a, lang, "male");
    });
    var caller = callerCandidates[0] || sara;
    return {
      sara: sara,
      caller: caller,
      same: caller === sara,
      lang: sara && sara.lang ? sara.lang : target,
      callerLang: caller && caller.lang ? caller.lang : (sara && sara.lang ? sara.lang : target),
      candidates: list,
    };
  }

  function listVoices(lang) {
    var target = speechLang(lang);
    return candidateVoices(lang).map(function (v) {
      var tag = classifyVoice(v);
      return { name: v.name, voiceURI: v.voiceURI, lang: v.lang, label: v.name + " (" + v.lang + (tag !== "unknown" ? ", " + tag : "") + ")" };
    });
  }

  function isDiscountOffer(text) {
    return /10%\s*(de\s*descuento|discount)/i.test(String(text || ""));
  }

  function splitSellerText(text) {
    var t = String(text || "").trim();
    var inv = t.indexOf("¿");
    if (inv > 0) return [t.slice(0, inv).trim(), t.slice(inv).trim()].filter(Boolean);
    var si = t.indexOf("¡");
    if (si > 0) return [t.slice(0, si).trim(), t.slice(si).trim()].filter(Boolean);
    var commaWould = t.match(/^(.*?[.,!])\s+(.+)$/);
    if (commaWould) return [commaWould[1].trim(), commaWould[2].trim()].filter(Boolean);
    return [t];
  }

  function segmentsFor(role, text, lang, options) {
    var opts = options || {};
    var baseRate = opts.baseRate || 1;
    var basePitch = opts.basePitch || 1;
    var isAssistant = role === "assistant";
    var raw = String(text || "").trim();
    if (!raw) return [];
    if (!isAssistant) {
      return [{ text: raw, pitch: basePitch, rate: baseRate, volume: 1 }];
    }
    if (isDiscountOffer(raw)) {
      var chunks = splitSellerText(raw);
      if (chunks.length >= 2) {
        return chunks.slice(0, 2).map(function (chunk, i) {
          return {
            text: chunk,
            pitch: basePitch * (i === 0 ? 1.22 : 1.34),
            rate: baseRate * (i === 0 ? 1.06 : 1.02),
            volume: 1,
          };
        });
      }
      return [{ text: raw, pitch: basePitch * 1.28, rate: baseRate * 1.05, volume: 1 }];
    }
    return [{ text: raw, pitch: basePitch * 1.05, rate: baseRate, volume: 1 }];
  }

  return {
    speechLang: speechLang,
    getVoices: getVoices,
    pickVoices: pickVoices,
    listVoices: listVoices,
    classifyVoice: classifyVoice,
    scoreVoice: scoreVoice,
    isDiscountOffer: isDiscountOffer,
    segmentsFor: segmentsFor,
  };
});
