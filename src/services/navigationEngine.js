import directory from '../data/hospitalDirectory.json' with { type: 'json' };
import uiStrings from '../data/uiStrings.json' with { type: 'json' };
import { hasNaturalEmergencyPhrase, isFigurativeHeart, resolveNaturalIntent } from './intentUnderstanding.js';
import {
  calculateRoute,
  getFloorInfo,
  getGraphNodeLabel
} from './hospitalGraph.js';

const SUPPORTED_LANGUAGES = new Set(['en', 'te', 'hi']);

const FLOOR_BY_ID = new Map(directory.floors.map((floor) => [floor.id, floor]));
const DESTINATION_BY_ID = new Map(directory.destinations.map((dest) => [dest.id, dest]));

const MAIN_RECEPTION_ALIASES = [
  'main reception',
  'reception',
  'main lobby',
  'front desk',
  'entrance',
  'మెయిన్ రిసెప్షన్',
  'రిసెప్షన్',
  'मुख्य रिसेप्शन',
  'रिसेप्शन'
];

const URGENT_CONTEXT_WORDS = [
  'help',
  'urgent',
  'urgently',
  'immediately',
  'right now',
  'now',
  'quick',
  'quickly',
  'fast',
  'critical',
  'serious',
  'pain',
  'bleeding',
  'accident',
  'unconscious',
  'collapsed',
  'fainted',
  'breathing',
  'ambulance',
  'వెంటనే',
  'సహాయం',
  'తక్షణమే',
  'तुरंत',
  'मदद',
  'जल्दी'
];

const WAYFINDING_LOCATION_WORDS = [
  'where',
  'location',
  'direction',
  'directions',
  'route',
  'floor',
  'room',
  'department',
  'ward',
  'counter',
  'which floor',
  'how to reach',
  'how do i get',
  'take me to',
  'go to',
  'find',
  'ఎక్కడ',
  'దారి',
  'ఫ్లోర్',
  'విభాగం',
  'कहाँ',
  'कहां',
  'रास्ता',
  'किधर',
  'मंजिल',
  'विभाग'
];

/**
 * Normalize text for deterministic multilingual matching.
 * Replaces punctuation with spaces and collapses whitespace.
 */
