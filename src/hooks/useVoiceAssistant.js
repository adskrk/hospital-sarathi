import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildSpokenText,
  processClarificationSelection,
  processNavigationQuery
} from '../services/assistantCoordinator.js';
import {
  getDestinationById,
  getStartingLocationOptions,
  normalizeText,
  parseFromToQuery,
  resolveLocationFragment,
  resolveNavigation
} from '../services/navigationEngine.js';
import {
  createSpeechRecognizer,
  isSpeechRecognitionSupported,
  mapRecognitionError
} from '../services/speechRecognition.js';
import { resolveSemantic } from '../services/semanticIntent.js';
import {
  addStop,
  completeCurrent,
  createSession,
  currentStop,
  describeSession,
  isExpired,
  parseVisitCommand,
  parseVisitPlan,
  skipCurrent
} from '../services/visitSession.js';
import {
  allTokensInActive,
  isFuzzyEcho,
  stripEchoPrefix,
  tokenizeNormalized
} from '../services/voiceEcho.js';
import {
  getVoiceDiagnostics,
  isSpeechSynthesisSupported,
  speakResponse,
  stopSpeaking
} from '../services/speechSynthesis.js';

const REPEAT_COMMANDS = new Set(
  [
    // English
    'repeat',
    'repeat that',
    'repeat it',
    'repeat please',
    'repeat directions',
    'repeat the directions',
    'say again',
    'say that again',
    'say it again',
    'tell me again',
    'can you repeat',
    'can you repeat that',
    'please repeat',
    'speak again',
    'one more time',
    'once again',
    'pardon',
    // Telugu
    'మళ్లీ చెప్పండి',
    'మళ్ళీ చెప్పండి',
    'మళ్ళీ చెప్పు',
    'మళ్ళీ మళ్ళీ చెప్పు',
    'మళ్ళీ మళ్ళీ చెప్పండి',
    'మళ్లీ చెప్పు',
    'మళ్లీ చెప్తారా',
    'మళ్లీ వినండి',
    'ఇంకోసారి చెప్పు',
    'ఇంకోసారి చెప్పండి',
    'మరోసారి చెప్పండి',
    'మరోసారి చెప్పు',
    'ఒకసారి మళ్ళీ చెప్పు',
    'రిపీట్',
    'repeat cheppandi',
    'malli cheppandi',
    'malli cheppu',
    // Hindi
    'दोहराएं',
    'दोहराएँ',
    'फिर से बताएं',
    'फिर से बताओ',
    'एक बार फिर बताओ',
    'और एक बार बताओ',
    'दोबारा बताओ',
    'फिर से सुनाओ',
    'दोबारा सुनाइए',
    'फिर से बताइए',
    'फिर से बोलिए',
    'फिर से कहो',
    'फिर से कहें',
    'फिर से सुनें',
    'एक बार और',
    'एक बार फिर से',
    'रिपीट',
    'dobara batao',
    'dobara boliye',
    'phir se batao',
    'fir se batao'
  ].map((cmd) => normalizeText(cmd))
);

const STOP_SPEAKING_COMMANDS = new Set(
  [
    'stop speaking',
    'stop talking',
    'stop',
    'please stop',
    'stop please',
    'stop it',
    'stop now',
    'okay stop',
    'ok stop',
    'stop voice',
    'stop audio',
    'be quiet',
    'quiet',
    'mute',
    'మాట్లాడటం ఆపు',
    'మాట్లాడటం ఆపండి',
    'ఆపండి',
    'ఆపు',
    'ఆపేయ్',
    'ఆపేయండి',
    'వాయిస్ ఆపు',
    'స్టాప్',
    'స్టాప్ స్పీకింగ్',
    'बोलना बंद करो',
    'बोलना बंद कीजिए',
    'बस करो',
    'बस कीजिए',
    'रुको',
    'रुकिए',
    'चुप हो जाओ',
    'आवाज़ बंद करो',
    'स्टॉप'
  ].map((cmd) => normalizeText(cmd))
);

const CANCEL_COMMANDS = new Set(
  [
    'cancel',
    'never mind',
    'nevermind',
    'start over',
    'forget it',
    'reset',
    'రద్దు చేయి',
    'రద్దు చేయండి',
    'వద్దులే',
    'వద్దు',
    'మళ్ళీ మొదలుపెట్టు',
    'క్యాన్సిల్',
    'छोड़ दो',
    'छोड़िए',
    'रहने दो',
    'रहने दीजिए',
    'रद्द करो',
    'फिर से शुरू करो',
    'कैंसल'
  ].map((cmd) => normalizeText(cmd))
);

const HELP_COMMANDS = new Set(
  [
    'what can i say',
    'what can i ask',
    'what can i ask you',
    'what can i ask here',
    'help',
    'help me',
    'what can you do',
    'how can you help',
    'how does this work',
    'commands',
    'show help',
    'నేను ఏమి అడగవచ్చు',
    'నేను ఏమీ అడగవచ్చు',
    'ఏమి అడగవచ్చు',
    'ఏమీ అడగవచ్చు',
    'సహాయం',
    'హెల్ప్',
    'నాకు సహాయం కావాలి',
    'మీరు ఏమి చేయగలరు',
    'ఎలా అడగాలి',
    'मैं क्या पूछ सकता हूँ',
    'मैं क्या पूछ सकता हूं',
    'मैं क्या पूछ सकती हूँ',
    'मैं क्या पूछ सकती हूं',
    'क्या पूछ सकते हैं',
    'मदद',
    'सहायता',
    'हेल्प',
    'आप क्या कर सकते हैं',
    'आप क्या मदद कर सकते हैं'
  ].map((cmd) => normalizeText(cmd))
);

const BARE_CHANGE_DESTINATION_COMMANDS = new Set(
  [
    'change destination',
    'change my destination',
    'different destination',
    'another destination',
    'డెస్టినేషన్ మార్చు',
    'గమ్యం మార్చు',
    'मंज़िल बदलो',
    'गंतव्य बदलो'
  ].map((cmd) => normalizeText(cmd))
);

const ORDINAL_INDEX_GROUPS = [
  [
    '1',
    'one',
    'first',
    'first one',
    'option 1',
    'option one',
    'number 1',
    'number one',
    'the first',
    'the first one',
    '1st',
    'ఒకటి',
    'మొదటి',
    'మొదటిది',
    'पहला',
    'पहला वाला',
    'एक',
    'नंबर एक'
  ],
  [
    '2',
    'two',
    'second',
    'second one',
    'option 2',
    'option two',
    'number 2',
    'number two',
    'the second',
    'the second one',
    '2nd',
    'రెండు',
    'రెండవ',
    'రెండోది',
    'రెండవది',
    'दूसरा',
    'दूसरा वाला',
    'दो',
    'नंबर दो'
  ],
  [
    '3',
    'three',
    'third',
    'third one',
    'option 3',
    'option three',
    'number 3',
    'number three',
    'the third',
    'the third one',
    '3rd',
    'మూడు',
    'మూడవ',
    'మూడోది',
    'మూడవది',
    'तीसरा',
    'तीसरा वाला',
    'तीन',
    'नंबर तीन'
  ],
  [
    '4',
    'four',
    'fourth',
    'fourth one',
    'option 4',
    'option four',
    'number 4',
    'number four',
    'the fourth',
    'the fourth one',
    '4th',
    'నాలుగు',
    'నాలుగవ',
    'నాలుగోది',
    'నాలుగవది',
    'चौथा',
    'चौथा वाला',
    'चार',
    'नंबर चार'
  ],
  [
    '5',
    'five',
    'fifth',
    'fifth one',
    'option 5',
    'option five',
    'number 5',
    'number five',
    'the fifth',
    'the fifth one',
    '5th',
    'ఐదు',
    'ఐదవ',
    'ఐదోది',
    'ఐదవది',
    'पांचवा',
    'पाँचवाँ',
    'पांच',
    'पाँच',
    'नंबर पांच'
  ]
].map((group) => new Set(group.map((item) => normalizeText(item))));

export function isRepeatCommand(query) {
  const norm = normalizeText(query);
  return Boolean(norm && REPEAT_COMMANDS.has(norm));
}

