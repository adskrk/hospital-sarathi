import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildSpokenText,
  processClarificationSelection,
  processNavigationQuery
} from '../services/assistantCoordinator.js';
import {
  getDestinationById,
  getStartingLocationOptions,
  resolveNavigation
} from '../services/navigationEngine.js';
import {
  createSpeechRecognizer,
  isSpeechRecognitionSupported,
  mapRecognitionError
} from '../services/speechRecognition.js';
import {
  getVoiceDiagnostics,
  isSpeechSynthesisSupported,
  speakResponse,
  stopSpeaking
} from '../services/speechSynthesis.js';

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
  const [statusNotice, setStatusNotice] = useState(null);
  const [voiceDiagnostics, setVoiceDiagnostics] = useState(null);

  const recognizerRef = useRef(null);
  const languageRef = useRef(language);
  languageRef.current = language;
  const startIdRef = useRef(startingLocationId);
  startIdRef.current = startingLocationId;

  const speechSupported = isSpeechRecognitionSupported();
  const ttsSupported = isSpeechSynthesisSupported();

  const startingLocations = useMemo(
    () => getStartingLocationOptions(language),
    [language]
  );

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

  const stopAudio = useCallback(() => {
    stopSpeaking();
    setIsSpeaking(false);
  }, []);

  const stopListening = useCallback(() => {
    if (recognizerRef.current) {
      recognizerRef.current.stop();
    }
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

  const runQuery = useCallback(
    async (query, source = 'text') => {
      const currentLang = languageRef.current;
      const currentStartId = startIdRef.current;
      setRecognizedQuery(query);
      setInterimTranscript('');
      setIsProcessing(true);
      setStatusNotice(null);

      try {
        const outcome = await processNavigationQuery({
          query,
          language: currentLang,
          startingLocationId: currentStartId,
          source,
          onSpeechStart: () => setIsSpeaking(true),
          onSpeechEnd: () => setIsSpeaking(false),
          onSpeechError: () => setIsSpeaking(false)
        });

        setNavResult(outcome.result);
        if (outcome.result?.startingLocation?.id) {
          setStartingLocationIdState(outcome.result.startingLocation.id);
          startIdRef.current = outcome.result.startingLocation.id;
        }
        handleSpeechOutcome(outcome.speechOutcome);
        return outcome;
      } finally {
        setIsProcessing(false);
      }
    },
    [handleSpeechOutcome]
  );

  const startListening = useCallback(() => {
    if (isListening) return;

    stopAudio();
    setInterimTranscript('');
    setStatusNotice(null);

    if (!speechSupported) {
      const err = mapRecognitionError('unsupported', languageRef.current);
      setStatusNotice({ type: 'warning', message: err.message });
      return;
    }

    const recognizer = createSpeechRecognizer({
      language: languageRef.current,
      onStart: () => {
        setIsListening(true);
      },
      onInterim: (text) => {
        setInterimTranscript(text);
      },
      onResult: (finalText) => {
        setIsListening(false);
        setRecognizedQuery(finalText);
        runQuery(finalText, 'voice');
      },
      onError: (err) => {
        setIsListening(false);
        setInterimTranscript('');
        if (err.type !== 'aborted') {
          setStatusNotice({
            type: err.type === 'no-speech' || err.type === 'timeout' ? 'info' : 'warning',
            message: err.message
          });
        }
      },
      onEnd: () => {
        setIsListening(false);
      }
    });

    recognizerRef.current = recognizer;
    recognizer.start();
  }, [isListening, speechSupported, stopAudio, runQuery]);

  const toggleListening = useCallback(() => {
    if (isListening) {
      stopListening();
    } else {
      startListening();
    }
  }, [isListening, startListening, stopListening]);

  const submitTextQuery = useCallback(
    async (overrideQuery) => {
      const queryToRun = typeof overrideQuery === 'string' ? overrideQuery : textInput;
      return runQuery(queryToRun, 'text');
    },
    [runQuery, textInput]
  );

  const selectClarification = useCallback(
    async (option) => {
      const currentLang = languageRef.current;

      // If clarifying starting location, update starting location and prompt for destination
      if (navResult?.clarificationTarget === 'start') {
        setStartingLocationIdState(option.id);
        startIdRef.current = option.id;
        setNavResult(null);
        setStatusNotice({
          type: 'info',
          message:
            currentLang === 'te'
              ? `ప్రారంభ స్థానం ${option.name} కు సెట్ చేయబడింది. ఇప్పుడు మీరు ఎక్కడికి వెళ్లాలనుకుంటున్నారో అడగండి.`
              : currentLang === 'hi'
                ? `प्रारंभिक स्थान ${option.name} पर सेट किया गया है। अब पूछें कि आप कहाँ जाना चाहते हैं।`
                : `Starting location set to ${option.name}. Now ask where you would like to go.`
        });
        return;
      }

      setRecognizedQuery(option.name);
      setIsProcessing(true);
      setStatusNotice(null);

      try {
        const outcome = await processClarificationSelection({
          destinationId: option.id,
          language: currentLang,
          startingLocationId: startIdRef.current,
          onSpeechStart: () => setIsSpeaking(true),
          onSpeechEnd: () => setIsSpeaking(false),
          onSpeechError: () => setIsSpeaking(false)
        });

        if (outcome) {
          setNavResult(outcome.result);
          handleSpeechOutcome(outcome.speechOutcome);
        }
      } finally {
        setIsProcessing(false);
      }
    },
    [handleSpeechOutcome, navResult]
  );

  const setStartingLocationId = useCallback(
    (nextStartId) => {
      setStartingLocationIdState(nextStartId);
      startIdRef.current = nextStartId;

      if (navResult?.destination?.id) {
        const updated = getDestinationById(
          navResult.destination.id,
          languageRef.current,
          nextStartId
        );
        if (updated) {
          setNavResult(updated);
        }
      }
    },
    [navResult]
  );

  const replayAudio = useCallback(async () => {
    if (!navResult) return;
    const spokenText = buildSpokenText(navResult);
    if (!spokenText) return;

    const outcome = await speakResponse({
      text: spokenText,
      language: languageRef.current,
      onStart: () => setIsSpeaking(true),
      onEnd: () => setIsSpeaking(false),
      onError: () => setIsSpeaking(false)
    });
    handleSpeechOutcome(outcome);
  }, [navResult, handleSpeechOutcome]);

  const setLanguage = useCallback(
    (nextLanguage) => {
      if (nextLanguage === languageRef.current) return;

      recognizerRef.current?.abort();
      setIsListening(false);
      setInterimTranscript('');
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
          setNavResult(updated);
          setRecognizedQuery(updated.destination?.name || recognizedQuery);
        }
      } else if (recognizedQuery.trim()) {
        const updated = resolveNavigation(recognizedQuery, {
          language: nextLanguage,
          startingLocationId: startIdRef.current
        });
        setNavResult(updated);
      }
    },
    [navResult, recognizedQuery, stopAudio]
  );

  return {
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
    submitTextQuery,
    selectClarification,
    replayAudio,
    stopAudio
  };
}
