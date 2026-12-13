import { beforeEach, describe, expect, it, vi } from 'vitest';

const hookState = {
  slots: [],
  cursor: 0
};

function resetHookState() {
  hookState.slots = [];
  hookState.cursor = 0;
}

vi.mock('react', () => ({
  useState: (initial) => {
    const idx = hookState.cursor++;
    if (!(idx in hookState.slots)) {
      hookState.slots[idx] = typeof initial === 'function' ? initial() : initial;
    }
    const setState = (val) => {
      hookState.slots[idx] = typeof val === 'function' ? val(hookState.slots[idx]) : val;
    };
    return [hookState.slots[idx], setState];
  },
  useRef: (initial) => {
    const idx = hookState.cursor++;
    if (!(idx in hookState.slots)) {
      hookState.slots[idx] = { current: initial };
    }
    return hookState.slots[idx];
  },
  useCallback: (fn) => fn,
  useMemo: (fn) => fn(),
  useEffect: () => {}
}));

const speakResponseMock = vi.fn(async ({ text, language, onStart, onEnd }) => {
  onStart?.();
  onEnd?.();
  return { spoken: true, text, bcp47: `${language}-IN` };
});

const stopSpeakingMock = vi.fn();

vi.mock('../../services/speechSynthesis.js', () => ({
  getVoiceDiagnostics: vi.fn(async () => ({ en: true, te: true, hi: true })),
  isSpeechSynthesisSupported: vi.fn(() => true),
  speakResponse: speakResponseMock,
  stopSpeaking: stopSpeakingMock
}));

let latestRecognizerCallbacks = null;
vi.mock('../../services/speechRecognition.js', () => ({
  isSpeechRecognitionSupported: vi.fn(() => true),
  mapRecognitionError: vi.fn((type) => ({ type, message: type })),
  createSpeechRecognizer: vi.fn((callbacks) => {
    latestRecognizerCallbacks = callbacks;
    return {
      supported: true,
      start: vi.fn(() => callbacks.onStart?.()),
      stop: vi.fn(() => callbacks.onEnd?.()),
      abort: vi.fn()
    };
  })
}));

const {
  extractStartOnlyFragment,
  findBargeInCommand,
  isBareChangeDestinationCommand,
  isCancelCommand,
  isEchoOfActiveSpeech,
  isHelpCommand,
  isRepeatCommand,
  isStopSpeakingCommand,
  matchClarificationOption,
  useVoiceAssistant
} = await import('../useVoiceAssistant.js');
const { resolveNavigation } = await import('../../services/navigationEngine.js');
const { buildSpokenText } = await import('../../services/assistantCoordinator.js');
const { getVoiceActivityState } = await import('../../App.jsx');
const { default: uiStrings } = await import('../../data/uiStrings.json', { with: { type: 'json' } });

const flushAsync = () => new Promise((resolve) => setTimeout(resolve, 0));

function renderHook(initialLanguage = 'en') {
  resetHookState();
  const getLatest = () => {
    hookState.cursor = 0;
    return useVoiceAssistant(initialLanguage);
  };
  return { getLatest };
}

describe('Conversational Voice Helper Functions', () => {
  it('detects repeat commands strictly in English, Telugu, and Hindi without false positives', () => {
    expect(isRepeatCommand('repeat')).toBe(true);
    expect(isRepeatCommand('Say that again please?')).toBe(false);
    expect(isRepeatCommand('say that again')).toBe(true);
    expect(isRepeatCommand('మళ్లీ చెప్పండి')).toBe(true);
    expect(isRepeatCommand('दोहराएं')).toBe(true);
    expect(isRepeatCommand('फिर से बताएं')).toBe(true);

    expect(isRepeatCommand('Where is Pharmacy?')).toBe(false);
    expect(isRepeatCommand('Blood Lab to Pharmacy')).toBe(false);
  });

  it('matches clarification options by name, ID, and ordinals in EN/TE/HI', () => {
    const options = [
      { id: 'ct-scan', name: 'CT Scan — Room 107', nameEn: 'CT Scan — Room 107' },
      { id: 'mri-scan', name: 'MRI Scan — Room 108', nameEn: 'MRI Scan — Room 108' },
      { id: 'ultrasound', name: 'Ultrasound — Room 109', nameEn: 'Ultrasound — Room 109' },
      { id: 'x-ray', name: 'X-ray — Room 106', nameEn: 'X-ray — Room 106' }
    ];

    expect(matchClarificationOption('CT Scan', options)?.id).toBe('ct-scan');
    expect(matchClarificationOption('first', options)?.id).toBe('ct-scan');
    expect(matchClarificationOption('2', options)?.id).toBe('mri-scan');
    expect(matchClarificationOption('రెండవది', options)?.id).toBe('mri-scan');
    expect(matchClarificationOption('तीसरा', options)?.id).toBe('ultrasound');

    // Ambiguous or unrelated queries must not match an option
    expect(matchClarificationOption('scan', options)).toBeNull();
    expect(matchClarificationOption('Where is Pharmacy?', options)).toBeNull();
  });
});

