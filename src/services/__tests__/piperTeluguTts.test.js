import { describe, expect, it, vi } from 'vitest';
import {
  getVoiceDiagnostics,
  PIPER_SPEAK_ENDPOINT,
  speakResponse,
  stopSpeaking
} from '../speechSynthesis.js';

function createPiperFakeWindow({
  piperOk = true,
  piperStatus = 200,
  piperNetworkFail = false,
  piperHealthReady = true,
  voices = [
    { name: 'English India', lang: 'en-IN' },
    { name: 'Hindi India', lang: 'hi-IN' }
  ]
} = {}) {
  const revokedUrls = [];
  const createdUrls = [];
  const audioInstances = [];
  const fetchCalls = [];
  const cancelCalls = [];
  const spokenUtterances = [];

  class FakeAudio {
    constructor(src) {
      this.src = src;
      this.paused = false;
      this.onended = null;
      this.onerror = null;
      audioInstances.push(this);
    }
    play() {
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
  }

  class FakeUtterance {
    constructor(text) {
      this.text = text;
      this.lang = '';
      this.voice = null;
    }
  }

  const fakeWin = {
    Audio: FakeAudio,
    AbortController,
    URL: {
      createObjectURL: (blob) => {
        const url = `blob:fake-${createdUrls.length + 1}-${blob?.size || 0}`;
        createdUrls.push(url);
        return url;
      },
      revokeObjectURL: (url) => {
        revokedUrls.push(url);
      }
    },
    fetch: async (url, init) => {
      fetchCalls.push({ url, init });
      if (url.includes('/health')) {
        return {
          ok: piperHealthReady,
          json: async () => ({ ready: piperHealthReady })
        };
      }
      if (piperNetworkFail) {
        throw new Error('Failed to fetch');
      }
      if (!piperOk) {
        return { ok: false, status: piperStatus };
      }
      return {
        ok: true,
        status: 200,
        blob: async () => new Blob([new Uint8Array([82, 73, 70, 70])], { type: 'audio/wav' })
      };
    },
    SpeechSynthesisUtterance: FakeUtterance,
    speechSynthesis: {
      getVoices: () => voices,
      cancel: () => cancelCalls.push(Date.now()),
      speak: (utterance) => {
        spokenUtterances.push(utterance);
        utterance.onstart?.();
        utterance.onend?.();
      }
    },
    __createdUrls: createdUrls,
    __revokedUrls: revokedUrls,
    __audioInstances: audioInstances,
    __fetchCalls: fetchCalls,
    __cancelCalls: cancelCalls,
    __spokenUtterances: spokenUtterances
  };

  return fakeWin;
}

describe('Piper Telugu TTS Integration & Fallback', () => {
  it('uses same-origin /api/tts/speak for Telugu and plays WAV audio cleanly', async () => {
    const fakeWin = createPiperFakeWindow({ piperOk: true });
    const onStart = vi.fn();
    const onEnd = vi.fn();

    const outcome = await speakResponse(
      { text: 'ఫార్మసీ కౌంటర్ 2 గ్రౌండ్ ఫ్లోర్ లో ఉంది.', language: 'te', onStart, onEnd },
      fakeWin
    );

    expect(outcome.spoken).toBe(true);
    expect(outcome.provider).toBe('piper-maya');
    expect(fakeWin.__fetchCalls[0].url).toBe(PIPER_SPEAK_ENDPOINT);
    expect(fakeWin.__audioInstances).toHaveLength(1);
    expect(onStart).toHaveBeenCalledTimes(1);

    // Simulate audio finishing -> object URL must be revoked (no leak)
    fakeWin.__audioInstances[0].onended();
    expect(fakeWin.__revokedUrls).toEqual(fakeWin.__createdUrls);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('cancels active audio and revokes object URL when stopSpeaking is called', async () => {
    const fakeWin = createPiperFakeWindow({ piperOk: true });
    await speakResponse({ text: 'కార్డియాలజీ', language: 'te' }, fakeWin);

    expect(fakeWin.__audioInstances).toHaveLength(1);
    stopSpeaking(fakeWin);

    expect(fakeWin.__audioInstances[0].paused).toBe(true);
    expect(fakeWin.__revokedUrls).toEqual(fakeWin.__createdUrls);
  });

  it('falls back to browser te-IN voice when Piper is unavailable and a browser voice exists', async () => {
    const fakeWin = createPiperFakeWindow({
      piperOk: false,
      piperStatus: 503,
      voices: [{ name: 'Browser Telugu', lang: 'te-IN' }]
    });

    const outcome = await speakResponse({ text: 'ఫార్మసీ', language: 'te' }, fakeWin);
    expect(outcome.spoken).toBe(true);
    expect(outcome.provider).toBe('browser');
    expect(fakeWin.__spokenUtterances).toHaveLength(1);
  });

  it('returns honest voice-unavailable message when both Piper and browser te-IN voice are unavailable', async () => {
    const fakeWin = createPiperFakeWindow({
      piperNetworkFail: true,
      voices: [{ name: 'English Only', lang: 'en-IN' }]
    });

    const outcome = await speakResponse({ text: 'ఫార్మసీ', language: 'te' }, fakeWin);
    expect(outcome.spoken).toBe(false);
    expect(outcome.reason).toBe('voice-unavailable');
    expect(outcome.message).toMatch(/Piper TTS/);
  });

  it('keeps English and Hindi on browser SpeechSynthesis without calling Piper', async () => {
    const fakeWin = createPiperFakeWindow();

    const enOutcome = await speakResponse({ text: 'Pharmacy Counter 2', language: 'en' }, fakeWin);
    const hiOutcome = await speakResponse({ text: 'फार्मेसी काउंटर 2', language: 'hi' }, fakeWin);

    expect(enOutcome.spoken).toBe(true);
    expect(enOutcome.provider).toBe('browser');
    expect(hiOutcome.spoken).toBe(true);
    expect(hiOutcome.provider).toBe('browser');
    expect(fakeWin.__fetchCalls).toHaveLength(0);
  });

  it('reports Piper readiness in getVoiceDiagnostics', async () => {
    const fakeWinReady = createPiperFakeWindow({ piperHealthReady: true });
    const diagReady = await getVoiceDiagnostics(fakeWinReady);
    expect(diagReady.piperTeluguReady).toBe(true);
    expect(diagReady.languages.te.available).toBe(true);
    expect(diagReady.languages.te.provider).toBe('piper-maya');

    const fakeWinDown = createPiperFakeWindow({ piperHealthReady: false });
    const diagDown = await getVoiceDiagnostics(fakeWinDown);
    expect(diagDown.piperTeluguReady).toBe(false);
    expect(diagDown.languages.te.available).toBe(false);
  });
});
