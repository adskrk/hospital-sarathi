import { getFloorInfo, getGraphNodeLabel } from './hospitalGraph.js';
import { getDestinationById, resolveNavigation } from './navigationEngine.js';
import { speakResponse, stopSpeaking } from './speechSynthesis.js';

function stripRoomSuffix(name = '') {
  return name.split(' — ')[0].trim();
}

/**
 * Remove trailing counter number or parenthetical qualifier from destination title
 * so opening "For <Destination>" phrases don't repeat "Counter 2" / "Room 105" twice.
 */
function getSpokenPurposeName(destination) {
  const base = stripRoomSuffix(destination?.name || '');
  return base
    .replace(/\s+(?:Counter|కౌంటర్|काउंटर)\s+\d+$/i, '')
    .trim();
}

function localizeRoomOrCounter(roomOrCounter = '', language = 'en') {
  if (!roomOrCounter) return '';
  if (language === 'te') {
    return roomOrCounter
      .replace(/^Room\s+/i, 'గది ')
      .replace(/^Counter\s+/i, 'కౌంటర్ ');
  }
  if (language === 'hi') {
    return roomOrCounter
      .replace(/^Room\s+/i, 'कमरा ')
      .replace(/^Counter\s+/i, 'काउंटर ');
  }
  return roomOrCounter;
}

function getSpokenStartName(startingLocation, language) {
  if (!startingLocation || startingLocation.id === 'main-reception') {
    if (language === 'te') return 'మెయిన్ రిసెప్షన్';
    if (language === 'hi') return 'मुख्य रिसेप्शन';
    return 'Main Reception';
  }
  return stripRoomSuffix(startingLocation.name);
}