describe('useVoiceAssistant Conversational Flows', () => {
  beforeEach(() => {
    speakResponseMock.mockClear();
    stopSpeakingMock.mockClear();
    latestRecognizerCallbacks = null;
  });

  it('resolves spoken clarification for an ambiguous destination without starting a fresh query', async () => {
    const { getLatest } = renderHook('en');
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('scan centre');
    await flushAsync();

    let state = getLatest();
    expect(state.navResult?.status).toBe('clarification_needed');
    expect(state.navResult?.clarificationTarget).toBe('destination');

    speakResponseMock.mockClear();
    latestRecognizerCallbacks.onResult('second');
    await flushAsync();

    state = getLatest();
    expect(state.navResult?.status).toBe('found');
    expect(state.navResult?.destination?.id).toBe('mri-scan');
    expect(speakResponseMock).toHaveBeenCalledTimes(1);
    expect(speakResponseMock.mock.calls[0][0].text).toMatch(/Room 108/i);
  });

  it('preserves pending destination when clarifying an ambiguous starting location via voice', async () => {
    const { getLatest } = renderHook('en');
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('from scan centre to Pharmacy');
    await flushAsync();

    let state = getLatest();
    expect(state.navResult?.status).toBe('clarification_needed');
    expect(state.navResult?.clarificationTarget).toBe('start');

    speakResponseMock.mockClear();
    latestRecognizerCallbacks.onResult('CT Scan');
    await flushAsync();

    state = getLatest();
    expect(state.navResult?.status).toBe('found');
    expect(state.navResult?.startingLocation?.id).toBe('ct-scan');
    expect(state.navResult?.destination?.id).toBe('pharmacy');
    expect(speakResponseMock).toHaveBeenCalledTimes(1);
    expect(speakResponseMock.mock.calls[0][0].text).toMatch(/Pharmacy/i);
    expect(speakResponseMock.mock.calls[0][0].text).toMatch(/CT Scan/i);
  });

  it('repeats previous directions in English, Telugu, and Hindi without overwriting navResult', async () => {
    for (const [lang, query, repeatCmd] of [
      ['en', 'Where is Pharmacy?', 'repeat'],
      ['te', 'ఫార్మసీ ఎక్కడ ఉంది?', 'మళ్లీ చెప్పండి'],
      ['hi', 'फार्मेसी कहाँ है?', 'दोहराएं']
    ]) {
      speakResponseMock.mockClear();
      const { getLatest } = renderHook(lang);

      await getLatest().submitTextQuery(query);
      const firstResult = getLatest().navResult;
      const firstSpokenText = speakResponseMock.mock.calls[0][0].text;

      speakResponseMock.mockClear();
      getLatest().toggleListening();
      await latestRecognizerCallbacks.onResult(repeatCmd);

      const afterRepeat = getLatest();
      expect(afterRepeat.navResult).toEqual(firstResult);
      expect(speakResponseMock).toHaveBeenCalledTimes(1);
      expect(speakResponseMock.mock.calls[0][0].text).toBe(firstSpokenText);
    }
  });

  it('runs complete voice flow: Scan centre in Pharmacy -> async TTS prompt -> auto-resume mic -> spoken CT Scan -> Pharmacy route -> Repeat that', async () => {
    // Simulate real browser SpeechSynthesis where onStart and onEnd fire asynchronously AFTER speakResponse returns
    let pendingOnStart = null;
    let pendingOnEnd = null;
    speakResponseMock.mockImplementationOnce(async ({ text, language, onStart, onEnd }) => {
      pendingOnStart = onStart;
      pendingOnEnd = onEnd;
      return { spoken: true, text, bcp47: `${language}-IN` };
    });

    const { getLatest } = renderHook('en');

    // 1. User taps mic and says "Scan centre in Pharmacy"
    getLatest().toggleListening();
    expect(getLatest().isListening).toBe(true);
    stopSpeakingMock.mockClear();

    latestRecognizerCallbacks.onResult('Scan centre in Pharmacy');
    await flushAsync();

    // Clarification is displayed and spoken prompt is queued; barge-in listening is active during TTS
    let state = getLatest();
    expect(state.navResult?.status).toBe('clarification_needed');
    expect(state.navResult?.clarificationTarget).toBe('start');
    expect(speakResponseMock).toHaveBeenCalledTimes(1);
    expect(speakResponseMock.mock.calls[0][0].text).toMatch(
      /multiple scan locations.*currently at.*CT Scan.*MRI Scan.*Ultrasound.*X-ray/i
    );

    // Browser starts speaking -> mic stays active for barge-in without cancelling TTS
    pendingOnStart?.();
    expect(getLatest().isSpeaking).toBe(true);
    expect(getLatest().isListening).toBe(true);
    expect(stopSpeakingMock).not.toHaveBeenCalled();

    // 2. Clarification TTS prompt finishes -> mic remains ready to listen
    pendingOnEnd?.();
    state = getLatest();
    expect(state.isSpeaking).toBe(false);
    expect(state.isListening).toBe(true);

    // 3. Empty recognition restart / noise must not clear clarification state
    latestRecognizerCallbacks.onResult('   ');
    await flushAsync();
    expect(getLatest().navResult?.status).toBe('clarification_needed');

    // 4. User speaks "CT Scan" -> resolves origin AND continues directly to Pharmacy
    speakResponseMock.mockClear();
    latestRecognizerCallbacks.onResult('CT Scan');
    await flushAsync();

    state = getLatest();
    expect(state.navResult?.status).toBe('found');
    expect(state.navResult?.startingLocation?.id).toBe('ct-scan');
    expect(state.navResult?.destination?.id).toBe('pharmacy');
    expect(state.statusNotice).toBeNull();
    expect(speakResponseMock).toHaveBeenCalledTimes(1);
    const routeSpokenText = speakResponseMock.mock.calls[0][0].text;
    expect(routeSpokenText).toMatch(/Pharmacy/i);
    expect(routeSpokenText).toMatch(/CT Scan/i);

    // 5. User says "Repeat that" -> replays the CT Scan -> Pharmacy route without new lookup
    const savedResult = state.navResult;
    speakResponseMock.mockClear();
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('Repeat that');
    await flushAsync();

    state = getLatest();
    expect(state.navResult).toEqual(savedResult);
    expect(speakResponseMock).toHaveBeenCalledTimes(1);
    expect(speakResponseMock.mock.calls[0][0].text).toBe(routeSpokenText);
  });

  it('does not treat repeat command as unknown destination when no previous successful route exists', async () => {
    const { getLatest } = renderHook('en');
    await getLatest().submitTextQuery('repeat that');

    const state = getLatest();
    expect(state.navResult).toBeNull();
    expect(state.statusNotice?.type).toBe('info');
    expect(state.statusNotice?.message).toMatch(/no previous directions/i);
    expect(speakResponseMock).toHaveBeenCalledTimes(1);
    expect(speakResponseMock.mock.calls[0][0].text).toMatch(/no previous directions/i);
  });

  it('keeps normal destination queries and clarification button clicks working', async () => {
    const { getLatest } = renderHook('en');

    await getLatest().submitTextQuery('Where is Pharmacy?');
    expect(getLatest().navResult?.status).toBe('found');
    expect(getLatest().navResult?.destination?.id).toBe('pharmacy');

    await getLatest().submitTextQuery('scan centre');
    const ambig = getLatest().navResult;
    expect(ambig?.status).toBe('clarification_needed');

    await getLatest().selectClarification(ambig.options[0]);
    expect(getLatest().navResult?.status).toBe('found');
    expect(getLatest().navResult?.destination?.id).toBe(ambig.options[0].id);
  });

  it('asks for origin clarification on "Scan centre in Pharmacy" from Main Reception and from persisted CT Scan, then routes on spoken "CT Scan"', async () => {
    // 1. Engine-level: Main Reception as current start
    const fromReception = resolveNavigation('Scan centre in Pharmacy', {
      language: 'en',
      startingLocationId: 'main-reception'
    });
    expect(fromReception.status).toBe('clarification_needed');
    expect(fromReception.clarificationTarget).toBe('start');

    // 2. Engine-level: CT Scan as previously persisted start
    const fromPersistedCt = resolveNavigation('Scan centre in Pharmacy', {
      language: 'en',
      startingLocationId: 'ct-scan'
    });
    expect(fromPersistedCt.status).toBe('clarification_needed');
    expect(fromPersistedCt.clarificationTarget).toBe('start');

    // 3. Hook-level: persisted CT Scan start -> "Scan centre in Pharmacy" -> spoken "CT Scan"
    const { getLatest } = renderHook('en');
    getLatest().setStartingLocationId('ct-scan');
    expect(getLatest().startingLocationId).toBe('ct-scan');

    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('Scan centre in Pharmacy');
    await flushAsync();

    let state = getLatest();
    expect(state.navResult?.status).toBe('clarification_needed');
    expect(state.navResult?.clarificationTarget).toBe('start');

    speakResponseMock.mockClear();
    latestRecognizerCallbacks.onResult('CT Scan');
    await flushAsync();

    state = getLatest();
    expect(state.navResult?.status).toBe('found');
    expect(state.navResult?.startingLocation?.id).toBe('ct-scan');
    expect(state.navResult?.destination?.id).toBe('pharmacy');
    expect(speakResponseMock).toHaveBeenCalledTimes(1);
    expect(speakResponseMock.mock.calls[0][0].text).toMatch(/Pharmacy/i);
    expect(speakResponseMock.mock.calls[0][0].text).toMatch(/CT Scan/i);
  });

  it('preserves normal "Where is Pharmacy?", explicit "From CT Scan to Pharmacy", and same-location qualifiers', () => {
    const normal = resolveNavigation('Where is Pharmacy?', { language: 'en' });
    expect(normal.status).toBe('found');
    expect(normal.startingLocation.id).toBe('main-reception');
    expect(normal.destination.id).toBe('pharmacy');

    const explicit = resolveNavigation('From CT Scan to Pharmacy', { language: 'en' });
    expect(explicit.status).toBe('found');
    expect(explicit.startingLocation.id).toBe('ct-scan');
    expect(explicit.destination.id).toBe('pharmacy');

    const sameQualifier = resolveNavigation('CT Scan in Room 107', { language: 'en' });
    expect(sameQualifier.status).toBe('found');
    expect(sameQualifier.startingLocation.id).toBe('main-reception');
    expect(sameQualifier.destination.id).toBe('ct-scan');
  });

  it('builds localized spoken start-clarification prompts listing all options in English, Telugu, and Hindi', () => {
    const enRes = resolveNavigation('Scan centre to Pharmacy', { language: 'en' });
    const enSpoken = buildSpokenText(enRes);
    expect(enSpoken).toBe(
      'I found multiple scan locations. Which one are you currently at: CT Scan, MRI Scan, Ultrasound, or X-ray?'
    );

    const teRes = resolveNavigation('స్కాన్ సెంటర్ నుంచి ఫార్మసీకి ఎలా వెళ్లాలి', { language: 'te' });
    const teSpoken = buildSpokenText(teRes);
    expect(teSpoken).toMatch(/బహుళ స్కాన్ విభాగాలు ఉన్నాయి/);
    expect(teSpoken).toMatch(/మీరు ప్రస్తుతం ఎక్కడ ఉన్నారు/);
    expect(teSpoken).toMatch(/సిటి స్కాన్.*ఎంఆర్ఐ స్కాన్.*అల్ట్రాసౌండ్.*ఎక్స్-రే/);

    const hiRes = resolveNavigation('स्कैन सेंटर से फार्मेसी कैसे जाएं', { language: 'hi' });
    const hiSpoken = buildSpokenText(hiRes);
    expect(hiSpoken).toMatch(/एक से अधिक स्कैन स्थान उपलब्ध हैं/);
    expect(hiSpoken).toMatch(/आप अभी कहाँ हैं/);
    expect(hiSpoken).toMatch(/सीटी स्कैन.*एमआरआई स्कैन.*अल्ट्रासाउंड.*एक्स-रे/);
  });

  it('handles stop speaking without overwriting route, triggering navigation, or auto-resuming mic', async () => {
    const { getLatest } = renderHook('en');
    await getLatest().submitTextQuery('Where is Pharmacy?');
    const savedRoute = getLatest().navResult;

    speakResponseMock.mockClear();
    stopSpeakingMock.mockClear();
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('Stop speaking');
    await flushAsync();

    const state = getLatest();
    expect(isStopSpeakingCommand('Stop speaking')).toBe(true);
    expect(isStopSpeakingCommand('ఆపండి')).toBe(true);
    expect(isStopSpeakingCommand('बोलना बंद करो')).toBe(true);
    expect(stopSpeakingMock).toHaveBeenCalled();
    expect(state.navResult).toEqual(savedRoute);
    expect(state.isListening).toBe(false);
    expect(speakResponseMock).not.toHaveBeenCalled();
  });

  it('cancels pending clarification and clears pending destination context in EN, TE, and HI', async () => {
    for (const [lang, cancelPhrase] of [
      ['en', 'Cancel'],
      ['te', 'రద్దు చేయి'],
      ['hi', 'छोड़ दो']
    ]) {
      expect(isCancelCommand(cancelPhrase)).toBe(true);
      const { getLatest } = renderHook(lang);
      await getLatest().submitTextQuery('from scan centre to Pharmacy');
      expect(getLatest().navResult?.status).toBe('clarification_needed');

      speakResponseMock.mockClear();
      stopSpeakingMock.mockClear();
      await getLatest().submitTextQuery(cancelPhrase);

      const state = getLatest();
      expect(state.navResult).toBeNull();
      expect(state.statusNotice?.type).toBe('info');
      expect(stopSpeakingMock).toHaveBeenCalled();
      expect(speakResponseMock).toHaveBeenCalledTimes(1);
    }
  });

  it('handles help commands in EN, TE, and HI with dedicated help result and without modifying location', async () => {
    expect(isHelpCommand('Help')).toBe(true);
    expect(isHelpCommand('What can I ask?')).toBe(true);
    expect(isHelpCommand('What can I ask you?')).toBe(true);
    expect(isHelpCommand('నేను ఏమి అడగవచ్చు?')).toBe(true);
    expect(isHelpCommand('నేను ఏమీ అడగవచ్చు?')).toBe(true);
    expect(isHelpCommand('मैं क्या पूछ सकता हूँ?')).toBe(true);
    expect(isHelpCommand('chest pain urgent help')).toBe(false);

    for (const [lang, helpPhrase] of [
      ['en', 'What can I ask?'],
      ['en', 'What can I ask you?'],
      ['en', 'Help'],
      ['te', 'నేను ఏమీ అడగవచ్చు?'],
      ['hi', 'मैं क्या पूछ सकता हूँ?']
    ]) {
      speakResponseMock.mockClear();
      const { getLatest } = renderHook(lang);
      getLatest().setStartingLocationId('blood-lab');
      await getLatest().submitTextQuery(helpPhrase);

      const state = getLatest();
      expect(state.navResult?.status).toBe('help');
      expect(state.navResult?.destination).toBeNull();
      expect(state.navResult?.steps).toEqual([]);
      expect(state.navResult?.fallbackDestination).toBeUndefined();
      expect(state.startingLocationId).toBe('blood-lab');
      expect(state.navResult?.message).toBeTruthy();
      expect(speakResponseMock).toHaveBeenCalledTimes(1);
    }

    const { getLatest } = renderHook('en');
    await getLatest().submitTextQuery('chest pain urgent help');
    expect(getLatest().navResult?.status).toBe('emergency');
    expect(getLatest().navResult?.isUrgentEmergency).toBe(true);
  });

  it('supports automatic current location across follow-ups, destination corrections, and bare change destination', async () => {
    const { getLatest } = renderHook('en');
    await getLatest().submitTextQuery('from Blood Lab to Pharmacy');
    // Successful navigation advances logical current location to destination (pharmacy)
    expect(getLatest().startingLocationId).toBe('pharmacy');
    expect(getLatest().navResult?.startingLocation?.id).toBe('blood-lab');
    expect(getLatest().navResult?.destination?.id).toBe('pharmacy');

    // Destination correction uses current logical location (pharmacy) -> mri-scan
    await getLatest().submitTextQuery('No, take me to MRI instead');
    expect(getLatest().navResult?.startingLocation?.id).toBe('pharmacy');
    expect(getLatest().navResult?.destination?.id).toBe('mri-scan');
    expect(getLatest().startingLocationId).toBe('mri-scan');

    // Follow-up destination including "What about the laboratory?" uses mri-scan -> blood-lab
    await getLatest().submitTextQuery('What about the laboratory?');
    expect(getLatest().navResult?.startingLocation?.id).toBe('mri-scan');
    expect(getLatest().navResult?.destination?.id).toBe('blood-lab');
    expect(getLatest().startingLocationId).toBe('blood-lab');

    // Bare change destination prompts without losing current location (blood-lab)
    expect(isBareChangeDestinationCommand('Change destination')).toBe(true);
    expect(isBareChangeDestinationCommand('డెస్టినేషన్ మార్చు')).toBe(true);
    expect(isBareChangeDestinationCommand('मंज़िल बदलो')).toBe(true);
    await getLatest().submitTextQuery('Change destination');
    expect(getLatest().startingLocationId).toBe('blood-lab');
    expect(getLatest().statusNotice?.type).toBe('info');
  });

  it('advances automatic current location Main Reception -> Pharmacy -> Cardiology -> MRI and respects manual override', async () => {
    const { getLatest } = renderHook('en');
    expect(getLatest().startingLocationId).toBe('main-reception');

    await getLatest().submitTextQuery('Where is Pharmacy?');
    expect(getLatest().navResult?.startingLocation?.id).toBe('main-reception');
    expect(getLatest().navResult?.destination?.id).toBe('pharmacy');
    expect(getLatest().startingLocationId).toBe('pharmacy');

    await getLatest().submitTextQuery('Where is Cardiology?');
    expect(getLatest().navResult?.startingLocation?.id).toBe('pharmacy');
    expect(getLatest().navResult?.destination?.id).toBe('cardiology');
    expect(getLatest().startingLocationId).toBe('cardiology');

    await getLatest().submitTextQuery('Take me to MRI');
    expect(getLatest().navResult?.startingLocation?.id).toBe('cardiology');
    expect(getLatest().navResult?.destination?.id).toBe('mri-scan');
    expect(getLatest().startingLocationId).toBe('mri-scan');

    // Help, Repeat, Stop, Cancel, unknown, and clarification must NOT modify startingLocationId
    await getLatest().submitTextQuery('Help');
    expect(getLatest().startingLocationId).toBe('mri-scan');
    await getLatest().submitTextQuery('Where is FooBarRoom?');
    expect(getLatest().startingLocationId).toBe('mri-scan');
    await getLatest().submitTextQuery('scan centre');
    expect(getLatest().startingLocationId).toBe('mri-scan');

    // Manual override updates startingLocationId
    getLatest().setStartingLocationId('main-reception');
    expect(getLatest().startingLocationId).toBe('main-reception');
  });

  it('updates starting location from start-only statements in EN, TE, and HI and recalculates when destination is known', async () => {
    expect(extractStartOnlyFragment('I am at CT Scan now.')).toBe('ct scan');
    expect(extractStartOnlyFragment('Start from Main Reception.')).toBe('main reception');
    expect(extractStartOnlyFragment('నేను ఇప్పుడు CT Scan దగ్గర ఉన్నాను.')).toBe('ct scan');
    expect(extractStartOnlyFragment('मैं अभी CT Scan के पास हूँ।')).toBe('ct scan');

    const { getLatest } = renderHook('en');
    await getLatest().submitTextQuery('Where is Pharmacy?');
    expect(getLatest().navResult?.startingLocation?.id).toBe('main-reception');
    expect(getLatest().navResult?.destination?.id).toBe('pharmacy');

    // User moves to CT Scan -> recalculates route from CT Scan to Pharmacy
    await getLatest().submitTextQuery('I am at CT Scan now.');
    expect(getLatest().navResult?.startingLocation?.id).toBe('ct-scan');
    expect(getLatest().navResult?.destination?.id).toBe('pharmacy');

    // Start from Main Reception -> resets start back to main-reception and recalculates
    await getLatest().submitTextQuery('Start from Main Reception.');
    expect(getLatest().navResult?.startingLocation?.id).toBe('main-reception');
  });

  it('prevents infinite clarification auto-resume loops and preserves restricted OT policy', async () => {
    const { getLatest } = renderHook('en');

    // 1st ambiguous voice query auto-resumes mic once
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('scan centre');
    await flushAsync();
    expect(getLatest().navResult?.status).toBe('clarification_needed');
    expect(getLatest().isListening).toBe(true);

    // Unmatched / still-ambiguous voice answers keep the options and re-listen only a bounded
    // number of times (prevents infinite loops).
    for (let i = 0; i < 6; i += 1) {
      latestRecognizerCallbacks.onResult('scan');
      await flushAsync();
      expect(getLatest().navResult?.status).toBe('clarification_needed');
    }
    expect(getLatest().isListening).toBe(false);

    // Restricted Operation Theatre remains protected
    await getLatest().submitTextQuery('Take me to Operation Theatre');
    expect(getLatest().navResult?.status).toBe('restricted');
    expect(getLatest().navResult?.steps).toEqual([]);
  });

  it('supports barge-in stop speaking and destination correction during active playback without duplicate handling', async () => {
    let pendingOnEnd = null;
    speakResponseMock.mockImplementationOnce(async ({ text, language, onStart, onEnd }) => {
      onStart?.();
      pendingOnEnd = onEnd;
      return { spoken: true, text, bcp47: `${language}-IN` };
    });

    const { getLatest } = renderHook('en');
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('from Blood Lab to Pharmacy');
    await flushAsync();

    expect(getLatest().isSpeaking).toBe(true);
    expect(getLatest().isListening).toBe(true);
    const savedPharmacyResult = getLatest().navResult;

    // 1. Interim "Stop speaking" barges in immediately, cancels TTS once, and preserves route
    stopSpeakingMock.mockClear();
    const callbacksDuringBargeIn = latestRecognizerCallbacks;
    callbacksDuringBargeIn.onInterim('Stop speaking');
    // Duplicate onResult for the same utterance must be ignored
    callbacksDuringBargeIn.onResult('Stop speaking');
    await flushAsync();

    expect(stopSpeakingMock).toHaveBeenCalledTimes(1);
    expect(getLatest().isSpeaking).toBe(false);
    expect(getLatest().navResult).toEqual(savedPharmacyResult);

    // 2. Destination correction during active playback cancels TTS and calculates new route
    speakResponseMock.mockImplementationOnce(async ({ text, language, onStart, onEnd }) => {
      onStart?.();
      pendingOnEnd = onEnd;
      return { spoken: true, text, bcp47: `${language}-IN` };
    });
    stopSpeakingMock.mockClear();
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('Where is Cardiology?');
    await flushAsync();
    expect(getLatest().isSpeaking).toBe(true);

    latestRecognizerCallbacks.onResult('No, take me to MRI instead');
    await flushAsync();
    expect(stopSpeakingMock).toHaveBeenCalled();
    expect(getLatest().navResult?.startingLocation?.id).toBe('cardiology');
    expect(getLatest().navResult?.destination?.id).toBe('mri-scan');
    pendingOnEnd?.();
  });

  it('does not reopen the mic after a final answer when the browser blocked recognition during TTS, and filters TTS echo', async () => {
    let pendingOnEnd = null;
    speakResponseMock.mockImplementationOnce(async ({ text, language, onStart, onEnd }) => {
      onStart?.();
      pendingOnEnd = onEnd;
      return { spoken: true, text, bcp47: `${language}-IN` };
    });

    const { getLatest } = renderHook('en');
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('Where is Pharmacy?');
    await flushAsync();

    // Browser rejects simultaneous recognition during TTS -> UI must NOT stay stuck in "Listening"
    latestRecognizerCallbacks.onError({ type: 'no-microphone', message: 'busy' });
    expect(getLatest().isListening).toBe(false);
    expect(getLatest().isSpeaking).toBe(true);

    // The answer was final: once TTS finishes the task is complete and the mic stays OFF
    pendingOnEnd?.();
    expect(getLatest().isSpeaking).toBe(false);
    expect(getLatest().isListening).toBe(false);

    // Echo guard ignores TTS phrases while allowing control commands
    expect(
      isEchoOfActiveSpeech(
        'turn right from main reception',
        'For Pharmacy, turn right from Main Reception past the seating area to find Counter 2.'
      )
    ).toBe(true);
    expect(
      isEchoOfActiveSpeech(
        'Stop speaking',
        'For Pharmacy, turn right from Main Reception.'
      )
    ).toBe(false);
  });

  it('distinguishes listening, speaking, processing, and idle voice activity states', () => {
    expect(getVoiceActivityState({ isListening: false, isProcessing: false, isSpeaking: false })).toBe('idle');
    expect(getVoiceActivityState({ isListening: true, isProcessing: false, isSpeaking: false })).toBe('listening');
    expect(getVoiceActivityState({ isListening: true, isProcessing: false, isSpeaking: true })).toBe('speaking');
    expect(getVoiceActivityState({ isListening: false, isProcessing: true, isSpeaking: false })).toBe('processing');
  });

  it('handles Telugu interruption commands (Stop, Cancel, Repeat, and destination correction) during active Piper TTS playback', async () => {
    let pendingOnEnd = null;
    speakResponseMock.mockImplementationOnce(async ({ text, language, onStart, onEnd }) => {
      // Simulate async Piper fetch + audio.play() starting playback
      await Promise.resolve();
      onStart?.();
      pendingOnEnd = onEnd;
      return { spoken: true, provider: 'piper-maya', text, bcp47: `${language}-IN` };
    });

    const { getLatest } = renderHook('te');
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('ఫార్మసీ ఎక్కడ ఉంది?');
    await flushAsync();

    // During active Piper Telugu playback, barge-in recognition must be active with language 'te'
    expect(getLatest().isSpeaking).toBe(true);
    expect(getLatest().isListening).toBe(true);
    const savedPharmacy = getLatest().navResult;

    // 1. Telugu Stop ("మాట్లాడటం ఆపు") interrupts Piper audio once and preserves route
    stopSpeakingMock.mockClear();
    const teCallbacks = latestRecognizerCallbacks;
    teCallbacks.onInterim('మాట్లాడటం ఆపు');
    teCallbacks.onResult('మాట్లాడటం ఆపు');
    await flushAsync();
    expect(stopSpeakingMock).toHaveBeenCalledTimes(1);
    expect(getLatest().isSpeaking).toBe(false);
    expect(getLatest().navResult).toEqual(savedPharmacy);

    // 2. Telugu Repeat ("మళ్ళీ చెప్పు") during active Piper playback replays previous directions
    speakResponseMock.mockImplementationOnce(async ({ text, language, onStart, onEnd }) => {
      await Promise.resolve();
      onStart?.();
      pendingOnEnd = onEnd;
      return { spoken: true, provider: 'piper-maya', text, bcp47: `${language}-IN` };
    });
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('ఫార్మసీ ఎక్కడ ఉంది?');
    await flushAsync();
    expect(getLatest().isSpeaking).toBe(true);

    speakResponseMock.mockImplementationOnce(async ({ text, language, onStart, onEnd }) => {
      await Promise.resolve();
      onStart?.();
      pendingOnEnd = onEnd;
      return { spoken: true, provider: 'piper-maya', text, bcp47: `${language}-IN` };
    });
    latestRecognizerCallbacks.onInterim('మళ్ళీ చెప్పు');
    await flushAsync();
    expect(speakResponseMock).toHaveBeenCalledTimes(3);
    expect(speakResponseMock.mock.calls[2][0].language).toBe('te');
    expect(getLatest().isSpeaking).toBe(true);
    expect(getLatest().isListening).toBe(true);

    // 3. Telugu destination correction ("ఇప్పుడు MRI కి తీసుకెళ్ళు") silences Piper TTS on interim and routes Pharmacy -> MRI
    stopSpeakingMock.mockClear();
    latestRecognizerCallbacks.onInterim('ఇప్పుడు MRI కి తీసుకెళ్ళు');
    expect(stopSpeakingMock).toHaveBeenCalledTimes(1);
    latestRecognizerCallbacks.onResult('ఇప్పుడు MRI కి తీసుకెళ్ళు');
    await flushAsync();
    expect(getLatest().navResult?.startingLocation?.id).toBe('pharmacy');
    expect(getLatest().navResult?.destination?.id).toBe('mri-scan');

    // 4. Telugu Cancel ("రద్దు చేయి") clears pending clarification safely
    await getLatest().submitTextQuery('స్కాన్ సెంటర్');
    expect(getLatest().navResult?.status).toBe('clarification_needed');
    await getLatest().submitTextQuery('రద్దు చేయి');
    expect(getLatest().navResult).toBeNull();
    pendingOnEnd?.();
  });

  it('handles Hindi interruption commands (Stop, Cancel, Repeat, and destination correction) during active Hindi TTS', async () => {
    let pendingOnEnd = null;
    speakResponseMock.mockImplementationOnce(async ({ text, language, onStart, onEnd }) => {
      onStart?.();
      pendingOnEnd = onEnd;
      return { spoken: true, provider: 'browser', text, bcp47: `${language}-IN` };
    });

    const { getLatest } = renderHook('hi');
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('फार्मेसी कहाँ है?');
    await flushAsync();

    expect(getLatest().isSpeaking).toBe(true);
    expect(getLatest().isListening).toBe(true);
    const savedPharmacy = getLatest().navResult;

    // 1. Hindi Stop ("बोलना बंद करो")
    stopSpeakingMock.mockClear();
    latestRecognizerCallbacks.onInterim('बोलना बंद करो');
    latestRecognizerCallbacks.onResult('बोलना बंद करो');
    await flushAsync();
    expect(stopSpeakingMock).toHaveBeenCalledTimes(1);
    expect(getLatest().isSpeaking).toBe(false);
    expect(getLatest().navResult).toEqual(savedPharmacy);

    // 2. Hindi destination correction ("अब मुझे MRI ले चलो") during playback
    speakResponseMock.mockImplementationOnce(async ({ text, language, onStart, onEnd }) => {
      onStart?.();
      pendingOnEnd = onEnd;
      return { spoken: true, provider: 'browser', text, bcp47: `${language}-IN` };
    });
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('फिर से बताओ');
    await flushAsync();
    expect(getLatest().isSpeaking).toBe(true);

    stopSpeakingMock.mockClear();
    latestRecognizerCallbacks.onInterim('अब मुझे MRI ले चलो');
    expect(stopSpeakingMock).toHaveBeenCalledTimes(1);
    latestRecognizerCallbacks.onResult('अब मुझे MRI ले चलो');
    await flushAsync();
    expect(getLatest().navResult?.startingLocation?.id).toBe('pharmacy');
    expect(getLatest().navResult?.destination?.id).toBe('mri-scan');

    // 3. Hindi Cancel ("छोड़ दो") clears pending clarification
    await getLatest().submitTextQuery('स्कैन सेंटर');
    expect(getLatest().navResult?.status).toBe('clarification_needed');
    await getLatest().submitTextQuery('छोड़ दो');
    expect(getLatest().navResult).toBeNull();
    pendingOnEnd?.();
  });

  it('provides exactly three explicit language modes (en, te, hi) without Auto and updates recognition, response, and TTS', async () => {
    expect(uiStrings.languages.map((l) => l.code)).toEqual(['en', 'te', 'hi']);
    expect(uiStrings.languages.some((l) => l.code === 'auto')).toBe(false);

    const { createSpeechRecognizer } = await import('../../services/speechRecognition.js');
    const { getLatest } = renderHook('en');

    // English
    await getLatest().submitTextQuery('Where is Pharmacy?');
    expect(getLatest().language).toBe('en');
    expect(getLatest().navResult?.language).toBe('en');
    expect(speakResponseMock.mock.calls.at(-1)[0].language).toBe('en');
    getLatest().toggleListening();
    expect(createSpeechRecognizer.mock.calls.at(-1)[0].language).toBe('en');
    getLatest().stopListening();

    // Switch to Telugu
    getLatest().setLanguage('te');
    expect(getLatest().language).toBe('te');
    expect(getLatest().navResult?.language).toBe('te');
    await getLatest().submitTextQuery('ఫార్మసీ ఎక్కడ ఉంది?');
    expect(speakResponseMock.mock.calls.at(-1)[0].language).toBe('te');
    getLatest().toggleListening();
    expect(createSpeechRecognizer.mock.calls.at(-1)[0].language).toBe('te');
    getLatest().stopListening();

    // Switch to Hindi
    getLatest().setLanguage('hi');
    expect(getLatest().language).toBe('hi');
    expect(getLatest().navResult?.language).toBe('hi');
    await getLatest().submitTextQuery('कार्डियोलॉजी कहाँ है?');
    expect(speakResponseMock.mock.calls.at(-1)[0].language).toBe('hi');
    getLatest().toggleListening();
    expect(createSpeechRecognizer.mock.calls.at(-1)[0].language).toBe('hi');
    getLatest().stopListening();
  });

  it('recognizes Reception / రిసెప్షన్ and Telugu Pharmacy alias మందుల షాపు', () => {
    const enRec = resolveNavigation('Where is Reception?', {
      language: 'en',
      startingLocationId: 'cardiology'
    });
    expect(enRec.status).toBe('found');
    expect(enRec.destination.id).toBe('main-reception');
    expect(enRec.steps.length).toBeGreaterThan(0);

    const teRec = resolveNavigation('రిసెప్షన్', {
      language: 'te',
      startingLocationId: 'pharmacy'
    });
    expect(teRec.status).toBe('found');
    expect(teRec.destination.id).toBe('main-reception');

    const tePharm1 = resolveNavigation('మందుల షాపు', { language: 'te' });
    expect(tePharm1.status).toBe('found');
    expect(tePharm1.destination.id).toBe('pharmacy');

    const tePharm2 = resolveNavigation('మందుల షాపు ఎక్కడ ఉంది?', { language: 'te' });
    expect(tePharm2.status).toBe('found');
    expect(tePharm2.destination.id).toBe('pharmacy');
  });

  it('preserves Pharmacy as current location after Stop during audio, then routes Pharmacy -> MRI', async () => {
    let pendingOnEnd = null;
    speakResponseMock.mockImplementationOnce(async ({ text, language, onStart, onEnd }) => {
      onStart?.();
      pendingOnEnd = onEnd;
      return { spoken: true, text, bcp47: `${language}-IN` };
    });

    const { getLatest } = renderHook('en');
    expect(getLatest().startingLocationId).toBe('main-reception');

    // 1. Ask for Pharmacy -> routes Main Reception -> Pharmacy; logical location advances to Pharmacy
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('Where is Pharmacy?');
    await flushAsync();
    expect(getLatest().navResult?.destination?.id).toBe('pharmacy');
    expect(getLatest().startingLocationId).toBe('pharmacy');
    expect(getLatest().isSpeaking).toBe(true);

    // 2. Say Stop while audio is playing -> audio stops, current location remains Pharmacy
    stopSpeakingMock.mockClear();
    latestRecognizerCallbacks.onInterim('Stop');
    await flushAsync();
    expect(stopSpeakingMock).toHaveBeenCalledTimes(1);
    expect(getLatest().isSpeaking).toBe(false);
    expect(getLatest().startingLocationId).toBe('pharmacy');
    expect(getLatest().navResult?.destination?.id).toBe('pharmacy');

    // 3. Ask for MRI -> directions start from Pharmacy, NOT Main Reception
    await getLatest().submitTextQuery('Where is MRI?');
    expect(getLatest().navResult?.startingLocation?.id).toBe('pharmacy');
    expect(getLatest().navResult?.destination?.id).toBe('mri-scan');
    expect(getLatest().startingLocationId).toBe('mri-scan');

    // 4. Repeat, Cancel, Help, unknown, and ambiguous do NOT advance/modify current location
    await getLatest().submitTextQuery('Repeat that');
    expect(getLatest().startingLocationId).toBe('mri-scan');
    await getLatest().submitTextQuery('Help');
    expect(getLatest().startingLocationId).toBe('mri-scan');
    await getLatest().submitTextQuery('Cancel');
    expect(getLatest().startingLocationId).toBe('mri-scan');
    pendingOnEnd?.();
  });
});


