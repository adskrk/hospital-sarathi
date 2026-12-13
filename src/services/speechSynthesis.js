const LANGUAGE_TO_BCP47 = {
  en: 'en-IN',
  te: 'te-IN',
  hi: 'hi-IN'
};

export const PIPER_SPEAK_ENDPOINT = '/api/tts/speak';
export const PIPER_HEALTH_ENDPOINT = '/api/tts/health';

// Module-level active playback state so stopSpeaking() and overlapping requests
// always cancel in-flight fetches, stop audio, and revoke object URLs.
let activeAbortController = null;
let activeAudio = null;
let activeObjectUrl = null;
let activePlaybackWin = null;
let activeRequestId = 0;

export function getSynthesisLanguageCode(language) {
  return LANGUAGE_TO_BCP47[language] || 'en-IN';
}

export function isSpeechSynthesisSupported(win = globalThis) {
  return Boolean(win && win.speechSynthesis && win.SpeechSynthesisUtterance);
}

/**
 * Select the best installed browser voice for the requested language.
 * Returns null if no matching voice is installed so callers never silently
 * pretend the requested language was spoken.
 */
export function selectVoiceForLanguage(voices, language) {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  const targetBcp47 = getSynthesisLanguageCode(language).toLowerCase();
  const langPrefix = targetBcp47.split('-')[0];

  const exactMatch = voices.find((v) => v?.lang?.toLowerCase() === targetBcp47);
  if (exactMatch) return exactMatch;

  const prefixMatch = voices.find(
    (v) => v?.lang?.toLowerCase().startsWith(`${langPrefix}-`) || v?.lang?.toLowerCase() === langPrefix
  );
  return prefixMatch || null;
}

/**
 * Load browser voices, handling browsers where speechSynthesis.getVoices() populates asynchronously.
 */
export function loadVoices(win = globalThis, timeoutMs = 400) {
  if (!isSpeechSynthesisSupported(win)) {
    return Promise.resolve([]);
  }

  const synth = win.speechSynthesis;
  const immediate = synth.getVoices();
  if (Array.isArray(immediate) && immediate.length > 0) {
    return Promise.resolve(immediate);
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (typeof synth.removeEventListener === 'function') {
        synth.removeEventListener('voiceschanged', onVoicesChanged);
      }
      resolve(synth.getVoices() || []);
    };

    const onVoicesChanged = () => finish();

    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', onVoicesChanged, { once: true });
    } else if ('onvoiceschanged' in synth) {
      synth.onvoiceschanged = onVoicesChanged;
    }

    setTimeout(finish, timeoutMs);
  });
}

function cleanupActiveAudio(win = activePlaybackWin || globalThis) {
  if (activeAudio) {
    try {
      // Detach first: clearing src fires an async 'error' event that must not reach
      // the callbacks of an utterance that has already been cancelled/replaced.
      activeAudio.onended = null;
      activeAudio.onerror = null;
      activeAudio.pause?.();
      activeAudio.src = '';
    } catch {
      // Ignore audio cleanup errors
    }
    activeAudio = null;
  }

  if (activeObjectUrl) {
    try {
      win?.URL?.revokeObjectURL?.(activeObjectUrl);
    } catch {
      // Ignore URL revocation errors
    }
    activeObjectUrl = null;
  }

  activePlaybackWin = null;
}

export function stopSpeaking(win = globalThis) {
  activeRequestId += 1;

  if (activeAbortController) {
    try {
      activeAbortController.abort();
    } catch {
      // Ignore abort errors
    }
    activeAbortController = null;
  }

  cleanupActiveAudio(win);

  if (!win?.speechSynthesis) return;
  try {
    win.speechSynthesis.cancel();
  } catch {
    // Ignore cancellation errors
  }
}

export function getUnavailableVoiceMessage(language) {
  if (language === 'te') {
    return 'ఈ పరికరంలో తెలుగు వాయిస్ అవుట్‌పుట్ అందుబాటులో లేదు (Piper TTS మరియు బ్రౌజర్ వాయిస్ రెండూ అందుబాటులో లేవు). దయచేసి క్రింది టెక్స్ట్ సూచనలను చదవండి.';
  }
  if (language === 'hi') {
    return 'इस डिवाइस पर हिंदी वॉइस आउटपुट (hi-IN) उपलब्ध नहीं है। कृपया नीचे दिए गए टेक्स्ट निर्देश पढ़ें।';
  }
  return 'Voice playback for this language is unavailable in this browser. Please read the directions displayed on screen.';
}

