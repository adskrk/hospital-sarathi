import { describe, expect, it, vi } from 'vitest';
import {
  buildSpokenText,
  processNavigationQuery
} from '../assistantCoordinator.js';
import {
  createSpeechRecognizer,
  getRecognitionLanguageCode,
  isSpeechRecognitionSupported
} from '../speechRecognition.js';
import {
  speakResponse,
  stopSpeaking
} from '../speechSynthesis.js';

function createFakeWindow({
  hasRecognition = true,
  voices = [
    { name: 'Google India English', lang: 'en-IN' },
    { name: 'Google Telugu', lang: 'te-IN' },
    { name: 'Google Hindi', lang: 'hi-IN' }
  ],
  asyncVoices = false
} = {}) {
  let latestRecognition = null;
  const cancelCalls = [];
  const spokenUtterances = [];
  const listeners = new Map();

  class FakeSpeechRecognition {
    constructor() {
      this.lang = '';
      this.interimResults = false;
      this.continuous = false;
      this.maxAlternatives = 1;
      this.started = false;
      this.stopped = false;
      latestRecognition = this;
    }
    start() {
      this.started = true;
      this.onstart?.();
    }
    stop() {
      this.stopped = true;
      this.onend?.();
    }
    abort() {
      this.stopped = true;
    }
  }

  class FakeUtterance {
    constructor(text) {
      this.text = text;
      this.lang = '';
      this.voice = null;
      this.rate = 1;
    }
  }

  let currentVoices = asyncVoices ? [] : voices;

  const fakeWin = {
    ...(hasRecognition ? { webkitSpeechRecognition: FakeSpeechRecognition } : {}),
    SpeechSynthesisUtterance: FakeUtterance,
    speechSynthesis: {
      getVoices: () => currentVoices,
      cancel: () => cancelCalls.push(Date.now()),
      speak: (utterance) => {
        spokenUtterances.push(utterance);
        utterance.onstart?.();
        utterance.onend?.();
      },
      addEventListener: (event, cb) => {
        listeners.set(event, cb);
      },
      removeEventListener: (event) => {
        listeners.delete(event);
      }
    },
    __triggerVoicesChanged: (newVoices) => {
      currentVoices = newVoices;
      listeners.get('voiceschanged')?.();
    },
    __getLatestRecognition: () => latestRecognition,
    __cancelCalls: cancelCalls,
    __spokenUtterances: spokenUtterances
  };

  return fakeWin;
}

describe('Speech Recognition Wrapper', () => {
  it('maps languages to en-IN, te-IN, and hi-IN', () => {
    expect(getRecognitionLanguageCode('en')).toBe('en-IN');
    expect(getRecognitionLanguageCode('te')).toBe('te-IN');
    expect(getRecognitionLanguageCode('hi')).toBe('hi-IN');
  });

  it('detects unsupported browsers and reports honest error without crashing', () => {
    const fakeWin = createFakeWindow({ hasRecognition: false });
    expect(isSpeechRecognitionSupported(fakeWin)).toBe(false);

    const onError = vi.fn();
    const recognizer = createSpeechRecognizer({ language: 'en', onError }, fakeWin);
    expect(recognizer.supported).toBe(false);
    recognizer.start();

    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'unsupported' })
    );
  });

  it('configures selected language, emits final result once, and prevents duplicate submissions', () => {
    const fakeWin = createFakeWindow();
    const onInterim = vi.fn();
    const onResult = vi.fn();

    const recognizer = createSpeechRecognizer(
      { language: 'te', onInterim, onResult },
      fakeWin
    );

    expect(recognizer.supported).toBe(true);
    expect(recognizer.lang).toBe('te-IN');

    recognizer.start();
    const instance = fakeWin.__getLatestRecognition();

    instance.onresult({
      resultIndex: 0,
      results: [{ isFinal: false, 0: { transcript: 'ఫార్మ' } }]
    });
    expect(onInterim).toHaveBeenCalledWith('ఫార్మ');
    expect(onResult).not.toHaveBeenCalled();

    instance.onresult({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: 'ఫార్మసీ' } }]
    });
    instance.onresult({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: 'ఫార్మసీ' } }]
    });

    // Session accumulates without premature submission until Stop Listening or inactivity timeout
    expect(onResult).not.toHaveBeenCalled();
    recognizer.stop();

    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith('ఫార్మసీ');
  });

  it('handles permission denial, network errors, and empty ends without faking recognition', () => {
    const fakeWin = createFakeWindow();
    const onResult = vi.fn();
    const onError = vi.fn();

    const recognizer = createSpeechRecognizer(
      { language: 'hi', onResult, onError },
      fakeWin
    );
    recognizer.start();
    const instance = fakeWin.__getLatestRecognition();

    instance.onerror({ error: 'not-allowed' });
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'permission-denied' })
    );

    recognizer.start();
    fakeWin.__getLatestRecognition().onerror({ error: 'network' });
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'network' })
    );

    // Restart and end with no speech
    recognizer.start();
    fakeWin.__getLatestRecognition().onerror({ error: 'no-speech' });
    expect(onResult).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'no-speech' })
    );
  });
});