export function isStopSpeakingCommand(query) {
  const norm = normalizeText(query);
  return Boolean(norm && STOP_SPEAKING_COMMANDS.has(norm));
}

const ARRIVED_COMMANDS = new Set(
  [
    'arrived', 'i arrived', 'i have arrived', 'i reached', 'i have reached', 'reached', 'i am here', 'im here',
    'i am there', 'i am at the destination',
    'నేను చేరుకున్నాను', 'చేరుకున్నాను', 'వచ్చాను', 'నేను వచ్చాను',
    'मैं पहुँच गया', 'मैं पहुंच गया', 'पहुँच गया', 'पहुंच गया', 'मैं पहुँच गई', 'मैं यहाँ हूँ', 'मैं पहुंच गई'
  ].map((c) => normalizeText(c))
);

export function isArrivedCommand(query) {
  const norm = normalizeText(query);
  return Boolean(norm && ARRIVED_COMMANDS.has(norm));
}

export function isCancelCommand(query) {
  const norm = normalizeText(query);
  return Boolean(norm && CANCEL_COMMANDS.has(norm));
}

export function isHelpCommand(query) {
  const norm = normalizeText(query);
  return Boolean(norm && HELP_COMMANDS.has(norm));
}

export function isBareChangeDestinationCommand(query) {
  const norm = normalizeText(query);
  return Boolean(norm && BARE_CHANGE_DESTINATION_COMMANDS.has(norm));
}

const START_ONLY_PATTERNS = [
  /^(?:i am|i m|im)\s+(?:currently\s+|right now\s+)?(?:at|in|near)\s+(.+?)(?:\s+now|\s+right now)?$/,
  /^my current location is\s+(.+)$/,
  /^(?:start|starting)\s+from\s+(.+)$/,
  /^(?:నేను\s+)?(?:ఇప్పుడు\s+)?(.+?)\s+(?:దగ్గర|వద్ద|లో)\s+ఉన్నాను$/,
  /^నా ప్రస్తుత స్థలం\s+(.+)$/,
  /^(.+?)\s+(?:నుంచి|నుండి)\s+మొదలుపెట్టు$/,
  /^(?:मैं\s+)?(?:अभी\s+)?(.+?)\s+(?:के पास|में|पर)\s+(?:हूँ|हूं)$/,
  /^मेरी\s+(?:वर्तमान|मौजूदा)\s+जगह\s+(.+?)(?:\s+है)?$/,
  /^(.+?)\s+से शुरू\s+(?:करो|कीजिए|करें)$/
];

export function extractStartOnlyFragment(query) {
  const norm = normalizeText(query);
  if (!norm) {
    return null;
  }
  const parsed = parseFromToQuery(norm);
  if (parsed && resolveLocationFragment(parsed.endFragment).status !== 'unknown') {
    return null;
  }
  for (const pattern of START_ONLY_PATTERNS) {
    const match = norm.match(pattern);
    if (match?.[1]?.trim()) {
      return match[1].trim();
    }
  }
  return null;
}

function isSuccessfulNavigationResult(result) {
  return Boolean(
    result &&
    (result.status === 'found' ||
      result.status === 'staff_assisted' ||
      result.status === 'emergency' ||
      result.status === 'restricted')
  );
}

function getNoRepeatMessage(language) {
  if (language === 'te') {
    return 'మళ్లీ చెప్పడానికి మునుపటి దారి లేదు. దయచేసి మీరు వెళ్లాలనుకునే స్థలాన్ని అడగండి.';
  }
  if (language === 'hi') {
    return 'दोहराने के लिए अभी कोई पिछला रास्ता नहीं है। कृपया अपने गंतव्य के बारे में पूछें।';
  }
  return 'There are no previous directions to repeat yet. Please ask for a destination.';
}

function getCancelledMessage(language) {
  if (language === 'te') {
    return 'ప్రస్తుత అభ్యర్థన రద్దు చేయబడింది. మీరు ఎక్కడికి వెళ్లాలనుకుంటున్నారో అడగండి.';
  }
  if (language === 'hi') {
    return 'वर्तमान अनुरोध रद्द कर दिया गया है। कृपया बताएं कि आप कहाँ जाना चाहते हैं।';
  }
  return 'Cancelled. Ask where you would like to go whenever you are ready.';
}

function getHelpMessage(language) {
  if (language === 'te') {
    return 'మీరు విభాగాలు, డాక్టర్లు, స్కాన్లు, లాబొరేటరీలు, వార్డులు లేదా రెండు స్థానాల మధ్య దారుల గురించి అడగవచ్చు—ఉదాహరణకు "బ్లడ్ ల్యాబ్ నుంచి ఫార్మసీ". స్పష్టత అడిగినప్పుడు పేరు లేదా మొదటిది, రెండవది అని చెప్పండి. మళ్లీ చెప్పు, మాట్లాడటం ఆపు, లేదా రద్దు చేయి అని కూడా చెప్పవచ్చు.';
  }
  if (language === 'hi') {
    return 'आप विभागों, डॉक्टरों, स्कैन, लैबोरेटरी, वार्ड या दो स्थानों के बीच का रास्ता पूछ सकते हैं—जैसे "ब्लड लैब से फार्मेसी"। विकल्प आने पर नाम या पहला, दूसरा बोलें। आप फिर से बताओ, बोलना बंद करो, या छोड़ दो भी कह सकते हैं।';
  }
  return 'You can ask for directions to departments, doctors, scans, laboratories, wards, or routes between locations—for example, "Blood Lab to Pharmacy". You can also choose clarification options by name or number, or say repeat that, stop speaking, or cancel.';
}

function buildHelpResult(language) {
  return {
    status: 'help',
    language,
    isUrgentEmergency: false,
    requiresStaffAssistance: false,
    policy: null,
    startingLocation: null,
    destination: null,
    steps: [],
    notice: null,
    message: getHelpMessage(language),
    options: []
  };
}

export function isEchoOfActiveSpeech(transcript, activeSpokenText) {
  const normTranscript = normalizeText(transcript);
  const normActive = normalizeText(activeSpokenText);
  if (!normTranscript || !normActive || normTranscript.length < 8) {
    return false;
  }
  if (
    isStopSpeakingCommand(normTranscript) ||
    isCancelCommand(normTranscript) ||
    isRepeatCommand(normTranscript) ||
    isHelpCommand(normTranscript)
  ) {
    return false;
  }
  return normActive.includes(normTranscript) || isFuzzyEcho(transcript, activeSpokenText);
}

function isInterruptionCommand(phrase) {
  return isStopSpeakingCommand(phrase) || isCancelCommand(phrase) || isRepeatCommand(phrase);
}

/**
 * Find a stop/cancel/repeat command inside a (possibly echo-contaminated) transcript.
 * - Whole transcript equal to a command: unchanged legacy behaviour (all languages).
 * - Otherwise, only when the assistant's speech was audible in this session (echoText given):
 *   the remainder after a leading echo of that speech, or a short trailing phrase that is not
 *   itself part of what the assistant said.
 * Returns the normalized command phrase, or null.
 */
export function findBargeInCommand(text, echoText = '') {
  if (!text) return null;
  if (isInterruptionCommand(text)) return normalizeText(text);
  if (!echoText) return null;

  const rest = stripEchoPrefix(text, echoText);
  if (rest && rest !== text && isInterruptionCommand(rest)) return normalizeText(rest);

  const tokens = tokenizeNormalized(text);
  const echoNorm = normalizeText(echoText);
  for (let k = Math.min(4, tokens.length - 1); k >= 1; k -= 1) {
    const phrase = tokens.slice(-k).join(' ');
    if (isInterruptionCommand(phrase) && !echoNorm.includes(phrase)) {
      return phrase;
    }
  }
  return null;
}

const MAX_CLARIFICATION_LISTEN_ATTEMPTS = 5;

/**
 * Used for microphone sessions opened WHILE the assistant is still speaking its final answer
 * (a barge-in window). Background conversation must not become an "unknown location" query, so
 * such a session only accepts interruption/help commands, start-location statements, or a query
 * the navigation engine can actually resolve.
 */