describe('Echo-contaminated barge-in and clarification reliability', () => {
  const ECHO = {
    en: 'Pharmacy is on the Ground Floor. Walk straight ahead and turn right at the reception desk.',
    te: 'ఫార్మసీ గ్రౌండ్ ఫ్లోర్ లో ఉంది. నేరుగా వెళ్లి రిసెప్షన్ దగ్గర కుడివైపు తిరగండి.',
    hi: 'फार्मेसी भूतल पर है। सीधे जाइए और रिसेप्शन के पास दाईं ओर मुड़िए।'
  };

  it('findBargeInCommand finds stop/repeat/cancel after an echo of the assistant (EN/TE/HI)', () => {
    expect(findBargeInCommand(`${ECHO.en} stop speaking`, ECHO.en)).toBe('stop speaking');
    expect(findBargeInCommand(`${ECHO.te} మళ్ళీ చెప్పు`, ECHO.te)).toBe('మళ్ళీ చెప్పు');
    expect(findBargeInCommand(`${ECHO.te} ఆపు`, ECHO.te)).toBe('ఆపు');
    expect(findBargeInCommand(`${ECHO.hi} बोलना बंद करो`, ECHO.hi)).toBe('बोलना बंद करो');
    expect(findBargeInCommand(`${ECHO.hi} रद्द करो`, ECHO.hi)).toBe('रद्द करो');
  });

  it('keeps legacy behaviour: exact commands match anywhere, no echo => no trailing scan', () => {
    expect(findBargeInCommand('stop', '')).toBe('stop');
    expect(findBargeInCommand('ఆపు', '')).toBe('ఆపు');
    expect(findBargeInCommand('take me to pharmacy and stop', '')).toBeNull();
    expect(findBargeInCommand('Where is Cardiology?', ECHO.en)).toBeNull();
    expect(findBargeInCommand('ఎక్స్ రే ఎక్కడ ఉంది', ECHO.te)).toBeNull();
  });

  it.each([
    ['en', 'Where is Pharmacy?', 'stop speaking'],
    ['te', 'ఫార్మసీ ఎక్కడ ఉంది?', 'మాట్లాడటం ఆపు'],
    ['hi', 'फार्मेसी कहाँ है?', 'बोलना बंद करो']
  ])('interrupts active speech with an echo-contaminated stop command (%s)', async (lang, query, stopPhrase) => {
    let pendingOnEnd = null;
    speakResponseMock.mockImplementationOnce(async ({ text, language, onStart, onEnd }) => {
      await Promise.resolve();
      onStart?.();
      pendingOnEnd = onEnd;
      return { spoken: true, text, bcp47: `${language}-IN` };
    });
    const { getLatest } = renderHook(lang);
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult(query);
    await flushAsync();
    expect(getLatest().isSpeaking).toBe(true);
    const saved = getLatest().navResult;
    const spoken = buildSpokenText(saved);

    stopSpeakingMock.mockClear();
    const cbs = latestRecognizerCallbacks;
    // Mic heard the assistant first, then the user.
    cbs.onInterim(`${spoken} ${stopPhrase}`);
    // Duplicate final delivery of the same utterance must be ignored.
    cbs.onResult(`${spoken} ${stopPhrase}`);
    await flushAsync();

    expect(stopSpeakingMock).toHaveBeenCalledTimes(1);
    expect(getLatest().isSpeaking).toBe(false);
    expect(getLatest().navResult).toEqual(saved);
    pendingOnEnd?.();
  });

  it.each([
    ['en', 'Where is Pharmacy?', 'Where is Cardiology?', 'cardiology'],
    ['te', 'ఫార్మసీ ఎక్కడ ఉంది?', 'ఇప్పుడు MRI కి తీసుకెళ్ళు', 'mri-scan'],
    ['hi', 'फार्मेसी कहाँ है?', 'अब मुझे MRI ले चलो', 'mri-scan']
  ])('processes a destination change spoken over echoed speech (%s)', async (lang, first, change, destId) => {
    speakResponseMock.mockImplementationOnce(async ({ text, language, onStart }) => {
      await Promise.resolve();
      onStart?.();
      return { spoken: true, text, bcp47: `${language}-IN` };
    });
    const { getLatest } = renderHook(lang);
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult(first);
    await flushAsync();
    expect(getLatest().isSpeaking).toBe(true);
    const spoken = buildSpokenText(getLatest().navResult);

    stopSpeakingMock.mockClear();
    const cbs = latestRecognizerCallbacks;
    cbs.onInterim(`${spoken} ${change}`);
    expect(stopSpeakingMock).toHaveBeenCalledTimes(1);
    cbs.onResult(`${spoken} ${change}`);
    await flushAsync();
    expect(getLatest().navResult?.destination?.id).toBe(destId);
  });

  it('does not cut the assistant off for a fragment made only of its own words', async () => {
    speakResponseMock.mockImplementationOnce(async ({ text, language, onStart }) => {
      await Promise.resolve();
      onStart?.();
      return { spoken: true, text, bcp47: `${language}-IN` };
    });
    const { getLatest } = renderHook('te');
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('ఫార్మసీ ఎక్కడ ఉంది?');
    await flushAsync();
    expect(getLatest().isSpeaking).toBe(true);
    stopSpeakingMock.mockClear();
    latestRecognizerCallbacks.onInterim('మెయిన్ రిసెప్షన్');
    expect(stopSpeakingMock).not.toHaveBeenCalled();
    expect(getLatest().isSpeaking).toBe(true);
  });

  it.each([
    ['en', 'scan centre', 'umm hmm nothing useful here'],
    ['te', 'స్కాన్ సెంటర్', 'అస్పష్టమైన శబ్దం ఏదో'],
    ['hi', 'स्कैन सेंटर', 'कुछ अस्पष्ट आवाज़ सुनाई']
  ])('keeps clarification options when a voice answer does not match (%s)', async (lang, ambiguous, garbage) => {
    const { getLatest } = renderHook(lang);
    await getLatest().submitTextQuery(ambiguous);
    const before = getLatest().navResult;
    expect(before?.status).toBe('clarification_needed');
    const optionIds = before.options.map((o) => o.id);

    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult(garbage);
    await flushAsync();

    const after = getLatest().navResult;
    expect(after?.status).toBe('clarification_needed');
    expect(after.options.map((o) => o.id)).toEqual(optionIds);
    // ...and a later valid voice answer still resolves the original options.
    if (!getLatest().isListening) getLatest().toggleListening();
    latestRecognizerCallbacks.onResult(before.options[1].name);
    await flushAsync();
    expect(getLatest().navResult?.destination?.id).toBe(before.options[1].id);
  });

  it('still lets a voice answer that clearly names a different destination replace the options', async () => {
    const { getLatest } = renderHook('en');
    await getLatest().submitTextQuery('scan centre');
    expect(getLatest().navResult?.status).toBe('clarification_needed');
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('Where is Pharmacy?');
    await flushAsync();
    expect(getLatest().navResult?.destination?.id).toBe('pharmacy');
  });

  it('matchClarificationOption tolerates spacing-only ASR differences without guessing', () => {
    const options = [
      { id: 'x-ray', name: 'ఎక్స్ రే — గది 3', nameEn: 'X-Ray — Room 3' },
      { id: 'ct-scan', name: 'సిటీ స్కాన్ — గది 4', nameEn: 'CT Scan — Room 4' }
    ];
    expect(matchClarificationOption('ఎక్స్రే', options)?.id).toBe('x-ray');
    expect(matchClarificationOption('xray', options)?.id).toBe('x-ray');
    // unrelated or ambiguous speech must still not select anything
    expect(matchClarificationOption('something else entirely', options)).toBeNull();
  });
});