function buildSpokenFromPlan(navResult) {
  const { language = 'en', startingLocation, destination, routePlan, policy } = navResult;
  const startName = getSpokenStartName(startingLocation, language);
  const purposeName = getSpokenPurposeName(destination);
  const roomLabel = localizeRoomOrCounter(destination.roomOrCounter, language);
  const endFloor = getFloorInfo(routePlan.endFloorId, language);

  if (routePlan.mode === 'same-node') {
    if (language === 'te') {
      return `మీరు ఇప్పటికే ${endFloor.name} లోని ${purposeName} (${roomLabel}) వద్ద ఉన్నారు.`;
    }
    if (language === 'hi') {
      return `आप पहले से ही ${endFloor.name} पर ${purposeName} (${roomLabel}) के पास हैं।`;
    }
    return `You are already at ${purposeName}, ${roomLabel} on the ${endFloor.name}.`;
  }

  const isStaffAssisted = policy === 'staff-assisted';
  const nurseStationName = routePlan.landmarks?.nurseStationId
    ? getGraphNodeLabel(routePlan.landmarks.nurseStationId, language)
    : null;

  // Multi-floor route using verified routePlan landmarks & turns
  if (routePlan.mode === 'multi-floor') {
    const goingDown = routePlan.verticalDirection === 'down';

    if (language === 'te') {
      const preLift = routePlan.landmarks?.passesGeneralEnquiry
        ? `${startName} నుంచి జనరల్ ఎంక్వైరీ కౌంటర్ 3 దాటి `
        : `${startName} నుంచి `;
      const liftVerb = goingDown ? `${endFloor.name}కు దిగండి` : `${endFloor.name}కు వెళ్లండి`;
      const firstSentence = `${purposeName} కోసం ${preLift}సెంట్రల్ లిఫ్ట్ లేదా మెట్ల ద్వారా ${liftVerb}.`;

      if (isStaffAssisted && nurseStationName) {
        return `${firstSentence} ${nurseStationName} వద్ద ఆగి ${roomLabel} కోసం సిబ్బంది సహాయంతో విజిటర్ గైడెన్స్ పొందండి; నేరుగా ప్రవేశం అనుమతించబడదు.`;
      }

      if (routePlan.arrival?.corridorTag === 'red-marked-emergency') {
        return `${firstSentence} బయటకు వచ్చాక కుడివైపున ఉన్న ఎరుపు రంగు ఎమర్జెన్సీ కారిడార్‌లోకి వెళ్లండి. ${roomLabel} అక్కడే ఉంటుంది.`;
      }

      if (routePlan.arrival?.turn === 'right' && routePlan.endFloorId === 'first') {
        return `${firstSentence} బయటకు వచ్చాక కుడివైపు తిరిగి డయాగ్నోస్టిక్స్ కారిడార్‌లోకి వెళ్లండి. ${roomLabel} అక్కడే ఉంటుంది.`;
      }

      if (routePlan.arrival?.turn === 'left' && routePlan.endFloorId === 'second') {
        return `${firstSentence} బయటకు వచ్చాక ఎడమవైపు తిరిగి స్పెషలిస్ట్ కన్సల్టేషన్ కారిడార్‌లోకి వెళ్లండి. ${roomLabel} అక్కడే ఉంటుంది.`;
      }

      return `${firstSentence} బయటకు వచ్చాక ${endFloor.name} లాబీలోకి వెళ్లండి. ${roomLabel} అక్కడే ఉంటుంది.`;
    }

    if (language === 'hi') {
      const preLift = routePlan.landmarks?.passesGeneralEnquiry
        ? `${startName} से सामान्य पूछताछ काउंटर 3 से आगे `
        : `${startName} से `;
      const liftDir = goingDown ? 'नीचे' : 'ऊपर';
      const firstSentence = `${purposeName} के लिए ${preLift}सेंट्रल लिफ्ट या सीढ़ियों से ${endFloor.name} पर ${liftDir} जाएं।`;

      if (isStaffAssisted && nurseStationName) {
        return `${firstSentence} ${nurseStationName} पर रुकें और ${roomLabel} के लिए स्टाफ की सहायता से विजिटर मार्गदर्शन प्राप्त करें; बिना अनुमति प्रवेश की अनुमति नहीं है।`;
      }

      if (routePlan.arrival?.corridorTag === 'red-marked-emergency') {
        return `${firstSentence} बाहर निकलकर दाईं ओर लाल निशान वाले इमरजेंसी कॉरिडोर में जाएं। ${roomLabel} वहीं मिलेगा।`;
      }

      if (routePlan.arrival?.turn === 'right' && routePlan.endFloorId === 'first') {
        return `${firstSentence} बाहर निकलकर दाईं ओर डायग्नोस्टिक्स कॉरिडोर में मुड़ें। ${roomLabel} वहीं मिलेगा।`;
      }

      if (routePlan.arrival?.turn === 'left' && routePlan.endFloorId === 'second') {
        return `${firstSentence} बाहर निकलकर बाईं ओर विशेषज्ञ परामर्श कॉरिडोर में मुड़ें। ${roomLabel} वहीं मिलेगा।`;
      }

      return `${firstSentence} बाहर निकलकर भूतल लॉबी में जाएं। ${roomLabel} वहीं मिलेगा।`;
    }

    const liftDir = goingDown ? 'down' : 'up';
    const firstSentence = routePlan.landmarks?.passesGeneralEnquiry
      ? `For ${purposeName}, walk from ${startName} past General Enquiry Counter 3 to the Central Lift or Staircase and go ${liftDir} to the ${endFloor.name}.`
      : `For ${purposeName}, take the Central Lift or Staircase ${liftDir} from ${startName} to the ${endFloor.name}.`;

    if (isStaffAssisted && nurseStationName) {
      return `${firstSentence} Stop at the ${nurseStationName} for staff-assisted visitor guidance to ${roomLabel}; unrestricted entry is not permitted.`;
    }

    if (routePlan.arrival?.corridorTag === 'red-marked-emergency') {
      return `${firstSentence} Exit and turn right into the red-marked Emergency Corridor. You will find ${roomLabel} ahead.`;
    }

    if (routePlan.arrival?.turn === 'right' && routePlan.endFloorId === 'first') {
      return `${firstSentence} Exit and turn right into the Diagnostics Corridor. You will find ${roomLabel} ahead.`;
    }

    if (routePlan.arrival?.turn === 'left' && routePlan.endFloorId === 'second') {
      return `${firstSentence} Exit and turn left into the Specialist Consultation Corridor. You will find ${roomLabel} ahead.`;
    }

    return `${firstSentence} Exit into the Ground Floor lobby, where you will find ${roomLabel}.`;
  }

  // Same-floor route using verified routePlan landmarks & turns
  if (isStaffAssisted && nurseStationName) {
    if (language === 'te') {
      return `${purposeName} కోసం ${startName} నుంచి ${nurseStationName} వద్దకు వెళ్లి ${roomLabel} కోసం సిబ్బంది సహాయంతో విజిటర్ గైడెన్స్ పొందండి; నేరుగా ప్రవేశం అనుమతించబడదు.`;
    }
    if (language === 'hi') {
      return `${purposeName} के लिए ${startName} से ${nurseStationName} पर जाएं और ${roomLabel} के लिए स्टाफ की सहायता से विजिटर मार्गदर्शन प्राप्त करें; बिना अनुमति प्रवेश की अनुमति नहीं है।`;
    }
    return `For ${purposeName}, go from ${startName} to the ${nurseStationName} for staff-assisted visitor guidance to ${roomLabel}; unrestricted entry is not permitted.`;
  }

  if (routePlan.arrival?.corridorTag === 'red-marked-emergency') {
    const viaReception = routePlan.landmarks?.passesMainReception;
    if (language === 'te') {
      return viaReception
        ? `ఎమర్జెన్సీ విభాగం కోసం ${startName} నుంచి మెయిన్ రిసెప్షన్ దాటి కుడివైపున ఉన్న ఎరుపు రంగు ఎమర్జెన్సీ కారిడార్‌లోకి వెళ్లండి. ${roomLabel} అక్కడే ఉంటుంది.`
        : `ఎమర్జెన్సీ విభాగం కోసం మెయిన్ రిసెప్షన్ నుంచి కుడివైపున ఉన్న ఎరుపు రంగు ఎమర్జెన్సీ కారిడార్‌లో నేరుగా వెళ్లండి. ${roomLabel} అక్కడే ఉంటుంది.`;
    }
    if (language === 'hi') {
      return viaReception
        ? `आपातकालीन विभाग के लिए ${startName} से मुख्य रिसेप्शन के आगे बढ़ें और दाईं ओर लाल निशान वाले इमरजेंसी कॉरिडोर में मुड़ें। ${roomLabel} वहीं मिलेगा।`
        : `आपातकालीन विभाग के लिए मुख्य रिसेप्शन से तुरंत दाईं ओर लाल निशान वाले इमरजेंसी कॉरिडोर में सीधे जाएं। ${roomLabel} वहीं मिलेगा।`;
    }
    return viaReception
      ? `For the Emergency Department, walk from ${startName} past Main Reception and turn right into the red-marked Emergency Corridor. You will find ${roomLabel} ahead.`
      : `For the Emergency Department, turn right immediately from Main Reception and follow the red-marked Emergency Corridor straight ahead to ${roomLabel}.`;
  }

  if (routePlan.startId === 'main-reception' && routePlan.endId === 'general-enquiry') {
    if (language === 'te') {
      return `జనరల్ ఎంక్వైరీ ${roomLabel} మెయిన్ రిసెప్షన్ పక్కనే ఉంది.`;
    }
    if (language === 'hi') {
      return `सामान्य पूछताछ ${roomLabel} मुख्य रिसेप्शन के ठीक बगल में है।`;
    }
    return `General Enquiry ${roomLabel} is directly next to Main Reception.`;
  }

  if (routePlan.startId === 'main-reception' && routePlan.arrival?.turn === 'left') {
    if (language === 'te') {
      return `${purposeName} కోసం మెయిన్ రిసెప్షన్ నుంచి ఎడమవైపు తిరిగి లాబీలో ముందుకు వెళ్లండి. ${roomLabel} అక్కడే ఉంటుంది.`;
    }
    if (language === 'hi') {
      return `${purposeName} के लिए मुख्य रिसेप्शन से बाईं ओर मुड़कर लॉबी में आगे बढ़ें। ${roomLabel} वहीं मिलेगा।`;
    }
    return `For ${purposeName}, turn left from Main Reception along the lobby to find ${roomLabel}.`;
  }

  if (routePlan.startId === 'main-reception' && routePlan.arrival?.turn === 'right') {
    if (language === 'te') {
      return `${purposeName} కోసం మెయిన్ రిసెప్షన్ నుంచి కుడివైపు తిరిగి మెయిన్ లాబీ దాటి ముందుకు వెళ్లండి. ${roomLabel} అక్కడే ఉంటుంది.`;
    }
    if (language === 'hi') {
      return `${purposeName} के लिए मुख्य रिसेप्शन से दाईं ओर मुड़कर लॉबी के आगे बढ़ें। ${roomLabel} वहीं मिलेगा।`;
    }
    return `For ${purposeName}, turn right from Main Reception past the seating area to find ${roomLabel}.`;
  }

  // Generic same-floor straight corridor (e.g., Blood Lab -> Ultrasound, or Pharmacy -> Registration)
  const corridorPhrase = routePlan.landmarks?.passesMainReception
    ? language === 'te'
      ? 'మెయిన్ రిసెప్షన్ దాటి గ్రౌండ్ ఫ్లోర్ లాబీలో'
      : language === 'hi'
        ? 'मुख्य रिसेप्शन के पास से ग्राउंड फ्लोर लॉबी में'
        : 'past Main Reception along the Ground Floor lobby'
    : language === 'te'
      ? `${endFloor.corridor} లో`
      : language === 'hi'
        ? `${endFloor.corridor} में`
        : `straight along the ${endFloor.corridor}`;

  if (language === 'te') {
    return `${purposeName} కోసం ${startName} నుంచి ${corridorPhrase} నేరుగా ముందుకు వెళ్లండి. ${roomLabel} అక్కడే ఉంటుంది.`;
  }
  if (language === 'hi') {
    return `${purposeName} के लिए ${startName} से ${corridorPhrase} सीधे आगे बढ़ें। ${roomLabel} वहीं मिलेगा।`;
  }
  return `For ${purposeName}, continue ${corridorPhrase} from ${startName}. You will find ${roomLabel} ahead.`;
}