export function normalizeText(input) {
  if (typeof input !== 'string') return '';
  return input
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .toLowerCase()
    .replace(/[.,!?;:'"“”‘’()[\]{}—–\-_/\\\u0964\u0965]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isAsciiOnly(str) {
  return /^[\x20-\x7E]+$/.test(str);
}

/**
 * Match a normalized alias/phrase against a normalized query.
 * Uses strict token boundaries for ASCII phrases and short Unicode tokens
 * so unrelated words never accidentally match.
 */
function matchesPhrase(normalizedQuery, normalizedPhrase) {
  if (!normalizedQuery || !normalizedPhrase) return false;

  if (isAsciiOnly(normalizedPhrase) || normalizedPhrase.length <= 2) {
    const pattern = new RegExp(`(?:^| )${escapeRegex(normalizedPhrase)}(?:$| )`);
    return pattern.test(normalizedQuery);
  }

  return normalizedQuery.includes(normalizedPhrase);
}

function resolveLanguage(language) {
  return SUPPORTED_LANGUAGES.has(language) ? language : 'en';
}

function getMainReceptionDestination(language) {
  const floor = getFloorInfo('ground', language);
  return {
    id: 'main-reception',
    name: getGraphNodeLabel('main-reception', language),
    nameEn: 'Main Reception',
    floor: 'ground',
    floorName: floor.name,
    corridor: floor.corridor,
    roomOrCounter:
      language === 'te' ? 'మెయిన్ లాబీ' : language === 'hi' ? 'मुख्य लॉबी' : 'Main Lobby',
    policy: 'public'
  };
}

function buildMainReceptionResponse(language, startingLocationId = 'main-reception') {
  const effectiveStartId = normalizeStartingLocationId(startingLocationId);
  const startingLocation = formatStartingLocation(effectiveStartId, language);
  const destination = getMainReceptionDestination(language);
  const { routePlan, steps } = calculateRoute(effectiveStartId, 'main-reception', language);
  return {
    status: 'found',
    language,
    isUrgentEmergency: false,
    requiresStaffAssistance: false,
    policy: 'public',
    startingLocation,
    destination,
    routePlan,
    steps,
    notice: null,
    message: null,
    options: []
  };
}

function formatDestination(dest, language) {
  if (!dest) return null;
  const floor = FLOOR_BY_ID.get(dest.floor);
  return {
    id: dest.id,
    name: dest.name[language] || dest.name.en,
    nameEn: dest.name.en,
    floor: dest.floor,
    floorName: floor ? floor.name[language] || floor.name.en : dest.floor,
    corridor: floor ? floor.corridor[language] || floor.corridor.en : '',
    roomOrCounter: dest.roomOrCounter,
    policy: dest.policy
  };
}

function normalizeStartingLocationId(startId) {
  if (!startId || typeof startId !== 'string' || startId === 'main-reception') {
    return 'main-reception';
  }
  const dest = DESTINATION_BY_ID.get(startId);
  if (!dest || dest.policy === 'restricted') {
    return 'main-reception';
  }
  return startId;
}

function formatStartingLocation(startId, language) {
  const validStartId = normalizeStartingLocationId(startId);
  if (validStartId === 'main-reception') {
    const floor = getFloorInfo('ground', language);
    return {
      id: 'main-reception',
      name: getGraphNodeLabel('main-reception', language),
      floor: 'ground',
      floorName: floor.name
    };
  }

  const dest = DESTINATION_BY_ID.get(validStartId);
  const floor = getFloorInfo(dest.floor, language);
  return {
    id: dest.id,
    name: dest.name[language] || dest.name.en,
    floor: dest.floor,
    floorName: floor.name
  };
}

function hasUrgentEmergencyIntent(normalizedQuery) {
  // Natural wording for cardiac/breathing emergencies ("gunde noppi", "seene mein dard", ...)
  if (hasNaturalEmergencyPhrase(normalizedQuery)) {
    return true;
  }
  for (const trigger of directory.emergencyUrgentTriggers) {
    const normTrigger = normalizeText(trigger);
    if (matchesPhrase(normalizedQuery, normTrigger)) {
      return true;
    }
  }

  const mentionsEmergencyWord =
    matchesPhrase(normalizedQuery, 'emergency') ||
    matchesPhrase(normalizedQuery, 'అత్యవసర') ||
    matchesPhrase(normalizedQuery, 'ఆపత్కాల') ||
    matchesPhrase(normalizedQuery, 'आपातकालीन') ||
    matchesPhrase(normalizedQuery, 'इमरजेंसी');

  if (!mentionsEmergencyWord) {
    return false;
  }

  const hasUrgentContext = URGENT_CONTEXT_WORDS.some((word) =>
    matchesPhrase(normalizedQuery, normalizeText(word))
  );
  if (hasUrgentContext) {
    return true;
  }

  const hasWayfindingContext = WAYFINDING_LOCATION_WORDS.some((word) =>
    matchesPhrase(normalizedQuery, normalizeText(word))
  );
  if (hasWayfindingContext) {
    return false;
  }

  return false;
}

function scoreDestinations(normalizedQuery) {
  const matches = [];

  for (const dest of directory.destinations) {
    let bestScore = 0;

    const candidates = [dest.name.en, dest.name.te, dest.name.hi, ...dest.aliases];
    for (const alias of candidates) {
      const normAlias = normalizeText(alias);
      if (!normAlias) continue;

      if (normalizedQuery === normAlias) {
        bestScore = Math.max(bestScore, 1000 + normAlias.length);
      } else if (matchesPhrase(normalizedQuery, normAlias)) {
        const tokenCount = normAlias.split(' ').length;
        const score = 100 + tokenCount * 20 + normAlias.length;
        bestScore = Math.max(bestScore, score);
      }
    }

    if (bestScore > 0) {
      matches.push({ dest, score: bestScore });
    }
  }

  matches.sort((a, b) => b.score - a.score);
  return matches;
}

function findAmbiguousGroup(normalizedQuery) {
  let bestGroup = null;
  let bestLength = 0;

  for (const group of directory.ambiguousGroups) {
    for (const trigger of group.triggers) {
      const normTrigger = normalizeText(trigger);
      if (matchesPhrase(normalizedQuery, normTrigger) && normTrigger.length > bestLength) {
        bestGroup = group;
        bestLength = normTrigger.length;
      }
    }
  }

  return bestGroup;
}

/**
 * Parse multilingual "from X to Y" or "I am at X, where is Y" query patterns.
 * Returns { startFragment, endFragment } or null when no explicit origin is stated.
 */
export function parseFromToQuery(normalizedQuery) {
  if (!normalizedQuery) return null;

  // 1. "I am at <X> where is <Y>" / "I am in <X> how do I reach <Y>"
  const englishAtMatch = normalizedQuery.match(
    /^(?:i am|i m|im|currently|right now)?\s*(?:at|in|near)\s+(.+?)\s+(?:where is|how do i reach|how to reach|how do i get to|how to get to|directions to|take me to|need to go to|go to|to)\s+(.+)$/
  );
  if (englishAtMatch) {
    return {
      startFragment: englishAtMatch[1].trim(),
      endFragment: englishAtMatch[2].trim()
    };
  }

  // 2. "from <X> to <Y>" or "from <X> where is <Y>"
  const fromToMatch = normalizedQuery.match(
    /^(?:how to go |how do i reach |how do i get |directions )?from\s+(.+?)\s+(?:to|how do i reach|how to reach|where is)\s+(.+)$/
  );
  if (fromToMatch) {
    return {
      startFragment: fromToMatch[1].trim(),
      endFragment: fromToMatch[2].trim()
    };
  }

  // 3. "how do I reach <Y> from <X>" / "<Y> from <X>"
  const trailingFromMatch = normalizedQuery.match(/^(.+?)\s+from\s+(.+)$/);
  if (trailingFromMatch) {
    return {
      startFragment: trailingFromMatch[2].trim(),
      endFragment: trailingFromMatch[1].trim()
    };
  }

  // 4. Telugu / Tenglish: "<X> nunchi <Y>" / "<X> nundi <Y>" / "<X> నుండి <Y>" / "<X> నుంచి <Y>"
  const teluguFromMatch = normalizedQuery.match(
    /^(.+?)\s+(?:nunchi|nundi|నుండి|నుంచి)\s+(.+)$/
  );
  if (teluguFromMatch) {
    return {
      startFragment: teluguFromMatch[1].trim(),
      endFragment: teluguFromMatch[2].trim()
    };
  }

  // 5. Telugu: "నేను <X> వద్ద ఉన్నాను <Y>"
  const teluguAtMatch = normalizedQuery.match(
    /^(?:నేను\s+)?(.+?)\s+(?:వద్ద ఉన్నాను|లో ఉన్నాను)\s+(.+)$/
  );
  if (teluguAtMatch) {
    return {
      startFragment: teluguAtMatch[1].trim(),
      endFragment: teluguAtMatch[2].trim()
    };
  }

  // 6. Hindi: "मैं <X> में हूं <Y>" / "main <X> me hoon <Y>"
  const hindiAtMatch = normalizedQuery.match(
    /^(?:मैं|main)\s+(.+?)\s+(?:में हूं|में हूँ|पर हूं|पर हूँ|me hoon|mein hoon|me hu|mein hu)\s+(.+)$/
  );
  if (hindiAtMatch) {
    return {
      startFragment: hindiAtMatch[1].trim(),
      endFragment: hindiAtMatch[2].trim()
    };
  }

  // 7. Hindi / Hinglish: "<X> से <Y>" / "<X> se <Y>"
  const hindiSeMatch = normalizedQuery.match(/^(.+?)\s+(?:से|se)\s+(.+)$/);
  if (hindiSeMatch) {
    return {
      startFragment: hindiSeMatch[1].trim(),
      endFragment: hindiSeMatch[2].trim(),
      requireResolvedStart: false
    };
  }

  // 8. Bare "<Origin> to <Destination>" (accepted only when BOTH origin and destination resolve)
  const bareToMatch = normalizedQuery.match(/^(.+?)\s+to\s+(.+)$/);
  if (bareToMatch) {
    return {
      startFragment: bareToMatch[1].trim(),
      endFragment: bareToMatch[2].trim(),
      requireResolvedStart: true
    };
  }

  // 9. Bare "<Origin> in <Destination>" (e.g., "Scan centre in Pharmacy" from speech-to-text)
  const bareInMatch = normalizedQuery.match(/^(.+?)\s+in\s+(.+)$/);
  if (bareInMatch) {
    return {
      startFragment: bareInMatch[1].trim(),
      endFragment: bareInMatch[2].trim(),
      requireResolvedStart: true,
      ignoreSameLocation: true
    };
  }

  return null;
}

export function resolveLocationFragment(fragment) {
  const norm = normalizeText(fragment);
  if (!norm) return { status: 'empty' };

  for (const alias of MAIN_RECEPTION_ALIASES) {
    if (matchesPhrase(norm, normalizeText(alias))) {
      return { status: 'matched', id: 'main-reception' };
    }
  }

  const scored = scoreDestinations(norm);
  if (scored.length > 0) {
    const topScore = scored[0].score;
    const tied = scored.filter((m) => m.score === topScore);
    if (tied.length === 1) {
      return { status: 'matched', id: tied[0].dest.id, dest: tied[0].dest };
    }
    return { status: 'ambiguous', candidates: tied.map((m) => m.dest) };
  }

  const ambig = findAmbiguousGroup(norm);
  if (ambig) {
    return {
      status: 'ambiguous',
      group: ambig,
      candidates: ambig.candidates.map((id) => DESTINATION_BY_ID.get(id)).filter(Boolean)
    };
  }

  return { status: 'unknown' };
}

function buildDestinationResponse(
  dest,
  language,
  { isUrgentEmergency = false, startingLocationId = 'main-reception' } = {}
) {
  const strings = uiStrings.strings[language];
  const formatted = formatDestination(dest, language);
  const effectiveStartId = normalizeStartingLocationId(startingLocationId);
  const startingLocation = formatStartingLocation(effectiveStartId, language);

  if (dest.policy === 'restricted') {
    return {
      status: 'restricted',
      language,
      isUrgentEmergency: false,
      requiresStaffAssistance: false,
      policy: dest.policy,
      startingLocation,
      destination: formatted,
      routePlan: null,
      steps: [],
      notice: strings.restrictedNotice,
      message: strings.restrictedNotice,
      options: []
    };
  }

  const { routePlan, steps } = calculateRoute(effectiveStartId, dest.id, language);

  if (dest.policy === 'staff-assisted') {
    return {
      status: 'staff_assisted',
      language,
      isUrgentEmergency: false,
      requiresStaffAssistance: true,
      policy: dest.policy,
      startingLocation,
      destination: formatted,
      routePlan,
      steps,
      notice: strings.staffAssistedNotice,
      message: strings.staffAssistedNotice,
      options: []
    };
  }

  if (isUrgentEmergency) {
    return {
      status: 'emergency',
      language,
      isUrgentEmergency: true,
      requiresStaffAssistance: false,
      policy: dest.policy,
      startingLocation,
      destination: formatted,
      routePlan,
      steps,
      notice: strings.emergencyFastPathBanner,
      message: strings.emergencyFastPathBanner,
      options: []
    };
  }

  return {
    status: 'found',
    language,
    isUrgentEmergency: false,
    requiresStaffAssistance: false,
    policy: dest.policy,
    startingLocation,
    destination: formatted,
    routePlan,
    steps,
    notice: null,
    message: null,
    options: []
  };
}

function buildIntentClarification(candidateIds, language, startId, matchedBy) {
  const candidates = candidateIds
    .map((id) => DESTINATION_BY_ID.get(id))
    .filter((dest) => dest && dest.policy !== 'restricted' && dest.policy !== 'emergency');
  if (candidates.length < 2) return null;
  return {
    status: 'clarification_needed',
    clarificationTarget: 'destination',
    matchedBy,
    language,
    isUrgentEmergency: false,
    requiresStaffAssistance: false,
    policy: null,
    startingLocation: formatStartingLocation(startId, language),
    destination: null,
    steps: [],
    notice: null,
    message:
      language === 'te'
        ? 'మీరు చెప్పిన దానికి ఈ విభాగాలు సరిపోవచ్చు. దయచేసి ఒకదాన్ని ఎంచుకోండి.'
        : language === 'hi'
          ? 'आपकी बात के लिए ये विभाग उपयुक्त हो सकते हैं। कृपया एक चुनें।'
          : 'Based on what you said, one of these may help. Please choose one.',
    options: candidates.map((dest) => formatDestination(dest, language))
  };
}

/**
 * Turn a semantic-service decision into a navigation result. The decision can only pick an
 * EXISTING public destination id; routing is still computed by the verified graph engine.
 * Returns null for anything else (the caller keeps the deterministic "unknown" result).
 */
export function resolveSemanticDecision(decision, { language = 'en', startingLocationId = 'main-reception' } = {}) {
  if (!decision || typeof decision !== 'object') return null;
  const lang = resolveLanguage(language);
  const startId = normalizeStartingLocationId(startingLocationId);

  if (decision.decision === 'route' && typeof decision.destinationId === 'string') {
    const dest = DESTINATION_BY_ID.get(decision.destinationId);
    if (!dest || dest.policy === 'restricted' || dest.policy === 'emergency') return null;
    return {
      ...buildDestinationResponse(dest, lang, { isUrgentEmergency: false, startingLocationId: startId }),
      matchedBy: 'semantic'
    };
  }
  if (decision.decision === 'clarify' && Array.isArray(decision.candidates)) {
    return buildIntentClarification(decision.candidates, lang, startId, 'semantic');
  }
  return null;
}

/**
 * Resolve a patient or caregiver navigation query deterministically.
 * Supports starting-location-aware navigation (defaulting to Main Reception).
 *
 * @param {string} query
 * @param {{ language?: 'en' | 'te' | 'hi', startingLocationId?: string }} [options]
 */
export function resolveNavigation(query, options = {}) {
  const language = resolveLanguage(options.language);
  const defaultStartId = normalizeStartingLocationId(options.startingLocationId);
  const strings = uiStrings.strings[language];
  const normalizedQuery = normalizeText(query);

  if (!normalizedQuery) {
    return {
      status: 'empty',
      language,
      isUrgentEmergency: false,
      requiresStaffAssistance: false,
      policy: null,
      startingLocation: formatStartingLocation(defaultStartId, language),
      destination: null,
      steps: [],
      notice: null,
      message: strings.emptyQueryMessage,
      options: []
    };
  }

  // 1. Explicit urgent/emergency intent fast-path
  if (hasUrgentEmergencyIntent(normalizedQuery)) {
    const emergencyDest = DESTINATION_BY_ID.get('emergency');
    return buildDestinationResponse(emergencyDest, language, {
      isUrgentEmergency: true,
      startingLocationId: defaultStartId
    });
  }

  // 2. Check for multilingual "from X to Y" starting-location query
  let activeStartId = defaultStartId;
  let destinationQuery = normalizedQuery;

  const fromTo = parseFromToQuery(normalizedQuery);
  if (fromTo) {
    const endResolution = resolveLocationFragment(fromTo.endFragment);
    const hasValidEnd =
      endResolution.status === 'matched' || endResolution.status === 'ambiguous';

    if (hasValidEnd) {
      const startResolution = resolveLocationFragment(fromTo.startFragment);

      if (startResolution.status === 'ambiguous') {
        const prompt =
          language === 'te'
            ? 'మీ ప్రస్తుత స్థానం స్పష్టంగా లేదు. దయచేసి మీరు ఎక్కడ ఉన్నారో ఎంచుకోండి:'
            : language === 'hi'
              ? 'आपका प्रारंभिक स्थान स्पष्ट नहीं है। कृपया चुनें कि आप अभी कहाँ हैं:'
              : 'Your starting location is ambiguous. Please clarify where you are starting from:';

        return {
          status: 'clarification_needed',
          clarificationTarget: 'start',
          language,
          isUrgentEmergency: false,
          requiresStaffAssistance: false,
          policy: null,
          startingLocation: formatStartingLocation(defaultStartId, language),
          destination: null,
          steps: [],
          notice: null,
          message: prompt,
          options: startResolution.candidates.map((d) => formatDestination(d, language))
        };
      }

      if (startResolution.status === 'matched') {
        const isSameLocationQualifier =
          fromTo.ignoreSameLocation &&
          endResolution.status === 'matched' &&
          startResolution.id === endResolution.id;
        if (!isSameLocationQualifier) {
          activeStartId = startResolution.id;
          destinationQuery = fromTo.endFragment;
        }
      } else if (
        startResolution.status === 'unknown' &&
        !fromTo.requireResolvedStart &&
        endResolution.status === 'matched'
      ) {
        const unknownStartMsg =
          language === 'te'
            ? 'మీరు చెప్పిన ప్రారంభ స్థానం డైరెక్టరీలో లేదు. దయచేసి మెయిన్ రిసెప్షన్ లేదా జనరల్ ఎంక్వైరీ కౌంటర్ 3 వద్ద సంప్రదించండి.'
            : language === 'hi'
              ? 'आपका बताया गया प्रारंभिक स्थान निर्देशिका में उपलब्ध नहीं है। कृपया मुख्य रिसेप्शन या सामान्य पूछताछ काउंटर 3 से संपर्क करें।'
              : 'That starting location is not in the New Age Hospitals directory. Please select a starting location or check with General Enquiry Counter 3.';

        return {
          status: 'unknown',
          language,
          isUrgentEmergency: false,
          requiresStaffAssistance: false,
          policy: null,
          startingLocation: formatStartingLocation(defaultStartId, language),
          destination: null,
          steps: [],
          notice: null,
          message: unknownStartMsg,
          fallbackDestination: formatDestination(DESTINATION_BY_ID.get('general-enquiry'), language),
          options: []
        };
      }
    }
  }

  // 3. Score specific destination matches
  const scoredMatches = scoreDestinations(destinationQuery);
  if (scoredMatches.length > 0) {
    const topScore = scoredMatches[0].score;
    const tiedTop = scoredMatches.filter((m) => m.score === topScore);

    if (tiedTop.length === 1) {
      return buildDestinationResponse(tiedTop[0].dest, language, {
        isUrgentEmergency: false,
        startingLocationId: activeStartId
      });
    }

    return {
      status: 'clarification_needed',
      clarificationTarget: 'destination',
      language,
      isUrgentEmergency: false,
      requiresStaffAssistance: false,
      policy: null,
      startingLocation: formatStartingLocation(activeStartId, language),
      destination: null,
      steps: [],
      notice: null,
      message:
        language === 'te'
          ? 'దయచేసి మీరు ఏ విభాగానికి వెళ్లాలనుకుంటున్నారో స్పష్టంగా ఎంచుకోండి.'
          : language === 'hi'
            ? 'कृपया स्पष्ट करें कि आप इनमें से किस स्थान पर जाना चाहते हैं।'
            : 'Please clarify which of these destinations you would like to visit.',
      options: tiedTop.map((m) => formatDestination(m.dest, language))
    };
  }

  // 3b. Natural-language intent (symptoms, body parts, services, indirect descriptions).
  // Runs only after exact names/aliases failed, and before the generic "which doctor?" prompt,
  // so "I broke my hand, which doctor?" reaches Orthopaedics instead of a five-way question.
  const naturalIntent = isFigurativeHeart(normalizedQuery)
    ? null
    : resolveNaturalIntent(destinationQuery) ||
      (destinationQuery !== normalizedQuery ? resolveNaturalIntent(normalizedQuery) : null);
  if (naturalIntent?.destinationId) {
    const intentDest = DESTINATION_BY_ID.get(naturalIntent.destinationId);
    if (intentDest && intentDest.policy !== 'restricted' && intentDest.policy !== 'emergency') {
      return {
        ...buildDestinationResponse(intentDest, language, {
          isUrgentEmergency: false,
          startingLocationId: activeStartId
        }),
        matchedBy: 'intent',
        intentCues: naturalIntent.reason
      };
    }
  } else if (naturalIntent?.candidates?.length > 1) {
    const clarification = buildIntentClarification(naturalIntent.candidates, language, activeStartId, 'intent');
    if (clarification) return clarification;
  }

  // 4. Ambiguous generic queries (e.g., "scan centre", "ward", "doctor")
  const ambiguousGroup = findAmbiguousGroup(destinationQuery);
  if (ambiguousGroup) {
    return {
      status: 'clarification_needed',
      clarificationTarget: 'destination',
      language,
      isUrgentEmergency: false,
      requiresStaffAssistance: false,
      policy: null,
      startingLocation: formatStartingLocation(activeStartId, language),
      destination: null,
      steps: [],
      notice: null,
      message: ambiguousGroup.prompt[language] || ambiguousGroup.prompt.en,
      options: ambiguousGroup.candidates
        .map((id) => DESTINATION_BY_ID.get(id))
        .filter(Boolean)
        .map((dest) => formatDestination(dest, language))
    };
  }

  // 5. Main Reception as a destination (e.g., "Reception", "రిసెప్షన్", "Where is Reception?")
  if (MAIN_RECEPTION_ALIASES.some((alias) => matchesPhrase(destinationQuery, normalizeText(alias)))) {
    return buildMainReceptionResponse(language, activeStartId);
  }

  // 6. Unknown destination — never invent directions
  return {
    status: 'unknown',
    language,
    isUrgentEmergency: false,
    requiresStaffAssistance: false,
    policy: null,
    startingLocation: formatStartingLocation(activeStartId, language),
    destination: null,
    steps: [],
    notice: null,
    message: strings.unknownMessage,
    fallbackDestination: formatDestination(DESTINATION_BY_ID.get('general-enquiry'), language),
    options: []
  };
}

/**
 * Look up a single destination and its route by ID from a given starting location.
 */
export function getDestinationById(id, language = 'en', startingLocationId = 'main-reception') {
  const lang = resolveLanguage(language);
  if (id === 'main-reception') {
    return buildMainReceptionResponse(lang, startingLocationId);
  }
  const dest = DESTINATION_BY_ID.get(id);
  if (!dest) return null;
  return buildDestinationResponse(dest, lang, { startingLocationId });
}

/**
 * Return all 4 floors and their 18 destinations localized for UI directory rendering.
 */
export function getDirectoryByFloor(language = 'en') {
  const lang = resolveLanguage(language);
  return directory.floors.map((floor) => ({
    id: floor.id,
    level: floor.level,
    name: floor.name[lang] || floor.name.en,
    corridor: floor.corridor[lang] || floor.corridor.en,
    destinations: directory.destinations
      .filter((d) => d.floor === floor.id)
      .map((d) => formatDestination(d, lang))
  }));
}

/**
 * Return selectable starting locations (Main Reception + public/assisted destinations).
 * Operation Theatre is excluded because visitors are never inside OT.
 */
export function getStartingLocationOptions(language = 'en') {
  const lang = resolveLanguage(language);
  const mainReception = formatStartingLocation('main-reception', lang);
  const destinations = directory.destinations
    .filter((d) => d.policy !== 'restricted')
    .map((d) => ({
      id: d.id,
      name: d.name[lang] || d.name.en,
      floor: d.floor,
      floorName: getFloorInfo(d.floor, lang).name
    }));

  return [mainReception, ...destinations];
}