export function isActionableVoiceQuery(query, language = 'en', startingLocationId = 'main-reception') {
  if (!query || !query.trim()) return false;
  if (isInterruptionCommand(query) || isHelpCommand(query) || isBareChangeDestinationCommand(query)) {
    return true;
  }
  if (extractStartOnlyFragment(query)) return true;
  const probe = resolveNavigation(query, { language, startingLocationId });
  return probe.status !== 'unknown' && probe.status !== 'empty';
}
const MAX_CLARIFICATION_REPROMPTS = 2;
const LISTEN_DURING_SPEECH_NO_SPEECH_MS = 20000;

function getClarificationRepromptMessage(language, options) {
  const names = (options || [])
    .slice(0, 4)
    .map((o) => o.name)
    .join(', ');
  if (language === 'te') {
    return `క్షమించండి, అర్థం కాలేదు. దయచేసి ఎంపికలలో ఒకటి చెప్పండి: ${names}`;
  }
  if (language === 'hi') {
    return `क्षमा करें, समझ नहीं आया। कृपया विकल्पों में से एक बोलें: ${names}`;
  }
  return `Sorry, I didn't catch that. Please say one of the options: ${names}`;
}

function getChangeDestinationPrompt(language) {
  if (language === 'te') {
    return 'మీరు ఏ కొత్త స్థానానికి వెళ్లాలనుకుంటున్నారో చెప్పండి.';
  }
  if (language === 'hi') {
    return 'कृपया बताएं कि आप अब किस स्थान पर जाना चाहते हैं।';
  }
  return 'Sure, where would you like to go instead?';
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasWholeToken(haystack, needle) {
  if (!haystack || !needle) return false;
  if (/^[\x20-\x7E]+$/.test(needle) || needle.length <= 2) {
    return new RegExp(`(?:^| )${escapeRegExp(needle)}(?:$| )`).test(haystack);
  }
  return haystack.includes(needle);
}

/**
 * Match a spoken or typed clarification answer against pending clarification options.
 * Supports exact/phrase option ID/name matches and strict ordinal responses.
 * Returns the uniquely matched option or null when ambiguous/unmatched.
 */
export function matchClarificationOption(query, options) {
  const normQuery = normalizeText(query);
  if (!normQuery || !Array.isArray(options) || options.length === 0) {
    return null;
  }

  for (let idx = 0; idx < ORDINAL_INDEX_GROUPS.length; idx += 1) {
    if (idx < options.length && ORDINAL_INDEX_GROUPS[idx].has(normQuery)) {
      return options[idx];
    }
  }

  const scored = [];
  for (const option of options) {
    const rawCandidates = [
      option?.id ? option.id.replace(/-/g, ' ') : '',
      option?.name ? option.name.split(' — ')[0] : '',
      option?.name || '',
      option?.nameEn ? option.nameEn.split(' — ')[0] : '',
      option?.nameEn || ''
    ];

    let bestScore = 0;
    for (const candidate of rawCandidates) {
      const normCand = normalizeText(candidate);
      if (!normCand) continue;

      if (normQuery === normCand) {
        bestScore = Math.max(bestScore, 1000 + normCand.length);
      } else if (hasWholeToken(normQuery, normCand)) {
        bestScore = Math.max(bestScore, 200 + normCand.length);
      } else if (normQuery.length >= 2 && hasWholeToken(normCand, normQuery)) {
        bestScore = Math.max(bestScore, 100 + normQuery.length);
      } else {
        // Spacing-only differences from speech recognition (e.g. "ఎక్స్ రే" vs "ఎక్స్రే").
        // Equality is safe; containment is limited to short answers and long-enough names.
        const compactQuery = normQuery.replace(/ /g, '');
        const compactCand = normCand.replace(/ /g, '');
        if (compactQuery === compactCand) {
          bestScore = Math.max(bestScore, 900 + compactCand.length);
        } else if (
          compactCand.length >= 4 &&
          normQuery.split(' ').length <= 4 &&
          compactQuery.includes(compactCand)
        ) {
          bestScore = Math.max(bestScore, 150 + compactCand.length);
        }
      }
    }

    if (bestScore > 0) {
      scored.push({ option, score: bestScore });
    }
  }

  if (scored.length === 0) return null;
  scored.sort((a, b) => b.score - a.score);
  const topScore = scored[0].score;
  const tied = scored.filter((item) => item.score === topScore);
  return tied.length === 1 ? tied[0].option : null;
}

const VISIT_STORAGE_KEY = 'sarathi.visit';

function loadStoredVisit() {
  try {
    const raw = globalThis.sessionStorage?.getItem(VISIT_STORAGE_KEY);
    const stored = raw ? JSON.parse(raw) : null;
    return stored && !isExpired(stored) ? stored : null;
  } catch {
    return null;
  }
}

function storeVisit(session) {
  try {
    if (session) globalThis.sessionStorage?.setItem(VISIT_STORAGE_KEY, JSON.stringify(session));
    else globalThis.sessionStorage?.removeItem(VISIT_STORAGE_KEY);
  } catch {
    // storage unavailable: the plan simply lives in memory
  }
}

export function useVoiceAssistant(initialLanguage = 'en') {
  const [language, setLanguageState] = useState(initialLanguage);
  const [startingLocationId, setStartingLocationIdState] = useState('main-reception');
  const [isListening, setIsListening] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [recognizedQuery, setRecognizedQuery] = useState('');
  const [textInput, setTextInput] = useState('');
  const [navResult, setNavResult] = useState(null);
  // Visit plan (ordered stops). Tab-scoped (sessionStorage) and expires, so it never outlives a visit.
  const visitRef = useRef(loadStoredVisit());
  const [visitSession, setVisitSessionState] = useState(visitRef.current);
  const [lastDestination, setLastDestination] = useState(null);
  const [arrivedId, setArrivedId] = useState(null);
  const [statusNotice, setStatusNotice] = useState(null);
  const [voiceDiagnostics, setVoiceDiagnostics] = useState(null);

  const recognizerRef = useRef(null);
  const querySeqRef = useRef(0);
  const languageRef = useRef(language);
  languageRef.current = language;
  const startIdRef = useRef(startingLocationId);
  startIdRef.current = startingLocationId;
  const navResultRef = useRef(navResult);
  navResultRef.current = navResult;
  const pendingDestinationQueryRef = useRef(null);
  const isListeningRef = useRef(isListening);
  isListeningRef.current = isListening;
  const isSpeakingRef = useRef(isSpeaking);
  isSpeakingRef.current = isSpeaking;
  const pendingResumeListeningRef = useRef(false);
  const clarificationAutoResumeCountRef = useRef(0);
  const startListeningRef = useRef(null);
  const activeSpokenTextRef = useRef('');
  // Survives stopAudio(): the last text sent to TTS, used to recognise its echo in the mic.
  const recentSpokenTextRef = useRef('');
  const clarificationRepromptCountRef = useRef(0);
  // Task-based microphone lifecycle: true only from an explicit mic tap until the navigation
  // task is finished. Nothing may open the microphone while this is false.
  const voiceTaskActiveRef = useRef(false);
  // The assistant asked a question that is not a clarification result
  // ("where would you like to go instead?"): the task still needs a spoken answer.
  const awaitingVoiceAnswerRef = useRef(false);
  // True while the current mic session has picked up non-echo user speech.
  const userSpeechHeardRef = useRef(false);

  const speechSupported = isSpeechRecognitionSupported();
  const ttsSupported = isSpeechSynthesisSupported();

  const startingLocations = useMemo(
    () => getStartingLocationOptions(language),
    [language]
  );

  const advanceStartingLocationFromResult = useCallback((result) => {
    if (
      isSuccessfulNavigationResult(result) &&
      result?.destination?.id &&
      result.destination.policy !== 'restricted'
    ) {
      // Present location is NOT advanced here: the user is still where they started until they
      // confirm arrival (markArrived) or finish a plan stop.
      // Session-scoped (memory only): powers the "Back to <last destination>" chip.
      setLastDestination({ id: result.destination.id, name: result.destination.name });
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    const refreshDiagnostics = () => {
      getVoiceDiagnostics().then((diag) => {
        if (mounted) {
          setVoiceDiagnostics(diag);
        }
      });
    };

    refreshDiagnostics();

    const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
    if (synth && typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', refreshDiagnostics);
    }

    return () => {
      mounted = false;
      if (synth && typeof synth.removeEventListener === 'function') {
        synth.removeEventListener('voiceschanged', refreshDiagnostics);
      }
      recognizerRef.current?.abort();
      stopSpeaking();
    };
  }, []);

  const markSpokenText = useCallback((text) => {
    const norm = normalizeText(text || '');
    activeSpokenTextRef.current = norm;
    recentSpokenTextRef.current = norm;
  }, []);

  const stopAudio = useCallback(() => {
    pendingResumeListeningRef.current = false;
    activeSpokenTextRef.current = '';
    stopSpeaking();
    isSpeakingRef.current = false;
    setIsSpeaking(false);
  }, []);

  const isVoiceAnswerPending = () =>
    navResultRef.current?.status === 'clarification_needed' || awaitingVoiceAnswerRef.current;

  // Ends the explicit-tap voice task: mic OFF, no automatic restarts until the next tap.
  const endVoiceTask = useCallback(() => {
    voiceTaskActiveRef.current = false;
    awaitingVoiceAnswerRef.current = false;
    pendingResumeListeningRef.current = false;
    clarificationAutoResumeCountRef.current = 0;
    clarificationRepromptCountRef.current = 0;
    userSpeechHeardRef.current = false;
    if (recognizerRef.current) {
      try {
        recognizerRef.current.abort();
      } catch {
        // Ignore abort errors
      }
      // Detach: any late callback from this session is now ignored (isCurrent() is false).
      recognizerRef.current = null;
    }
    isListeningRef.current = false;
    setIsListening(false);
    setInterimTranscript('');
  }, []);

  // The microphone must never hear the assistant's own voice: when TTS starts, recognition is
  // stopped (the voice task stays active). If a spoken answer is still expected, the mic is
  // re-opened by triggerAutoResumeIfEligible once playback has finished.
  const pauseRecognitionForSpeech = useCallback(() => {
    if (voiceTaskActiveRef.current && isVoiceAnswerPending()) {
      pendingResumeListeningRef.current = true;
    }
    if (recognizerRef.current) {
      try {
        recognizerRef.current.abort();
      } catch {
        // Ignore abort errors
      }
      recognizerRef.current = null;
    }
    isListeningRef.current = false;
    setIsListening(false);
    setInterimTranscript('');
  }, []);

  // Closes the mic once the answer has been delivered and nothing is left to say or ask.
  const finishVoiceTaskIfDone = useCallback(
    (seq) => {
      if (!voiceTaskActiveRef.current) return;
      if (seq !== undefined && seq !== querySeqRef.current) return;
      if (isSpeakingRef.current) return;
      if (isVoiceAnswerPending()) return;
      if (userSpeechHeardRef.current) return;
      endVoiceTask();
    },
    [endVoiceTask]
  );

  const stopListening = useCallback(() => {
    pendingResumeListeningRef.current = false;
    clarificationAutoResumeCountRef.current = 0;
    if (recognizerRef.current) {
      recognizerRef.current.stop();
    }
    isListeningRef.current = false;
    setIsListening(false);
  }, []);

  const handleSpeechOutcome = useCallback((speechOutcome) => {
    if (!speechOutcome.spoken && speechOutcome.reason === 'voice-unavailable') {
      setStatusNotice({
        type: 'info',
        message: speechOutcome.message
      });
    } else if (!speechOutcome.spoken && speechOutcome.reason === 'unsupported') {
      setStatusNotice({
        type: 'info',
        message: speechOutcome.message
      });
    }
  }, []);

  const triggerAutoResumeIfEligible = useCallback(
    (seq) => {
      if (seq !== querySeqRef.current) return;
      if (voiceTaskActiveRef.current && isVoiceAnswerPending()) {
        // Still waiting for the user's spoken answer: re-open the mic if it was blocked during TTS.
        if (pendingResumeListeningRef.current) {
          pendingResumeListeningRef.current = false;
          if (!isListeningRef.current) {
            startListeningRef.current?.();
          }
        }
        return;
      }
      // Answer fully delivered and TTS finished: turn the microphone OFF.
      pendingResumeListeningRef.current = false;
      finishVoiceTaskIfDone(seq);
    },
    [finishVoiceTaskIfDone]
  );

  const scheduleAutoResume = useCallback(
    (source, speechOutcome, speechCompleted, seq) => {
      if (source !== 'voice' || !speechSupported || !voiceTaskActiveRef.current) {
        return;
      }

      if (isVoiceAnswerPending()) {
        // Clarification / follow-up question: stay available, within a bounded number of attempts.
        if (clarificationAutoResumeCountRef.current >= MAX_CLARIFICATION_LISTEN_ATTEMPTS) {
          endVoiceTask();
          return;
        }
        clarificationAutoResumeCountRef.current += 1;
        if (speechOutcome?.spoken && !speechCompleted) {
          // Still speaking: do not listen (the mic would hear the TTS); reopen after playback.
          pendingResumeListeningRef.current = true;
        } else if (!isListeningRef.current) {
          startListeningRef.current?.();
        }
        return;
      }

      // Final answer: the mic stays closed while it is spoken; the task is closed when playback ends
      // (onEnd -> triggerAutoResumeIfEligible), or right away when nothing is being spoken.
      clarificationAutoResumeCountRef.current = 0;
      pendingResumeListeningRef.current = false;
      if (!(speechOutcome?.spoken && !speechCompleted)) {
        finishVoiceTaskIfDone(seq);
      }
    },
    [speechSupported, endVoiceTask, finishVoiceTaskIfDone]
  );

  const speakNotice = useCallback(
    async (text, { source = 'text', seq, autoResume = false } = {}) => {
      let speechCompleted = false;
      markSpokenText(text);
      const outcome = await speakResponse({
        text,
        language: languageRef.current,
        onStart: () => {
          isSpeakingRef.current = true;
          setIsSpeaking(true);
          pauseRecognitionForSpeech();
        },
        onEnd: () => {
          speechCompleted = true;
          activeSpokenTextRef.current = '';
          isSpeakingRef.current = false;
          setIsSpeaking(false);
          if (autoResume && seq !== undefined) {
            triggerAutoResumeIfEligible(seq);
          }
        },
        onError: () => {
          speechCompleted = true;
          activeSpokenTextRef.current = '';
          isSpeakingRef.current = false;
          setIsSpeaking(false);
          if (autoResume && seq !== undefined) {
            triggerAutoResumeIfEligible(seq);
          }
        }
      });

      if (!outcome?.spoken) {
        activeSpokenTextRef.current = '';
      }

      if (autoResume && seq !== undefined && seq === querySeqRef.current) {
        scheduleAutoResume(source, outcome, speechCompleted, seq, false);
      }
      return outcome;
    },
    [markSpokenText, scheduleAutoResume, triggerAutoResumeIfEligible]
  );

  const selectClarification = useCallback(
    async (option, { fromVoice = false } = {}) => {
      const currentLang = languageRef.current;
      const currentNav = navResultRef.current;
      pendingResumeListeningRef.current = false;
      clarificationAutoResumeCountRef.current = 0;
      clarificationRepromptCountRef.current = 0;
      awaitingVoiceAnswerRef.current = false;
      const resumeSource = fromVoice ? 'voice' : 'clarification';
      if (!fromVoice) {
        // Tapping an option is the manual alternative to answering by voice.
        endVoiceTask();
      }

      // If clarifying starting location, update starting location and continue to preserved destination
      if (currentNav?.clarificationTarget === 'start') {
        const pendingDest = pendingDestinationQueryRef.current;
        pendingDestinationQueryRef.current = null;
        setStartingLocationIdState(option.id);
        startIdRef.current = option.id;

        if (pendingDest) {
          const seq = ++querySeqRef.current;
          setRecognizedQuery(pendingDest);
          setIsProcessing(true);
          setStatusNotice(null);
          let speechCompleted = false;
          let resultApplied = false;

          try {
            const outcome = await processNavigationQuery({
              query: pendingDest,
              language: currentLang,
              startingLocationId: option.id,
              source: 'clarification',
              onSpokenText: markSpokenText,
              onSpeechStart: () => {
                isSpeakingRef.current = true;
                setIsSpeaking(true);
                pauseRecognitionForSpeech();
              },
              onSpeechEnd: () => {
                speechCompleted = true;
                isSpeakingRef.current = false;
                setIsSpeaking(false);
                if (resultApplied) triggerAutoResumeIfEligible(seq);
              },
              onSpeechError: () => {
                speechCompleted = true;
                isSpeakingRef.current = false;
                setIsSpeaking(false);
                if (resultApplied) triggerAutoResumeIfEligible(seq);
              }
            });

            if (seq !== querySeqRef.current) {
              return outcome;
            }

            navResultRef.current = outcome.result;
            setNavResult(outcome.result);
            resultApplied = true;
            advanceStartingLocationFromResult(outcome.result);
            handleSpeechOutcome(outcome.speechOutcome);
            scheduleAutoResume(
              resumeSource,
              outcome.speechOutcome,
              speechCompleted,
              seq,
              outcome.result?.status === 'clarification_needed'
            );
            return outcome;
          } finally {
            if (seq === querySeqRef.current) {
              setIsProcessing(false);
            }
          }
        }

        const seq = ++querySeqRef.current;
        setIsProcessing(false);
        navResultRef.current = null;
        setNavResult(null);
        const startSetMsg =
          currentLang === 'te'
            ? `ప్రారంభ స్థానం ${option.name} కు సెట్ చేయబడింది. ఇప్పుడు మీరు ఎక్కడికి వెళ్లాలనుకుంటున్నారో అడగండి.`
            : currentLang === 'hi'
              ? `प्रारंभिक स्थान ${option.name} पर सेट किया गया है। अब पूछें कि आप कहाँ जाना चाहते हैं।`
              : `Starting location set to ${option.name}. Now ask where you would like to go.`;
        setStatusNotice({ type: 'info', message: startSetMsg });
        awaitingVoiceAnswerRef.current = fromVoice;
        if (fromVoice) {
          await speakNotice(startSetMsg, { source: 'voice', seq, autoResume: true });
        }
        return;
      }

      pendingDestinationQueryRef.current = null;
      const seq = ++querySeqRef.current;
      setRecognizedQuery(option.name);
      setIsProcessing(true);
      setStatusNotice(null);
      let speechCompleted = false;
      let resultApplied = false;

      try {
        const outcome = await processClarificationSelection({
          destinationId: option.id,
          language: currentLang,
          startingLocationId: startIdRef.current,
          onSpokenText: markSpokenText,
          onSpeechStart: () => {
            isSpeakingRef.current = true;
            setIsSpeaking(true);
            pauseRecognitionForSpeech();
          },
          onSpeechEnd: () => {
            speechCompleted = true;
            isSpeakingRef.current = false;
            setIsSpeaking(false);
            if (resultApplied) triggerAutoResumeIfEligible(seq);
          },
          onSpeechError: () => {
            speechCompleted = true;
            isSpeakingRef.current = false;
            setIsSpeaking(false);
            if (resultApplied) triggerAutoResumeIfEligible(seq);
          }
        });

        if (seq !== querySeqRef.current) {
          return outcome;
        }

        if (outcome) {
          navResultRef.current = outcome.result;
          setNavResult(outcome.result);
          resultApplied = true;
          advanceStartingLocationFromResult(outcome.result);
          handleSpeechOutcome(outcome.speechOutcome);
          scheduleAutoResume(resumeSource, outcome.speechOutcome, speechCompleted, seq, false);
        }
        return outcome;
      } finally {
        if (seq === querySeqRef.current) {
          setIsProcessing(false);
        }
      }
    },
    [
      advanceStartingLocationFromResult,
      handleSpeechOutcome,
      markSpokenText,
      scheduleAutoResume,
      speakNotice,
      speechSupported,
      triggerAutoResumeIfEligible
    ]
  );

  const replayAudio = useCallback(
    async ({ source = 'text', autoResume = false } = {}) => {
      const currentNav = navResultRef.current;
      if (!currentNav) return;
      const spokenText = buildSpokenText(currentNav);
      if (!spokenText) return;

      const seq = querySeqRef.current;
      let speechCompleted = false;
      markSpokenText(spokenText);

      const outcome = await speakResponse({
        text: spokenText,
        language: languageRef.current,
        onStart: () => {
          isSpeakingRef.current = true;
          setIsSpeaking(true);
          pauseRecognitionForSpeech();
        },
        onEnd: () => {
          speechCompleted = true;
          activeSpokenTextRef.current = '';
          isSpeakingRef.current = false;
          setIsSpeaking(false);
          if (autoResume) {
            triggerAutoResumeIfEligible(seq);
          }
        },
        onError: () => {
          speechCompleted = true;
          activeSpokenTextRef.current = '';
          isSpeakingRef.current = false;
          setIsSpeaking(false);
          if (autoResume) {
            triggerAutoResumeIfEligible(seq);
          }
        }
      });
      if (!outcome?.spoken) {
        activeSpokenTextRef.current = '';
      }
      handleSpeechOutcome(outcome);
      if (autoResume && seq === querySeqRef.current) {
        scheduleAutoResume(source, outcome, speechCompleted, seq, false);
      }
      return outcome;
    },
    [handleSpeechOutcome, markSpokenText, scheduleAutoResume, triggerAutoResumeIfEligible]
  );

  const setPresentLocation = useCallback((id) => {
    setStartingLocationIdState(id);
    startIdRef.current = id;
  }, []);

  const setVisit = useCallback((session) => {
    visitRef.current = session;
    setVisitSessionState(session);
    storeVisit(session);
  }, []);

  const activeVisit = useCallback(() => {
    const session = visitRef.current;
    if (session && isExpired(session)) {
      setVisit(null);
      return null;
    }
    return session;
  }, [setVisit]);

  // Route to one stop of the plan (same pipeline as choosing an option: BFS route + spoken directions).
  const goToStop = useCallback(
    (stop, { fromVoice = false } = {}) => {
      if (navResultRef.current?.clarificationTarget === 'start') {
        navResultRef.current = null;
      }
      return selectClarification({ id: stop.id, name: stop.name }, { fromVoice });
    },
    [selectClarification]
  );

  const speakVisitNotice = useCallback(
    async (message, source) => {
      setStatusNotice({ type: 'info', message });
      const seq = ++querySeqRef.current;
      setIsProcessing(false);
      setInterimTranscript('');
      const outcome = await speakNotice(message, { source, seq, autoResume: source === 'voice' });
      return { visitNotice: true, speechOutcome: outcome };
    },
    [speakNotice]
  );

  // The user confirms they reached the destination currently shown: that becomes their present location.
  const markArrived = useCallback(
    async ({ source = 'text' } = {}) => {
      const nav = navResultRef.current;
      const dest = nav?.destination;
      if (!isSuccessfulNavigationResult(nav) || !dest?.id || dest.policy === 'restricted') return null;
      setPresentLocation(dest.id);
      setArrivedId(dest.id);
      const msg =
        {
          te: `${dest.name} వద్ద ఉన్నారు. తర్వాత ఎక్కడికి వెళ్లాలి?`,
          hi: `आप ${dest.name} पर हैं। आगे कहाँ जाना है?`
        }[languageRef.current] || `You are at ${dest.name}. Where would you like to go next?`;
      return speakVisitNotice(msg, source);
    },
    [setPresentLocation, speakVisitNotice]
  );

  // "Done / next" and "skip": finish the current stop and guide to the next one.
  const advanceVisit = useCallback(
    async (kind = 'next', { source = 'text' } = {}) => {
      const session = activeVisit();
      if (!session) return null;
      const finished = currentStop(session);
      const updated = kind === 'skip' ? skipCurrent(session) : completeCurrent(session);
      setVisit(updated);
      // "Done" = the user reached that stop, so the next route starts from there (a skip does not move them).
      if (kind !== 'skip' && finished) setPresentLocation(finished.id);
      const stop = currentStop(updated);
      if (stop) return goToStop(stop, { fromVoice: source === 'voice' });
      return speakVisitNotice(describeSession(updated, languageRef.current), source);
    },
    [activeVisit, goToStop, setPresentLocation, setVisit, speakVisitNotice]
  );

  const cancelVisit = useCallback(
    async ({ source = 'text' } = {}) => {
      setVisit(null);
      const msg =
        { te: 'మీ ప్లాన్ రద్దు చేయబడింది.', hi: 'आपका प्लान रद्द कर दिया गया है।' }[languageRef.current] ||
        'Your visit plan has been cancelled.';
      return speakVisitNotice(msg, source);
    },
    [setVisit, speakVisitNotice]
  );

  // Start a plan (>= 1 stops) and guide to the first stop.
  const startVisit = useCallback(
    (stops, { source = 'text' } = {}) => {
      const session = createSession(stops);
      setVisit(session);
      setStatusNotice({ type: 'info', message: describeSession(session, languageRef.current) });
      return goToStop(currentStop(session), { fromVoice: source === 'voice' });
    },
    [goToStop, setVisit]
  );

  // "What next?" chip: add a stop; with no active plan this simply starts one.
  const addVisitStop = useCallback(
    (stop, { source = 'text' } = {}) => {
      const session = activeVisit();
      if (!session || !currentStop(session)) {
        return startVisit([stop], { source });
      }
      const updated = addStop(session, stop);
      setVisit(updated);
      setStatusNotice({ type: 'info', message: describeSession(updated, languageRef.current) });
      return null;
    },
    [activeVisit, setVisit, startVisit]
  );

  const runQuery = useCallback(
    async (query, source = 'text') => {
      pendingResumeListeningRef.current = false;
      // A typed/tapped query is the text alternative: it never keeps the microphone open.
      if (source !== 'voice') {
        endVoiceTask();
      }
      // The previous follow-up question (if any) is being answered by this query.
      awaitingVoiceAnswerRef.current = false;

      const activeLang = languageRef.current;

      // 1. Stop speaking (without overwriting navResult, advancing location, or starting a lookup)
      if (isStopSpeakingCommand(query)) {
        ++querySeqRef.current;
        setIsProcessing(false);
        stopAudio();
        setInterimTranscript('');
        if (voiceTaskActiveRef.current && isVoiceAnswerPending()) {
          // Options are still pending: stay available for the spoken choice.
          if (!isListeningRef.current) {
            startListeningRef.current?.();
          }
        } else {
          endVoiceTask();
        }
        return { stoppedSpeaking: true, result: navResultRef.current };
      }

      // 2. Repeat previous response (or explain no previous directions exist)
      if (isRepeatCommand(query)) {
        if (isSpeakingRef.current) {
          stopAudio();
        }
        const seq = ++querySeqRef.current;
        setIsProcessing(false);
        setInterimTranscript('');
        if (isSuccessfulNavigationResult(navResultRef.current)) {
          setStatusNotice(null);
          return replayAudio({ source, autoResume: source === 'voice' });
        }
        const noRepeatMsg = getNoRepeatMessage(activeLang);
        setStatusNotice({ type: 'info', message: noRepeatMsg });
        const outcome = await speakNotice(noRepeatMsg, {
          source,
          seq,
          autoResume: source === 'voice'
        });
        return { repeated: false, speechOutcome: outcome };
      }

      // 2b. Visit-plan voice commands (only while a plan is active and no choice is pending)
      {
        const session = activeVisit();
        const command = session ? parseVisitCommand(query) : null;
        if (command && command !== 'repeat' && navResultRef.current?.status !== 'clarification_needed') {
          if (isSpeakingRef.current) stopAudio();
          setInterimTranscript('');
          if (command === 'next' || command === 'skip') return advanceVisit(command, { source });
          if (command === 'cancel') return cancelVisit({ source });
          if (command === 'where') return speakVisitNotice(describeSession(session, activeLang), source);
        }
      }

      // 2c. "I have arrived" (no active plan): confirm the shown destination as the present location
      if (isArrivedCommand(query) && isSuccessfulNavigationResult(navResultRef.current)) {
        if (isSpeakingRef.current) stopAudio();
        setInterimTranscript('');
        return markArrived({ source });
      }

      // 3. Cancel current interaction (clears pending clarification/context & stops audio safely)
      if (isCancelCommand(query)) {
        ++querySeqRef.current;
        pendingDestinationQueryRef.current = null;
        clarificationAutoResumeCountRef.current = 0;
        clarificationRepromptCountRef.current = 0;
        endVoiceTask();
        stopAudio();
        setIsProcessing(false);
        setInterimTranscript('');
        if (navResultRef.current?.status === 'clarification_needed') {
          navResultRef.current = null;
          setNavResult(null);
        }
        const cancelMsg = getCancelledMessage(activeLang);
        setStatusNotice({ type: 'info', message: cancelMsg });
        const outcome = await speakNotice(cancelMsg, { source, autoResume: false });
        return { cancelled: true, speechOutcome: outcome };
      }

      // 4. Help / supported commands -> dedicated Help result without modifying start/destination
      if (isHelpCommand(query)) {
        if (isSpeakingRef.current) {
          stopAudio();
        }
        const seq = ++querySeqRef.current;
        setIsProcessing(false);
        setInterimTranscript('');
        setRecognizedQuery(query);
        setStatusNotice(null);
        const helpResult = buildHelpResult(activeLang);
        navResultRef.current = helpResult;
        setNavResult(helpResult);
        const outcome = await speakNotice(helpResult.message, {
          source,
          seq,
          autoResume: source === 'voice'
        });
        return { help: true, result: helpResult, speechOutcome: outcome };
      }

      // If assistant is currently speaking, interrupt active TTS/Piper audio immediately
      if (isSpeakingRef.current) {
        stopAudio();
      }

      // 5. Resolve a pending clarification
      const currentNav = navResultRef.current;
      if (
        currentNav?.status === 'clarification_needed' &&
        Array.isArray(currentNav.options) &&
        currentNav.options.length > 0
      ) {
        const matchedOption = matchClarificationOption(query, currentNav.options);
        if (matchedOption) {
          setInterimTranscript('');
          return selectClarification(matchedOption, { fromVoice: source === 'voice' });
        }
      }

      // 6a. Bare "change destination" without naming a new destination
      if (isBareChangeDestinationCommand(query)) {
        const seq = ++querySeqRef.current;
        pendingDestinationQueryRef.current = null;
        setIsProcessing(false);
        setInterimTranscript('');
        const promptMsg = getChangeDestinationPrompt(activeLang);
        awaitingVoiceAnswerRef.current = source === 'voice';
        setStatusNotice({ type: 'info', message: promptMsg });
        const outcome = await speakNotice(promptMsg, {
          source,
          seq,
          autoResume: source === 'voice'
        });
        return { changeDestinationPrompt: true, speechOutcome: outcome };
      }

      // 6b. Starting-location-only statement (e.g. "I am at CT Scan now", "Start from Main Reception")
      const startOnlyFragment = extractStartOnlyFragment(query);
      if (startOnlyFragment) {
        const startRes = resolveLocationFragment(startOnlyFragment);
        if (startRes.status === 'matched' && startRes.dest?.policy !== 'restricted') {
          const seq = ++querySeqRef.current;
          setInterimTranscript('');
          setStartingLocationIdState(startRes.id);
          startIdRef.current = startRes.id;

          const pendingDest = pendingDestinationQueryRef.current;
          pendingDestinationQueryRef.current = null;

          if (pendingDest) {
            return runQuery(pendingDest, source);
          }

          if (
            isSuccessfulNavigationResult(navResultRef.current) &&
            navResultRef.current?.destination?.id &&
            navResultRef.current.destination.policy !== 'restricted'
          ) {
            const updated = getDestinationById(
              navResultRef.current.destination.id,
              activeLang,
              startRes.id
            );
            if (updated) {
              navResultRef.current = updated;
              setNavResult(updated);
              advanceStartingLocationFromResult(updated);
              setStatusNotice(null);
              const spoken = buildSpokenText(updated);
              const speechOutcome = spoken
                ? await speakNotice(spoken, {
                  source,
                  seq,
                  autoResume: source === 'voice'
                })
                : { spoken: false, reason: 'empty-text' };
              return { result: updated, speechOutcome };
            }
          }

          const startLabel =
            startRes.id === 'main-reception'
              ? activeLang === 'te'
                ? 'మెయిన్ రిసెప్షన్'
                : activeLang === 'hi'
                  ? 'मुख्य रिसेप्शन'
                  : 'Main Reception'
              : startRes.dest?.name?.[activeLang] || startRes.dest?.name?.en || startOnlyFragment;

          const updatedMsg =
            activeLang === 'te'
              ? `ప్రారంభ స్థానం ${startLabel} కు మార్చబడింది. ఇప్పుడు మీరు ఎక్కడికి వెళ్లాలనుకుంటున్నారో అడగండి.`
              : activeLang === 'hi'
                ? `प्रारंभिक स्थान ${startLabel} पर सेट किया गया है। अब पूछें कि आप कहाँ जाना चाहते हैं।`
                : `Starting location set to ${startLabel}. Where would you like to go?`;

          setStatusNotice({ type: 'info', message: updatedMsg });
          awaitingVoiceAnswerRef.current = source === 'voice';
          const speechOutcome = await speakNotice(updatedMsg, {
            source,
            seq,
            autoResume: source === 'voice'
          });
          return { startUpdated: startRes.id, speechOutcome };
        }
      }

      // 6c. Unmatched VOICE answer while options are pending: never destroy the options.
      // Only a transcript that clearly names a different destination replaces them.
      if (
        source === 'voice' &&
        currentNav?.status === 'clarification_needed' &&
        Array.isArray(currentNav.options) &&
        currentNav.options.length > 0
      ) {
        const probe = resolveNavigation(query, {
          language: activeLang,
          startingLocationId: startIdRef.current
        });
        const namesNewDestination =
          Boolean(probe?.destination) &&
          ['found', 'emergency', 'restricted', 'staff_assisted'].includes(probe.status);
        if (!namesNewDestination) {
          const seq = ++querySeqRef.current;
          setIsProcessing(false);
          setInterimTranscript('');
          const canReprompt = clarificationRepromptCountRef.current < MAX_CLARIFICATION_REPROMPTS;
          clarificationRepromptCountRef.current += 1;
          const repromptMsg = getClarificationRepromptMessage(activeLang, currentNav.options);
          setStatusNotice({ type: 'info', message: repromptMsg });
          if (!canReprompt) {
            return { clarificationKept: true };
          }
          const outcome = await speakNotice(repromptMsg, { source, seq, autoResume: true });
          return { clarificationKept: true, speechOutcome: outcome };
        }
      }

      // 6c. Multi-stop request ("cardiology then blood test then pharmacy") -> visit plan
      if (navResultRef.current?.status !== 'clarification_needed') {
        const plan = parseVisitPlan(query, {
          language: activeLang,
          startingLocationId: startIdRef.current
        });
        if (plan?.status === 'plan') {
          if (isSpeakingRef.current) stopAudio();
          setRecognizedQuery(query);
          setInterimTranscript('');
          return startVisit(plan.stops, { source });
        }
      }

      // 7. Process ordinary navigation queries (and destination corrections/follow-ups)
      pendingDestinationQueryRef.current = null;
      clarificationRepromptCountRef.current = 0;
      const seq = ++querySeqRef.current;
      const currentStartId = startIdRef.current;
      setRecognizedQuery(query);
      setInterimTranscript('');
      setIsProcessing(true);
      setStatusNotice(null);

      let speechCompleted = false;
      let resultApplied = false;

      try {
        const outcome = await processNavigationQuery({
          query,
          language: activeLang,
          startingLocationId: currentStartId,
          source,
          semanticFallback: resolveSemantic,
          onSpokenText: markSpokenText,
          onSpeechStart: () => {
            isSpeakingRef.current = true;
            setIsSpeaking(true);
            pauseRecognitionForSpeech();
          },
          onSpeechEnd: () => {
            speechCompleted = true;
            activeSpokenTextRef.current = '';
            isSpeakingRef.current = false;
            setIsSpeaking(false);
            if (resultApplied) triggerAutoResumeIfEligible(seq);
          },
          onSpeechError: () => {
            speechCompleted = true;
            activeSpokenTextRef.current = '';
            isSpeakingRef.current = false;
            setIsSpeaking(false);
            if (resultApplied) triggerAutoResumeIfEligible(seq);
          }
        });

        if (seq !== querySeqRef.current) {
          return outcome;
        }

        if (
          outcome.result?.status === 'clarification_needed' &&
          outcome.result?.clarificationTarget === 'start'
        ) {
          const parsed = parseFromToQuery(normalizeText(query));
          if (parsed?.endFragment) {
            pendingDestinationQueryRef.current = parsed.endFragment;
          }
        }

        navResultRef.current = outcome.result;
        setNavResult(outcome.result);
        resultApplied = true;
        activeSpokenTextRef.current =
          outcome.speechOutcome?.spoken && !speechCompleted
            ? normalizeText(outcome.spokenText || '')
            : '';
        advanceStartingLocationFromResult(outcome.result);
        handleSpeechOutcome(outcome.speechOutcome);

        // Pending clarification => stay available; final answer => mic only until TTS ends.
        scheduleAutoResume(source, outcome.speechOutcome, speechCompleted, seq);

        return outcome;
      } finally {
        if (seq === querySeqRef.current) {
          setIsProcessing(false);
        }
      }
    },
    [
      activeVisit,
      advanceStartingLocationFromResult,
      advanceVisit,
      cancelVisit,
      handleSpeechOutcome,
      markArrived,
      markSpokenText,
      replayAudio,
      scheduleAutoResume,
      selectClarification,
      speakNotice,
      speakVisitNotice,
      speechSupported,
      startVisit,
      stopAudio,
      triggerAutoResumeIfEligible
    ]
  );

  const startListening = useCallback(
    ({ preserveAudio = false } = {}) => {
      if (isListeningRef.current) return;

      if (!preserveAudio) {
        stopAudio();
        setStatusNotice(null);
      }
      setInterimTranscript('');

      if (!speechSupported) {
        const err = mapRecognitionError('unsupported', languageRef.current);
        setStatusNotice({ type: 'warning', message: err.message });
        return;
      }

      userSpeechHeardRef.current = false;
      let bargeInHandled = false;
      let resultDelivered = false;
      let recognizer = null;
      // The assistant's speech as heard by this session's microphone (for echo removal).
      let sessionEcho = '';
      const captureEcho = () => {
        if (isSpeakingRef.current && recentSpokenTextRef.current) {
          sessionEcho = recentSpokenTextRef.current;
        }
      };
      // Callbacks from a superseded/aborted recognizer must not touch current state.
      const isCurrent = () => recognizerRef.current === recognizer;
      const startedDuringSpeech = preserveAudio && isSpeakingRef.current;

      recognizer = createSpeechRecognizer({
        language: languageRef.current,
        // The no-speech timer starts with the session; give the assistant time to finish talking.
        ...(startedDuringSpeech ? { noSpeechTimeoutMs: LISTEN_DURING_SPEECH_NO_SPEECH_MS } : {}),
        onStart: () => {
          if (!isCurrent()) return;
          captureEcho();
          isListeningRef.current = true;
          setIsListening(true);
        },
        onInterim: (text) => {
          if (!isCurrent()) return;
          // Anything heard while the assistant is speaking is its own voice, never a user query.
          if (isSpeakingRef.current) return;
          setInterimTranscript(text);
          if (bargeInHandled) {
            return;
          }
          if (!isSpeakingRef.current) {
            if (text.trim()) userSpeechHeardRef.current = true;
            return;
          }
          captureEcho();
          const echoText = sessionEcho || activeSpokenTextRef.current;
          const command = findBargeInCommand(text, echoText);
          if (command) {
            bargeInHandled = true;
            resultDelivered = true;
            isListeningRef.current = false;
            setIsListening(false);
            recognizer?.abort();
            runQuery(command, 'voice');
            return;
          }
          // Non-echo user speech (e.g. a Telugu/Hindi destination correction) during TTS:
          // silence TTS immediately. Fragments made only of words the assistant is saying
          // are treated as probable echo and do not cut the assistant off.
          const userPart = stripEchoPrefix(text, echoText);
          if (
            userPart.trim().length >= 2 &&
            !isEchoOfActiveSpeech(text, activeSpokenTextRef.current) &&
            !allTokensInActive(userPart, echoText)
          ) {
            userSpeechHeardRef.current = true;
            stopAudio();
          }
        },
        onResult: (finalText) => {
          if (!isCurrent()) return;
          isListeningRef.current = false;
          setIsListening(false);
          if (isSpeakingRef.current) {
            // Echo of the assistant's own speech: drop it and re-open after playback if needed.
            if (voiceTaskActiveRef.current && isVoiceAnswerPending()) pendingResumeListeningRef.current = true;
            return;
          }
          if (bargeInHandled || resultDelivered || !finalText || !finalText.trim()) {
            return;
          }
          resultDelivered = true;
          captureEcho();
          const echoText = sessionEcho || activeSpokenTextRef.current;
          if (
            isSpeakingRef.current &&
            isEchoOfActiveSpeech(finalText, activeSpokenTextRef.current)
          ) {
            return;
          }
          // Remove the assistant's echo recorded before the user's own words.
          const command = findBargeInCommand(finalText, echoText);
          // A transcript that is ENTIRELY made of the assistant's words is ignored only while the
          // assistant is still speaking (handled above). Once it has finished, the user may be
          // deliberately repeating a phrase the assistant just listed (e.g. a clarification
          // option name), so keep the legacy behaviour and process it.
          const stripped = stripEchoPrefix(finalText, echoText);
          const query = (command || stripped || finalText || '').trim();
          if (!query) {
            return;
          }
          userSpeechHeardRef.current = false;
          // A mic window opened only to let the user interrupt the final answer must not turn
          // overheard conversation into "unknown location" queries.
          if (
            startedDuringSpeech &&
            !command &&
            !isVoiceAnswerPending() &&
            !isActionableVoiceQuery(query, languageRef.current, startIdRef.current)
          ) {
            finishVoiceTaskIfDone();
            return;
          }
          setRecognizedQuery(query);
          runQuery(query, 'voice');
        },
        onError: (err) => {
          if (!isCurrent()) return;
          isListeningRef.current = false;
          setIsListening(false);
          setInterimTranscript('');
          if (bargeInHandled || err.type === 'aborted') {
            return;
          }
          // If browser blocks/ends simultaneous recognition while TTS is speaking,
          // silently fall back to resuming once TTS completes.
          if (isSpeakingRef.current) {
            pendingResumeListeningRef.current = true;
            return;
          }
          // Task still waiting for a spoken answer (clarification / follow-up question):
          // stay available a bounded number of times instead of leaving the mic off after one silence.
          if (
            (err.type === 'no-speech' || err.type === 'timeout') &&
            speechSupported &&
            voiceTaskActiveRef.current &&
            isVoiceAnswerPending() &&
            clarificationAutoResumeCountRef.current < MAX_CLARIFICATION_LISTEN_ATTEMPTS
          ) {
            clarificationAutoResumeCountRef.current += 1;
            setTimeout(() => {
              if (
                voiceTaskActiveRef.current &&
                !isListeningRef.current &&
                !isSpeakingRef.current &&
                isVoiceAnswerPending()
              ) {
                startListeningRef.current?.();
              }
            }, 300);
            return;
          }
          // Out of attempts, or a real error: report it and turn the microphone OFF.
          setStatusNotice({
            type: err.type === 'no-speech' || err.type === 'timeout' ? 'info' : 'warning',
            message: err.message
          });
          endVoiceTask();
        },
        onEnd: () => {
          if (!isCurrent()) return;
          isListeningRef.current = false;
          setIsListening(false);
          // Session ended without delivering anything (manual stop with no speech, aborted, ...):
          // do not leave the task open with the mic silently re-armable.
          if (
            !resultDelivered &&
            !bargeInHandled &&
            !isSpeakingRef.current &&
            !isVoiceAnswerPending()
          ) {
            voiceTaskActiveRef.current = false;
            userSpeechHeardRef.current = false;
          }
        }
      });

      recognizerRef.current = recognizer;
      recognizer.start();
    },
    [speechSupported, stopAudio, runQuery]
  );

  startListeningRef.current = startListening;

  const toggleListening = useCallback(() => {
    if (isListeningRef.current) {
      stopListening();
    } else {
      // The ONLY place that arms the microphone: an explicit tap by the user.
      voiceTaskActiveRef.current = true;
      awaitingVoiceAnswerRef.current = false;
      clarificationAutoResumeCountRef.current = 0;
      clarificationRepromptCountRef.current = 0;
      startListening();
    }
  }, [startListening, stopListening]);

  const submitTextQuery = useCallback(
    async (overrideQuery) => {
      const queryToRun = typeof overrideQuery === 'string' ? overrideQuery : textInput;
      return runQuery(queryToRun, 'text');
    },
    [runQuery, textInput]
  );

  // "Mic off" button: turn the microphone OFF right now WITHOUT processing what was heard.
  // Any pending clarification options stay on screen for a manual choice.
  const cancelListening = useCallback(() => {
    endVoiceTask();
  }, [endVoiceTask]);

  // "Stop Voice" button: silence the assistant; close the mic unless an answer is still expected.
  const stopAudioAndFinish = useCallback(() => {
    stopAudio();
    if (voiceTaskActiveRef.current && isVoiceAnswerPending()) {
      if (!isListeningRef.current) {
        startListeningRef.current?.();
      }
    } else {
      endVoiceTask();
    }
  }, [stopAudio, endVoiceTask]);

  const setStartingLocationId = useCallback(
    (nextStartId) => {
      pendingDestinationQueryRef.current = null;
      pendingResumeListeningRef.current = false;
      clarificationAutoResumeCountRef.current = 0;
      querySeqRef.current += 1;
      setIsProcessing(false);
      endVoiceTask();
      setStartingLocationIdState(nextStartId);
      startIdRef.current = nextStartId;

      if (navResult?.destination?.id) {
        const updated = getDestinationById(
          navResult.destination.id,
          languageRef.current,
          nextStartId
        );
        if (updated) {
          navResultRef.current = updated;
          setNavResult(updated);
        }
      }
    },
    [navResult, endVoiceTask]
  );

  const setLanguage = useCallback(
    (nextLanguage) => {
      if (nextLanguage === languageRef.current) return;

      pendingDestinationQueryRef.current = null;
      pendingResumeListeningRef.current = false;
      clarificationAutoResumeCountRef.current = 0;
      querySeqRef.current += 1;
      setIsProcessing(false);
      endVoiceTask();
      stopAudio();
      setStatusNotice(null);
      setLanguageState(nextLanguage);
      languageRef.current = nextLanguage;

      if (navResult?.destination?.id && navResult.status !== 'emergency') {
        const updated = getDestinationById(
          navResult.destination.id,
          nextLanguage,
          startIdRef.current
        );
        if (updated) {
          navResultRef.current = updated;
          setNavResult(updated);
          setRecognizedQuery(updated.destination?.name || recognizedQuery);
        }
      } else if (recognizedQuery.trim()) {
        const updated = resolveNavigation(recognizedQuery, {
          language: nextLanguage,
          startingLocationId: startIdRef.current
        });
        navResultRef.current = updated;
        setNavResult(updated);
      }
    },
    [navResult, recognizedQuery, stopAudio, endVoiceTask]
  );

  return {
    visitSession,
    lastDestination,
    arrivedId,
    markArrived,
    advanceVisit,
    cancelVisit,
    addVisitStop,
    goToStop,
    language,
    setLanguage,
    startingLocationId,
    setStartingLocationId,
    startingLocations,
    isListening,
    isProcessing,
    isSpeaking,
    interimTranscript,
    recognizedQuery,
    textInput,
    setTextInput,
    navResult,
    statusNotice,
    speechSupported,
    ttsSupported,
    voiceDiagnostics,
    toggleListening,
    stopListening,
    cancelListening,
    submitTextQuery,
    selectClarification,
    replayAudio,
    stopAudio: stopAudioAndFinish
  };
}