function formatSpokenOptionList(options, language = 'en') {
  const names = (options || [])
    .map((opt) => stripRoomSuffix(opt?.name || ''))
    .filter(Boolean);
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];

  const conj = language === 'te' ? 'లేదా' : language === 'hi' ? 'या' : 'or';
  if (names.length === 2) {
    return `${names[0]} ${conj} ${names[1]}`;
  }
  return `${names.slice(0, -1).join(', ')}, ${conj} ${names[names.length - 1]}`;
}

function buildStartClarificationSpokenText(navResult) {
  const { language = 'en', options = [], message = '' } = navResult;
  const optionList = formatSpokenOptionList(options, language);
  if (!optionList) {
    return message || '';
  }

  const scanIds = new Set(['ct-scan', 'mri-scan', 'ultrasound', 'x-ray']);
  const isScanGroup = options.every((opt) => scanIds.has(opt?.id));

  if (language === 'te') {
    return isScanGroup
      ? `బహుళ స్కాన్ విభాగాలు ఉన్నాయి. మీరు ప్రస్తుతం ఎక్కడ ఉన్నారు: ${optionList}?`
      : `సరిపోలే బహుళ విభాగాలు ఉన్నాయి. మీరు ప్రస్తుతం ఎక్కడ ఉన్నారు: ${optionList}?`;
  }
  if (language === 'hi') {
    return isScanGroup
      ? `एक से अधिक स्कैन स्थान उपलब्ध हैं। आप अभी कहाँ हैं: ${optionList}?`
      : `एक से अधिक मिलते-जुलते स्थान उपलब्ध हैं। आप अभी कहाँ हैं: ${optionList}?`;
  }
  return isScanGroup
    ? `I found multiple scan locations. Which one are you currently at: ${optionList}?`
    : `I found multiple matching locations. Which one are you currently at: ${optionList}?`;
}

