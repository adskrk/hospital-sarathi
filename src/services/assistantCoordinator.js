import { getFloorInfo } from './hospitalGraph.js';
import { getDestinationById, resolveNavigation } from './navigationEngine.js';
import { speakResponse, stopSpeaking } from './speechSynthesis.js';

function stripRoomSuffix(name = '') {
  return name.split(' — ')[0].trim();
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

function getSpokenDestName(destination) {
  return stripRoomSuffix(destination?.name || '');
}

function buildMultiFloorSpokenRoute(navResult) {
  const { language = 'en', startingLocation, destination, status } = navResult;
  const startName = getSpokenStartName(startingLocation, language);
  const destName = getSpokenDestName(destination);
  const roomLabel = localizeRoomOrCounter(destination.roomOrCounter, language);

  const startFloor = getFloorInfo(startingLocation?.floor || 'ground', language);
  const endFloor = getFloorInfo(destination.floor, language);
  const goingDown = endFloor.level < startFloor.level;

  if (language === 'te') {
    const liftAction = goingDown
      ? `${endFloor.name}కు దిగండి`
      : `${endFloor.name}కు వెళ్లండి`;

    const firstSentence = `${destName} కోసం ${startName} నుంచి సెంట్రల్ లిఫ్ట్‌లో ${liftAction}.`;

    if (status === 'staff_assisted' || destination.floor === 'third') {
      return `${firstSentence} బయటకు వచ్చాక నర్స్ స్టేషన్ వద్ద ఆగి ${roomLabel} కోసం సిబ్బంది సహాయం తీసుకోండి.`;
    }

    if (destination.floor === 'first') {
      return `${firstSentence} బయటకు వచ్చాక కుడివైపు తిరిగి డయాగ్నోస్టిక్స్ కారిడార్లోకి వెళ్లండి. ${roomLabel} అక్కడే ఉంటుంది.`;
    }

    if (destination.floor === 'second') {
      return `${firstSentence} బయటకు వచ్చాక ఎడమవైపు తిరిగి స్పెషలిస్ట్ కన్సల్టేషన్ కారిడార్లోకి వెళ్లండి. ${roomLabel} అక్కడే ఉంటుంది.`;
    }

    if (destination.id === 'emergency') {
      return `${firstSentence} బయటకు వచ్చాక కుడివైపు ఎమర్జెన్సీ కారిడార్లోకి వెళ్లండి. ${roomLabel} అక్కడే ఉంటుంది.`;
    }

    return `${firstSentence} బయటకు వచ్చాక గ్రౌండ్ ఫ్లోర్ లాబీలోకి వెళ్లండి. ${roomLabel} అక్కడే ఉంటుంది.`;
  }

  if (language === 'hi') {
    const liftDir = goingDown ? 'नीचे' : 'ऊपर';
    const firstSentence = `${destName} के लिए ${startName} से सेंट्रल लिफ्ट में ${endFloor.name} पर ${liftDir} जाएं।`;

    if (status === 'staff_assisted' || destination.floor === 'third') {
      return `${firstSentence} बाहर निकलकर नर्स स्टेशन पर रुकें और ${roomLabel} के लिए स्टाफ की सहायता लें।`;
    }

    if (destination.floor === 'first') {
      return `${firstSentence} बाहर निकलकर दाईं ओर मुड़ें और डायग्नोस्टिक्स कॉरिडोर में जाएं। ${roomLabel} वहीं मिलेगा।`;
    }

    if (destination.floor === 'second') {
      return `${firstSentence} बाहर निकलकर बाईं ओर मुड़ें और विशेषज्ञ परामर्श कॉरिडोर में जाएं। ${roomLabel} वहीं मिलेगा।`;
    }

    if (destination.id === 'emergency') {
      return `${firstSentence} बाहर निकलकर दाईं ओर इमरजेंसी कॉरिडोर में जाएं। ${roomLabel} वहीं मिलेगा।`;
    }

    return `${firstSentence} बाहर निकलकर भूतल लॉबी में जाएं। ${roomLabel} वहीं मिलेगा।`;
  }

  const liftDir = goingDown ? 'down' : 'up';
  const firstSentence = `For ${destName}, take the Central Lift ${liftDir} from ${startName} to the ${endFloor.name}.`;

  if (status === 'staff_assisted' || destination.floor === 'third') {
    return `${firstSentence} Stop at the Nurse Station for staff-assisted visitor guidance to ${roomLabel}.`;
  }

  if (destination.floor === 'first') {
    return `${firstSentence} Exit and turn right into the Diagnostics Corridor. You will find ${roomLabel} ahead.`;
  }

  if (destination.floor === 'second') {
    return `${firstSentence} Exit and turn left into the Specialist Consultation Corridor. You will find ${roomLabel} ahead.`;
  }

  if (destination.id === 'emergency') {
    return `${firstSentence} Exit and turn right into the Emergency Corridor. You will find ${roomLabel} ahead.`;
  }

  return `${firstSentence} Exit into the Ground Floor lobby, where you will find ${roomLabel}.`;
}

function buildSameFloorSpokenRoute(navResult) {
  const { language = 'en', startingLocation, destination, status } = navResult;
  const startId = startingLocation?.id || 'main-reception';
  const startName = getSpokenStartName(startingLocation, language);
  const destName = getSpokenDestName(destination);
  const roomLabel = localizeRoomOrCounter(destination.roomOrCounter, language);
  const endFloor = getFloorInfo(destination.floor, language);

  if (startId === destination.id) {
    if (language === 'te') {
      return `మీరు ఇప్పటికే ${endFloor.name} లోని ${destName} (${roomLabel}) వద్ద ఉన్నారు.`;
    }
    if (language === 'hi') {
      return `आप पहले से ही ${endFloor.name} पर ${destName} (${roomLabel}) के पास हैं।`;
    }
    return `You are already at ${destName}, ${roomLabel} on the ${endFloor.name}.`;
  }

  if (status === 'staff_assisted' || destination.floor === 'third') {
    if (language === 'te') {
      return `${destName} కోసం ${startName} నుంచి మూడవ అంతస్తు నర్స్ స్టేషన్ వద్దకు వెళ్లి, ${roomLabel} కోసం సిబ్బంది సహాయం తీసుకోండి.`;
    }
    if (language === 'hi') {
      return `${destName} के लिए ${startName} से तीसरी मंजिल के नर्स स्टेशन पर जाएं और ${roomLabel} के लिए स्टाफ की सहायता लें।`;
    }
    return `For ${destName}, go from ${startName} to the Third Floor Nurse Station for staff-assisted visitor guidance to ${roomLabel}.`;
  }

  if (destination.floor === 'ground' && startId === 'main-reception') {
    if (destination.id === 'registration') {
      if (language === 'te') {
        return `రిజిస్ట్రేషన్ కోసం మెయిన్ రిసెప్షన్ నుంచి ఎడమవైపు తిరిగి లాబీలో ముందుకు వెళ్లండి. ${roomLabel} అక్కడే ఉంటుంది.`;
      }
      if (language === 'hi') {
        return `रजिस्ट्रेशन के लिए मुख्य रिसेप्शन से बाईं ओर मुड़कर लॉबी में आगे बढ़ें। ${roomLabel} वहीं मिलेगा।`;
      }
      return `For Registration, turn left from Main Reception along the lobby to find ${roomLabel}.`;
    }

    if (destination.id === 'pharmacy') {
      if (language === 'te') {
        return `ఫార్మసీ కోసం మెయిన్ రిసెప్షన్ నుంచి కుడివైపు తిరిగి మెయిన్ లాబీ దాటి ముందుకు వెళ్లండి. ${roomLabel} అక్కడే ఉంటుంది.`;
      }
      if (language === 'hi') {
        return `फार्मेसी के लिए मुख्य रिसेप्शन से दाईं ओर मुड़कर लॉबी के आगे बढ़ें। ${roomLabel} वहीं मिलेगा।`;
      }
      return `For Pharmacy, turn right from Main Reception past the seating area to find ${roomLabel}.`;
    }

    if (destination.id === 'emergency') {
      if (language === 'te') {
        return `ఎమర్జెన్సీ విభాగం కోసం మెయిన్ రిసెప్షన్ నుంచి వెంటనే కుడివైపు ఎమర్జెన్సీ కారిడార్లో నేరుగా వెళ్లండి. ${roomLabel} అక్కడే ఉంటుంది.`;
      }
      if (language === 'hi') {
        return `आपातकालीन विभाग के लिए मुख्य रिसेप्शन से तुरंत दाईं ओर इमरजेंसी कॉरिडोर में सीधे जाएं। ${roomLabel} वहीं मिलेगा।`;
      }
      return `For the Emergency Department, turn right immediately from Main Reception and follow the Emergency Corridor straight ahead to ${roomLabel}.`;
    }

    if (destination.id === 'general-enquiry') {
      if (language === 'te') {
        return `జనరల్ ఎంక్వైరీ ${roomLabel} మెయిన్ రిసెప్షన్ పక్కనే ఉంది.`;
      }
      if (language === 'hi') {
        return `सामान्य पूछताछ ${roomLabel} मुख्य रिसेप्शन के ठीक बगल में है।`;
      }
      return `General Enquiry ${roomLabel} is directly next to Main Reception.`;
    }
  }

  if (language === 'te') {
    const via = destination.floor === 'ground' ? 'మెయిన్ రిసెప్షన్ దాటి గ్రౌండ్ ఫ్లోర్ లాబీలో' : `${endFloor.corridor} లో`;
    return `${destName} కోసం ${startName} నుంచి ${via} నేరుగా ముందుకు వెళ్లండి. ${roomLabel} అక్కడే ఉంటుంది.`;
  }

  if (language === 'hi') {
    const via = destination.floor === 'ground' ? 'मुख्य रिसेप्शन के पास से ग्राउंड फ्लोर लॉबी में' : `${endFloor.corridor} में`;
    return `${destName} के लिए ${startName} से ${via} सीधे आगे बढ़ें। ${roomLabel} वहीं मिलेगा।`;
  }

  const via = destination.floor === 'ground' ? 'past Main Reception along the Ground Floor lobby' : `straight along the ${endFloor.corridor}`;
  return `For ${destName}, continue ${via} from ${startName}. You will find ${roomLabel} ahead.`;
}

/**
 * Build a natural, concise, localized spoken instruction from a navigation result.
 * Never includes visitor route steps for restricted destinations.
 */
export function buildSpokenText(navResult) {
  if (!navResult) return '';

  if (navResult.status === 'restricted') {
    return navResult.notice || navResult.message || '';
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

  const startFloorId = navResult.startingLocation?.floor || 'ground';
  const endFloorId = navResult.destination.floor;

  const routeSentence =
    startFloorId === endFloorId
      ? buildSameFloorSpokenRoute(navResult)
      : buildMultiFloorSpokenRoute(navResult);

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
    onSpeechStart,
    onSpeechEnd,
    onSpeechError
  } = {},
  win = globalThis
) {
  const result = resolveNavigation(query, { language, startingLocationId });
  const spokenText = buildSpokenText(result);

  let speechOutcome = { spoken: false, reason: 'empty-text' };
  if (spokenText) {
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