async function checkPiperHealth(win = globalThis) {
  if (typeof win?.fetch !== 'function') {
    return false;
  }
  const controller = typeof win.AbortController === 'function' ? new win.AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 1500) : null;
  try {
    const res = await win.fetch(PIPER_HEALTH_ENDPOINT, {
      method: 'GET',
      signal: controller?.signal
    });
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data?.ready);
  } catch {
    return false;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

/**
 * Return honest diagnostics showing which language voices are actually available
 * via browser SpeechSynthesis or the optional Piper Telugu TTS service.
 */
export async function getVoiceDiagnostics(win = globalThis) {
  const supported = isSpeechSynthesisSupported(win);
  const voices = supported ? await loadVoices(win) : [];
  const piperReady = await checkPiperHealth(win);

  const enVoice = selectVoiceForLanguage(voices, 'en');
  const teVoice = selectVoiceForLanguage(voices, 'te');
  const hiVoice = selectVoiceForLanguage(voices, 'hi');

  return {
    supported,
    totalVoices: voices.length,
    piperTeluguReady: piperReady,
    languages: {
      en: {
        available: Boolean(enVoice),
        bcp47: 'en-IN',
        voiceName: enVoice?.name || null,
        provider: enVoice ? 'browser' : null
      },
      te: {
        available: Boolean(teVoice) || piperReady,
        bcp47: 'te-IN',
        voiceName: piperReady ? 'Piper te_IN-maya-medium' : teVoice?.name || null,
        provider: piperReady ? 'piper-maya' : teVoice ? 'browser' : null
      },
      hi: {
        available: Boolean(hiVoice),
        bcp47: 'hi-IN',
        voiceName: hiVoice?.name || null,
        provider: hiVoice ? 'browser' : null
      }
    }
  };
}

async function speakWithBrowserSynthesis(
  { text, language, onStart, onEnd, onError, requestId },
  win
) {
  if (!isSpeechSynthesisSupported(win)) {
    return {
      spoken: false,
      reason: 'unsupported',
      message: getUnavailableVoiceMessage(language)
    };
  }

  const synth = win.speechSynthesis;
  const UtteranceCtor = win.SpeechSynthesisUtterance;

  const voices = await loadVoices(win);
  if (requestId !== undefined && requestId !== activeRequestId) {
    // Superseded while voices were loading: never start a stale utterance.
    return { spoken: false, reason: 'cancelled' };
  }
  const matchedVoice = selectVoiceForLanguage(voices, language);
  const bcp47 = getSynthesisLanguageCode(language);

  if (!matchedVoice) {
    return {
      spoken: false,
      reason: 'voice-unavailable',
      bcp47,
      message: getUnavailableVoiceMessage(language)
    };
  }

  const utterance = new UtteranceCtor(text);
  utterance.lang = bcp47;
  utterance.voice = matchedVoice;
  utterance.rate = 0.95;

  // speechSynthesis.cancel() fires onerror/onend asynchronously for the OLD utterance,
  // possibly after a newer one has started. Ignore callbacks from superseded requests.
  const isStale = () => requestId !== undefined && requestId !== activeRequestId;
  utterance.onstart = () => {
    if (!isStale()) onStart?.();
  };
  utterance.onend = () => {
    if (!isStale()) onEnd?.();
  };
  utterance.onerror = (err) => {
    if (!isStale()) onError?.(err);
  };

  synth.speak(utterance);

  return {
    spoken: true,
    provider: 'browser',
    voiceName: matchedVoice.name,
    bcp47
  };
}

async function speakTeluguWithPiper({ text, requestId, onStart, onEnd, onError }, win) {
  if (typeof win?.fetch !== 'function' || typeof win?.Audio !== 'function' || !win?.URL?.createObjectURL) {
    return { spoken: false, reason: 'piper-unsupported' };
  }

  const controller = typeof win.AbortController === 'function' ? new win.AbortController() : null;
  activeAbortController = controller;

  try {
    const response = await win.fetch(PIPER_SPEAK_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: controller?.signal
    });

    if (requestId !== activeRequestId) {
      return { spoken: false, reason: 'cancelled' };
    }

    if (!response.ok) {
      return { spoken: false, reason: 'piper-http-error', status: response.status };
    }

    const blob = await response.blob();
    if (requestId !== activeRequestId) {
      return { spoken: false, reason: 'cancelled' };
    }

    const objectUrl = win.URL.createObjectURL(blob);
    const audio = new win.Audio(objectUrl);

    activeObjectUrl = objectUrl;
    activeAudio = audio;
    activePlaybackWin = win;

    audio.onended = () => {
      if (requestId !== activeRequestId) return;
      cleanupActiveAudio(win);
      onEnd?.();
    };
    audio.onerror = (err) => {
      if (requestId !== activeRequestId) return;
      cleanupActiveAudio(win);
      onError?.(err);
    };

    onStart?.();
    const playResult = audio.play();
    if (playResult && typeof playResult.catch === 'function') {
      await playResult;
    }

    return {
      spoken: true,
      provider: 'piper-maya',
      voiceName: 'Piper te_IN-maya-medium',
      bcp47: 'te-IN'
    };
  } catch (err) {
    if (err?.name === 'AbortError' || requestId !== activeRequestId) {
      return { spoken: false, reason: 'cancelled' };
    }
    cleanupActiveAudio(win);
    return { spoken: false, reason: 'piper-unavailable', error: err?.message };
  } finally {
    if (activeAbortController === controller) {
      activeAbortController = null;
    }
  }
}

/**
 * Speak a response in the selected language, cancelling any previous speech/audio first.
 * - Telugu ('te'): tries Piper Maya (/api/tts/speak), falls back to browser te-IN voice.
 * - English ('en') & Hindi ('hi'): uses browser SpeechSynthesis.
 */
export async function speakResponse(
  { text, language = 'en', onStart, onEnd, onError } = {},
  win = globalThis
) {
  if (!text) {
    return { spoken: false, reason: 'empty-text' };
  }

  // Cancel any active audio, in-flight Piper fetch, or browser speech before starting.
  stopSpeaking(win);
  const requestId = activeRequestId;

  if (language === 'te') {
    const piperOutcome = await speakTeluguWithPiper(
      { text, requestId, onStart, onEnd, onError },
      win
    );

    if (piperOutcome.spoken || piperOutcome.reason === 'cancelled') {
      return piperOutcome;
    }

    // Piper unavailable -> fall back to browser te-IN voice if installed
    return speakWithBrowserSynthesis({ text, language, onStart, onEnd, onError, requestId }, win);
  }

  return speakWithBrowserSynthesis({ text, language, onStart, onEnd, onError, requestId }, win);
}