/**
 * Build a natural, concise, localized spoken instruction from a navigation result.
 * Uses navResult.routePlan when present and falls back safely to navResult.steps
 * when routePlan is unavailable on older response objects.
 */
export function buildSpokenText(navResult) {
  if (!navResult) return '';

  if (navResult.status === 'restricted') {
    return navResult.notice || navResult.message || '';
  }

  if (navResult.status === 'clarification_needed' && navResult.clarificationTarget === 'start') {
    return buildStartClarificationSpokenText(navResult);
  }

  if (
    navResult.status === 'clarification_needed' ||
    navResult.status === 'unknown' ||
    navResult.status === 'empty'
  ) {
    return navResult.message || '';
  }

  if (!navResult.destination) {
    return navResult.message || '';
  }

  let routeSentence = '';
  if (navResult.routePlan) {
    routeSentence = buildSpokenFromPlan(navResult);
  } else if (Array.isArray(navResult.steps) && navResult.steps.length > 0) {
    // Safe fallback when routePlan metadata is unavailable
    routeSentence = navResult.steps.join(' ');
  } else {
    const purposeName = getSpokenPurposeName(navResult.destination);
    const roomLabel = localizeRoomOrCounter(navResult.destination.roomOrCounter, navResult.language);
    routeSentence = `${purposeName}, ${roomLabel}.`;
  }

  if (navResult.isUrgentEmergency && navResult.notice) {
    return `${navResult.notice} ${routeSentence}`.trim();
  }

  return routeSentence;
}

