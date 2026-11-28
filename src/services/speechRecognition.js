const LANGUAGE_TO_BCP47 = {
  en: 'en-IN',
  te: 'te-IN',
  hi: 'hi-IN'
};

export const DEFAULT_MAX_LISTENING_MS = 35000;
export const DEFAULT_NO_SPEECH_TIMEOUT_MS = 6000;
export const DEFAULT_INACTIVITY_AFTER_SPEECH_MS = 3500;
export const MAX_UNEXPECTED_RESTARTS = 5;

export function getRecognitionLanguageCode(language) {
  return LANGUAGE_TO_BCP47[language] || 'en-IN';
}

export function getSpeechRecognitionConstructor(win = globalThis) {
  if (!win) return null;
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function isSpeechRecognitionSupported(win = globalThis) {
  return Boolean(getSpeechRecognitionConstructor(win));
}

export function mapRecognitionError(errorCode, language = 'en') {
  const messages = {
    en: {
      unsupported:
        'Voice recognition is not supported in this browser. Please use Chrome/Edge or type your destination below.',
      'permission-denied':
        'Microphone access was denied. Please allow microphone permissions in your browser settings or type your destination below.',
      'no-speech': 'No speech was detected. Please tap the microphone and speak clearly.',
      'no-microphone':
        'No microphone was found on this device. Please connect a microphone or type your destination below.',
      network:
        'Voice recognition could not connect. Browser speech recognition requires an active internet connection; you can still type your destination below.',
      timeout:
        'Listening stopped after reaching the maximum session time. Tap the microphone to speak again.',
      aborted: 'Voice listening was stopped.',
      unknown: 'Voice recognition encountered an error. Please try again or type your destination below.'
    },
    te: {
      unsupported:
        'ఈ బ్రౌజర్‌లో వాయిస్ గుర్తింపు అందుబాటులో లేదు. దయచేసి Chrome/Edge ఉపయోగించండి లేదా క్రింద టైప్ చేయండి.',
      'permission-denied':
        'మైక్రోఫోన్ అనుమతి నిరాకరించబడింది. బ్రౌజర్ సెట్టింగ్స్‌లో అనుమతి ఇవ్వండి లేదా క్రింద టైప్ చేయండి.',
      'no-speech': 'మాటలు వినిపించలేదు. దయచేసి మైక్రోఫోన్ నొక్కి స్పష్టంగా మాట్లాడండి.',
      'no-microphone':
        'మైక్రోఫోన్ కనుగొనబడలేదు. దయచేసి మైక్రోఫోన్ కనెక్ట్ చేయండి లేదా క్రింద టైప్ చేయండి.',
      network:
        'వాయిస్ గుర్తింపు కనెక్ట్ కాలేదు. బ్రౌజర్ స్పీచ్ రికగ్నిషన్‌కు ఇంటర్నెట్ అవసరం; మీరు క్రింద టైప్ చేసి నావిగేట్ చేయవచ్చు.',
      timeout: 'గరిష్ట వినడం సమయం ముగిసింది. మళ్లీ మాట్లాడటానికి మైక్రోఫోన్ నొక్కండి.',
      aborted: 'వాయిస్ వినడం ఆపబడింది.',
      unknown: 'వాయిస్ గుర్తింపులో లోపం జరిగింది. దయచేసి మళ్లీ ప్రయత్నించండి లేదా క్రింద టైప్ చేయండి.'
    },
    hi: {
      unsupported:
        'इस ब्राउज़र में वॉइस पहचान समर्थित नहीं है। कृपया Chrome/Edge का उपयोग करें या नीचे अपना गंतव्य टाइप करें।',
      'permission-denied':
        'माइक्रोफ़ोन की अनुमति अस्वीकार कर दी गई है। कृपया ब्राउज़र सेटिंग्स में अनुमति दें या नीचे टाइप करें।',
      'no-speech': 'कोई आवाज़ नहीं सुनी गई। कृपया माइक्रोफ़ोन दबाकर स्पष्ट बोलें।',
      'no-microphone':
        'इस डिवाइस पर कोई माइक्रोफ़ोन नहीं मिला। कृपया माइक्रोफ़ोन जोड़ें या नीचे टाइप करें।',
      network:
        'वॉइस पहचान कनेक्ट नहीं हो सकी। ब्राउज़र स्पीच रिकग्निशन के लिए इंटरनेट आवश्यक है; आप नीचे टाइप करके भी मार्ग देख सकते हैं।',
      timeout: 'अधिकतम सुनने का समय समाप्त हो गया। फिर से बोलने के लिए माइक्रोफ़ोन दबाएं।',
      aborted: 'वॉइस सुनना बंद कर दिया गया।',
      unknown: 'वॉइस पहचान में त्रुटि हुई। कृपया पुनः प्रयास करें या नीचे टाइप करें।'
    }
  };

  let type = 'unknown';
  if (errorCode === 'not-allowed' || errorCode === 'service-not-allowed') {
    type = 'permission-denied';
  } else if (errorCode === 'no-speech') {
    type = 'no-speech';
  } else if (errorCode === 'audio-capture') {
    type = 'no-microphone';
  } else if (errorCode === 'network') {
    type = 'network';
  } else if (errorCode === 'timeout') {
    type = 'timeout';
  } else if (errorCode === 'aborted') {
    type = 'aborted';
  } else if (errorCode === 'unsupported') {
    type = 'unsupported';
  }

  const langMessages = messages[language] || messages.en;
  return {
    type,
    code: errorCode || 'unknown',
    message: langMessages[type] || langMessages.unknown
  };
}

/**
 * Session-based push-to-talk Web Speech API recognizer:
 * 1. Accumulates finalized transcript segments across natural pauses and browser restarts.
 * 2. Retains interim transcript for live display only.
 * 3. Restarts recognition on unexpected browser `onend` while the session is active.
 * 4. Submits the complete accumulated transcript once on manual Stop Listening,
 *    deliberate post-speech inactivity timeout, or max session duration.
 * 5. Enforces a no-speech timeout when the user does not speak at all.
 */
export function createSpeechRecognizer(
  {
    language = 'en',
    maxDurationMs = DEFAULT_MAX_LISTENING_MS,
    noSpeechTimeoutMs = DEFAULT_NO_SPEECH_TIMEOUT_MS,
    inactivityAfterSpeechMs = DEFAULT_INACTIVITY_AFTER_SPEECH_MS,
    maxUnexpectedRestarts = MAX_UNEXPECTED_RESTARTS,
    onStart,
    onInterim,
    onResult,
    onError,
    onEnd
  } = {},
  win = globalThis
) {
  const RecognitionCtor = getSpeechRecognitionConstructor(win);
  if (!RecognitionCtor) {
    return {
      supported: false,
      start() {
        onError?.(mapRecognitionError('unsupported', language));
      },
      stop() {},
      abort() {}
    };
  }

  const targetLang = getRecognitionLanguageCode(language);

  let activeRecognition = null;
  let sessionActive = false;
  let isInstanceRunning = false;
  let userStopped = false;
  let isAborted = false;
  let hasSubmittedFinal = false;
  let hasErrored = false;
  let hasDetectedSpeech = false;
  let hasEmittedStart = false;
  let hasEmittedEnd = false;
  let restartCount = 0;

  let finalSegments = [];
  let currentInterim = '';
  let seenFinalUpToIndex = -1;

  let maxSessionTimer = null;
  let noSpeechTimer = null;
  let inactivityTimer = null;

  const clearAllTimers = () => {
    if (maxSessionTimer !== null) {
      clearTimeout(maxSessionTimer);
      maxSessionTimer = null;
    }
    if (noSpeechTimer !== null) {
      clearTimeout(noSpeechTimer);
      noSpeechTimer = null;
    }
    if (inactivityTimer !== null) {
      clearTimeout(inactivityTimer);
      inactivityTimer = null;
    }
  };

  const getAccumulatedTranscript = () => {
    const parts = [...finalSegments];
    if (currentInterim.trim()) {
      parts.push(currentInterim.trim());
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  };

  const emitDisplayTranscript = () => {
    const display = getAccumulatedTranscript();
    if (display) {
      onInterim?.(display);
    }
  };

  const emitEndOnce = () => {
    if (hasEmittedEnd) return;
    hasEmittedEnd = true;
    onEnd?.();
  };

  const finishSessionWithResult = () => {
    if (hasSubmittedFinal || isAborted) return;
    sessionActive = false;
    clearAllTimers();

    const completeTranscript = getAccumulatedTranscript();
    if (completeTranscript) {
      hasSubmittedFinal = true;
      onResult?.(completeTranscript);
    }
    emitEndOnce();
  };

  const finishSessionWithError = (errorCode) => {
    if (isAborted || hasErrored) return;
    sessionActive = false;
    hasErrored = true;
    clearAllTimers();
    onError?.(mapRecognitionError(errorCode, language));
    emitEndOnce();
  };

  const resetInactivityTimer = () => {
    if (inactivityTimer !== null) {
      clearTimeout(inactivityTimer);
      inactivityTimer = null;
    }
    if (!sessionActive || inactivityAfterSpeechMs <= 0) return;

    inactivityTimer = setTimeout(() => {
      if (!sessionActive || isAborted || hasSubmittedFinal) return;
      userStopped = true;
      try {
        activeRecognition?.stop();
      } catch {
        // Ignore stop errors
      }
      finishSessionWithResult();
    }, inactivityAfterSpeechMs);
  };

  const startTimersForSession = () => {
    clearAllTimers();

    if (maxDurationMs > 0) {
      maxSessionTimer = setTimeout(() => {
        if (!sessionActive || isAborted || hasSubmittedFinal) return;
        userStopped = true;
        const accumulated = getAccumulatedTranscript();
        if (accumulated) {
          finishSessionWithResult();
        } else {
          finishSessionWithError('timeout');
        }
        try {
          activeRecognition?.stop();
        } catch {
          // Ignore stop errors
        }
      }, maxDurationMs);
    }

    if (noSpeechTimeoutMs > 0) {
      noSpeechTimer = setTimeout(() => {
        if (!sessionActive || hasDetectedSpeech || isAborted || hasSubmittedFinal) return;
        userStopped = true;
        finishSessionWithError('no-speech');
        try {
          activeRecognition?.stop();
        } catch {
          // Ignore stop errors
        }
      }, noSpeechTimeoutMs);
    }
  };

  const createAndStartInstance = () => {
    const recognition = new RecognitionCtor();
    recognition.lang = targetLang;
    recognition.interimResults = true;
    recognition.continuous = true;
    recognition.maxAlternatives = 1;
    seenFinalUpToIndex = -1;
    activeRecognition = recognition;

    recognition.onstart = () => {
      isInstanceRunning = true;
      if (!hasEmittedStart) {
        hasEmittedStart = true;
        onStart?.();
      }
    };

    recognition.onresult = (event) => {
      if (!sessionActive || isAborted) return;

      hasDetectedSpeech = true;
      if (noSpeechTimer !== null) {
        clearTimeout(noSpeechTimer);
        noSpeechTimer = null;
      }

      let interimChunk = '';
      const startIndex = typeof event.resultIndex === 'number' ? event.resultIndex : 0;

      for (let i = startIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const transcript = (result?.[0]?.transcript || '').trim();
        if (!transcript) continue;

        if (result.isFinal) {
          if (i > seenFinalUpToIndex) {
            seenFinalUpToIndex = i;
            // Guard against exact duplicate segment emission
            const lastSaved = finalSegments[finalSegments.length - 1];
            if (lastSaved !== transcript) {
              finalSegments.push(transcript);
            }
          }
          currentInterim = '';
        } else {
          interimChunk += `${transcript} `;
        }
      }

      if (interimChunk.trim()) {
        currentInterim = interimChunk.trim();
      }

      emitDisplayTranscript();
      resetInactivityTimer();
    };

    recognition.onerror = (event) => {
      const code = event?.error || 'unknown';
      isInstanceRunning = false;

      if (code === 'aborted' && (isAborted || userStopped)) {
        return;
      }

      // If browser emits 'no-speech' mid-session AFTER speech already started,
      // let onend handle bounded restart instead of killing the user's sentence.
      if (code === 'no-speech' && hasDetectedSpeech && !userStopped && sessionActive) {
        return;
      }

      finishSessionWithError(code);
    };

    recognition.onend = () => {
      isInstanceRunning = false;
      if (!sessionActive || isAborted || hasErrored || hasSubmittedFinal) {
        return;
      }

      if (userStopped) {
        finishSessionWithResult();
        return;
      }

      // Unexpected browser termination while session is still active:
      // restart carefully without losing accumulated segments or entering an infinite loop.
      if (restartCount < maxUnexpectedRestarts) {
        restartCount += 1;
        try {
          createAndStartInstance();
          return;
        } catch {
          // Fall through if restart fails
        }
      }

      const accumulated = getAccumulatedTranscript();
      if (accumulated) {
        finishSessionWithResult();
      } else {
        finishSessionWithError('no-speech');
      }
    };

    recognition.start();
  };

  return {
    supported: true,
    lang: targetLang,
    start() {
      if (sessionActive) return;
      sessionActive = true;
      isInstanceRunning = false;
      userStopped = false;
      isAborted = false;
      hasSubmittedFinal = false;
      hasErrored = false;
      hasDetectedSpeech = false;
      hasEmittedStart = false;
      hasEmittedEnd = false;
      restartCount = 0;
      finalSegments = [];
      currentInterim = '';
      seenFinalUpToIndex = -1;

      startTimersForSession();
      try {
        createAndStartInstance();
      } catch (err) {
        finishSessionWithError(err?.name || 'unknown');
      }
    },
    stop() {
      if (!sessionActive && !isInstanceRunning) return;
      userStopped = true;
      clearAllTimers();
      try {
        activeRecognition?.stop();
      } catch {
        // Ignore stop errors
      }
      if (!hasSubmittedFinal && !hasErrored) {
        finishSessionWithResult();
      }
    },
    abort() {
      isAborted = true;
      sessionActive = false;
      userStopped = true;
      isInstanceRunning = false;
      clearAllTimers();
      try {
        activeRecognition?.abort();
      } catch {
        // Ignore abort errors
      }
    }
  };
}