const recognizerModule = await import('../../services/speechRecognition.js');

describe('Explicit-tap, task-based microphone lifecycle', () => {
  const recognizerCount = () => recognizerModule.createSpeechRecognizer.mock.calls.length;
  const lastRecognizer = () =>
    recognizerModule.createSpeechRecognizer.mock.results[
      recognizerModule.createSpeechRecognizer.mock.results.length - 1
    ].value;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // TTS that stays "playing" until the test calls finish()
  function holdSpeech() {
    const handle = { finish: null };
    speakResponseMock.mockImplementationOnce(async ({ text, language, onStart, onEnd }) => {
      onStart?.();
      handle.finish = onEnd;
      return { spoken: true, text, bcp47: `${language}-IN` };
    });
    return handle;
  }

  it('is OFF on load and nothing opens the microphone without a tap (text, chips, language)', async () => {
    const before = recognizerCount();
    const { getLatest } = renderHook('en');
    expect(getLatest().isListening).toBe(false);
    await getLatest().submitTextQuery('Where is Pharmacy?');
    await getLatest().submitTextQuery('scan centre'); // clarification via text
    getLatest().setLanguage('te');
    await flushAsync();
    expect(getLatest().isListening).toBe(false);
    expect(recognizerCount()).toBe(before);
  });

  it.each([
    ['en', 'Where is Pharmacy?'],
    ['te', 'ఫార్మసీ ఎక్కడ ఉంది?'],
    ['hi', 'फार्मेसी कहाँ है?']
  ])('stays open while the final answer is spoken, then turns OFF (%s)', async (lang, query) => {
    const speech = holdSpeech();
    const { getLatest } = renderHook(lang);
    getLatest().toggleListening();
    expect(getLatest().isListening).toBe(true);
    latestRecognizerCallbacks.onResult(query);
    await flushAsync();

    expect(getLatest().isSpeaking).toBe(true);
    expect(getLatest().isListening).toBe(true); // barge-in window during the answer
    const countDuringAnswer = recognizerCount();

    speech.finish();
    expect(getLatest().isSpeaking).toBe(false);
    expect(getLatest().isListening).toBe(false);
    expect(lastRecognizer().abort).toHaveBeenCalled();
    await wait(400);
    expect(recognizerCount()).toBe(countDuringAnswer); // nothing re-armed it
  });

  it('a new task needs another explicit tap', async () => {
    const { getLatest } = renderHook('en');
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('Where is Pharmacy?');
    await flushAsync();
    expect(getLatest().isListening).toBe(false);
    const staleCallbacks = latestRecognizerCallbacks;
    const count = recognizerCount();

    // late events from the finished session do nothing
    staleCallbacks.onResult('Where is Cardiology?');
    await flushAsync();
    expect(getLatest().navResult?.destination?.id).toBe('pharmacy');
    expect(recognizerCount()).toBe(count);

    getLatest().toggleListening();
    expect(recognizerCount()).toBe(count + 1);
    expect(getLatest().isListening).toBe(true);
  });

  it('keeps listening through a clarification and closes after the spoken choice is answered', async () => {
    const { getLatest } = renderHook('en');
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('scan centre');
    await flushAsync();
    expect(getLatest().navResult?.status).toBe('clarification_needed');
    // prompt TTS already finished (default mock) but the answer is still expected
    expect(getLatest().isListening).toBe(true);

    latestRecognizerCallbacks.onResult('MRI Scan');
    await flushAsync();
    expect(getLatest().navResult?.destination?.id).toBe('mri-scan');
    expect(getLatest().isListening).toBe(false); // task complete, TTS done
  });

  it('retries silently a bounded number of times when the clarification answer is not spoken, then turns OFF', async () => {
    const { getLatest } = renderHook('en');
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('scan centre');
    await flushAsync();
    expect(getLatest().isListening).toBe(true);

    for (let i = 0; i < 8; i += 1) {
      latestRecognizerCallbacks.onError({ type: 'no-speech', message: 'No speech detected' });
      await wait(350);
    }
    expect(getLatest().isListening).toBe(false);
    expect(getLatest().navResult?.status).toBe('clarification_needed'); // options stay for manual choice
    expect(getLatest().statusNotice?.message).toMatch(/speech/i);
    const count = recognizerCount();
    await wait(400);
    expect(recognizerCount()).toBe(count);
  });

  it('does not turn overheard conversation into unknown-location queries while the answer is playing', async () => {
    const speech = holdSpeech();
    const { getLatest } = renderHook('en');
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('Where is Pharmacy?');
    await flushAsync();
    const answer = getLatest().navResult;
    expect(getLatest().isListening).toBe(true);

    latestRecognizerCallbacks.onResult('so yesterday we went to the market and bought vegetables');
    await flushAsync();
    expect(getLatest().navResult).toEqual(answer);
    expect(getLatest().navResult?.status).not.toBe('unknown');
    speech.finish();
    expect(getLatest().isListening).toBe(false);
  });

  it('an unknown spoken query is answered once and the microphone closes (no repeat loop)', async () => {
    const { getLatest } = renderHook('en');
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('blorp zibble quux');
    await flushAsync();
    expect(getLatest().navResult?.status).toBe('unknown');
    expect(getLatest().isListening).toBe(false);
    const count = recognizerCount();
    await wait(400);
    expect(recognizerCount()).toBe(count);
  });

  it('typing a query while listening ends the voice task; cancel also ends it', async () => {
    const { getLatest } = renderHook('en');
    getLatest().toggleListening();
    expect(getLatest().isListening).toBe(true);
    await getLatest().submitTextQuery('Where is Cardiology?');
    expect(getLatest().isListening).toBe(false);
    expect(lastRecognizer().abort).toHaveBeenCalled();

    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('scan centre');
    await flushAsync();
    expect(getLatest().isListening).toBe(true);
    latestRecognizerCallbacks.onResult('cancel');
    await flushAsync();
    expect(getLatest().isListening).toBe(false);
    expect(getLatest().navResult).toBeNull();
  });

  it('tapping an option on screen completes the task and closes the mic', async () => {
    const { getLatest } = renderHook('en');
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('scan centre');
    await flushAsync();
    expect(getLatest().isListening).toBe(true);
    await getLatest().selectClarification(getLatest().navResult.options[0]);
    expect(getLatest().isListening).toBe(false);
  });

  it('manual stop with no speech and recognition errors leave the mic OFF and un-armed', async () => {
    const { getLatest } = renderHook('en');
    getLatest().toggleListening();
    getLatest().toggleListening(); // tap again = stop
    await flushAsync();
    expect(getLatest().isListening).toBe(false);
    const count = recognizerCount();
    getLatest().toggleListening();
    latestRecognizerCallbacks.onError({ type: 'permission-denied', message: 'denied' });
    expect(getLatest().isListening).toBe(false);
    await wait(400);
    expect(recognizerCount()).toBe(count + 1);
  });
  it.each([
    ['en', 'I have a heart-related problem. Where should I go?', 'cardiology'],
    ['te', 'Naaku cheyyi fracture ayyindi, ekkadiki vellali?', 'orthopaedics'],
    ['hi', 'मेरे सिर में बहुत दर्द रहता है, कहाँ जाना चाहिए?', 'neurology']
  ])('understands a natural spoken sentence end-to-end and closes the mic afterwards (%s)', async (lang, sentence, id) => {
    const { getLatest } = renderHook(lang);
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult(sentence);
    await flushAsync();
    expect(getLatest().navResult?.destination?.id).toBe(id);
    expect(getLatest().isListening).toBe(false);
  });

  it('an intent-based clarification (child + fever) is answered by voice within the same task', async () => {
    const { getLatest } = renderHook('en');
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('My baby has a fever, which department should I visit?');
    await flushAsync();
    expect(getLatest().navResult?.status).toBe('clarification_needed');
    expect(getLatest().isListening).toBe(true);
    latestRecognizerCallbacks.onResult('Paediatrics');
    await flushAsync();
    expect(getLatest().navResult?.destination?.id).toBe('paediatrics');
    expect(getLatest().isListening).toBe(false);
  });
  it('"Mic off" turns the mic off without processing speech and keeps pending options', async () => {
    const { getLatest } = renderHook('en');
    getLatest().toggleListening();
    latestRecognizerCallbacks.onResult('scan centre');
    await flushAsync();
    expect(getLatest().isListening).toBe(true);
    const options = getLatest().navResult.options;

    getLatest().cancelListening();
    expect(getLatest().isListening).toBe(false);
    expect(lastRecognizer().abort).toHaveBeenCalled();
    // a late transcript from the closed session is discarded
    latestRecognizerCallbacks.onResult('MRI Scan');
    await flushAsync();
    expect(getLatest().navResult.options).toEqual(options);
    expect(getLatest().navResult.status).toBe('clarification_needed');
    // and nothing re-arms the mic
    const count = recognizerCount();
    await wait(400);
    expect(recognizerCount()).toBe(count);
  });
});