/**
 * Process a typed or spoken query through the deterministic navigation engine
 * and speak the response via SpeechSynthesis.
 */
export async function processNavigationQuery(
  {
    query,
    language = 'en',
    startingLocationId = 'main-reception',
    source = 'text',
    semanticFallback,
    onSpokenText,
    onSpeechStart,
    onSpeechEnd,
    onSpeechError
  } = {},
  win = globalThis
) {
  let result = resolveNavigation(query, { language, startingLocationId });
  // Optional semantic fallback: only after ALL deterministic layers said "unknown".
  if (result.status === 'unknown' && typeof semanticFallback === 'function') {
    const semantic = await semanticFallback(query, language, startingLocationId);
    if (semantic) {
      result = semantic;
    }
  }
  const spokenText = buildSpokenText(result);

  let speechOutcome = { spoken: false, reason: 'empty-text' };
  if (spokenText) {
    // Lets the caller know what will be spoken BEFORE audio starts (echo detection).
    onSpokenText?.(spokenText);
    speechOutcome = await speakResponse(
      {
        text: spokenText,
        language,
        onStart: onSpeechStart,
        onEnd: onSpeechEnd,
        onError: onSpeechError
      },
      win
    );
  } else {
    stopSpeaking(win);
  }

  return {
    query,
    source,
    language,
    result,
    spokenText,
    speechOutcome
  };
}

/**
 * Resolve a clarification choice directly by destination ID and speak the response.
 */
export async function processClarificationSelection(
  {
    destinationId,
    language = 'en',
    startingLocationId = 'main-reception',
    onSpokenText,
    onSpeechStart,
    onSpeechEnd,
    onSpeechError
  } = {},
  win = globalThis
) {
  const result = getDestinationById(destinationId, language, startingLocationId);
  if (!result) return null;

  const spokenText = buildSpokenText(result);
  let speechOutcome = { spoken: false, reason: 'empty-text' };
  if (spokenText) {
    // Lets the caller know what will be spoken BEFORE audio starts (echo detection).
    onSpokenText?.(spokenText);
    speechOutcome = await speakResponse(
      {
        text: spokenText,
        language,
        onStart: onSpeechStart,
        onEnd: onSpeechEnd,
        onError: onSpeechError
      },
      win
    );
  }

  return {
    query: result.destination?.name || destinationId,
    source: 'clarification',
    language,
    result,
    spokenText,
    speechOutcome
  };
}