describe('Speech Synthesis Wrapper', () => {
  it('cancels previous speech before speaking new response', async () => {
    const fakeWin = createFakeWindow();
    const res1 = await speakResponse({ text: 'First route', language: 'en' }, fakeWin);
    const res2 = await speakResponse({ text: 'Second route', language: 'en' }, fakeWin);

    expect(res1.spoken).toBe(true);
    expect(res2.spoken).toBe(true);
    expect(fakeWin.__cancelCalls.length).toBe(2);
    expect(fakeWin.__spokenUtterances).toHaveLength(2);
  });

  it('handles asynchronous voice loading via voiceschanged', async () => {
    const fakeWin = createFakeWindow({ asyncVoices: true });
    const promise = speakResponse({ text: 'कार्डियोलॉजी', language: 'hi' }, fakeWin);

    setTimeout(() => {
      fakeWin.__triggerVoicesChanged([{ name: 'Hindi Voice', lang: 'hi-IN' }]);
    }, 20);

    const res = await promise;
    expect(res.spoken).toBe(true);
    expect(res.bcp47).toBe('hi-IN');
    expect(fakeWin.__spokenUtterances[0].voice.name).toBe('Hindi Voice');
  });

  it('does not pretend the language was spoken when no matching voice is installed', async () => {
    const fakeWin = createFakeWindow({
      voices: [{ name: 'English Only', lang: 'en-US' }]
    });

    const res = await speakResponse({ text: 'ఫార్మసీ కౌంటర్ 2', language: 'te' }, fakeWin);
    expect(res.spoken).toBe(false);
    expect(res.reason).toBe('voice-unavailable');
    expect(fakeWin.__spokenUtterances).toHaveLength(0);
  });

  it('stops speaking cleanly', () => {
    const fakeWin = createFakeWindow();
    stopSpeaking(fakeWin);
    expect(fakeWin.__cancelCalls.length).toBe(1);
  });
});

describe('Voice & Text Assistant Integration with Navigation Engine', () => {
  it('routes both typed queries and recognized speech through the same navigation engine', async () => {
    const fakeWin = createFakeWindow();

    const typedOutcome = await processNavigationQuery(
      { query: 'Where is Cardiology?', language: 'en', source: 'text' },
      fakeWin
    );
    const voiceOutcome = await processNavigationQuery(
      { query: 'Where is Cardiology?', language: 'en', source: 'voice' },
      fakeWin
    );

    expect(typedOutcome.result).toEqual(voiceOutcome.result);
    expect(typedOutcome.result.status).toBe('found');
    expect(typedOutcome.result.destination.id).toBe('cardiology');
    expect(voiceOutcome.speechOutcome.spoken).toBe(true);
  });

  it('switches spoken response language cleanly when language changes', async () => {
    const fakeWin = createFakeWindow();

    const teOutcome = await processNavigationQuery(
      { query: 'ఫార్మసీ ఎక్కడ ఉంది', language: 'te', source: 'voice' },
      fakeWin
    );
    expect(teOutcome.result.destination.id).toBe('pharmacy');
    expect(teOutcome.speechOutcome.bcp47).toBe('te-IN');

    const hiOutcome = await processNavigationQuery(
      { query: 'फार्मेसी कहाँ है', language: 'hi', source: 'voice' },
      fakeWin
    );
    expect(hiOutcome.result.destination.id).toBe('pharmacy');
    expect(hiOutcome.speechOutcome.bcp47).toBe('hi-IN');
  });

  it('retains restricted Operation Theatre safety behavior in both engine result and spoken text', async () => {
    const fakeWin = createFakeWindow();
    const outcome = await processNavigationQuery(
      { query: 'Take me to Operation Theatre', language: 'en', source: 'voice' },
      fakeWin
    );

    expect(outcome.result.status).toBe('restricted');
    expect(outcome.result.steps).toEqual([]);
    expect(outcome.spokenText).toMatch(/restricted/i);
    expect(outcome.spokenText).not.toMatch(/Third Floor/i);
    expect(buildSpokenText(outcome.result)).not.toMatch(/Central Lift/i);
  });

  it('retains emergency fast-path behavior without providing medical advice', async () => {
    const fakeWin = createFakeWindow();
    const outcome = await processNavigationQuery(
      { query: 'chest pain urgent help', language: 'en', source: 'voice' },
      fakeWin
    );

    expect(outcome.result.status).toBe('emergency');
    expect(outcome.result.isUrgentEmergency).toBe(true);
    expect(outcome.result.destination.id).toBe('emergency');
    expect(outcome.spokenText).toMatch(/Room E01/i);
    expect(outcome.spokenText).not.toMatch(/aspirin|medication|dosage|diagnos/i);
  });
});
