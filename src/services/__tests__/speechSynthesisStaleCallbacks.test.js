import { describe, expect, it, vi } from 'vitest';
import { speakResponse, stopSpeaking } from '../speechSynthesis.js';

function makeWin({ piper = false } = {}) {
  const audios = [];
  const utterances = [];
  class FakeAudio {
    constructor() {
      this.onended = null;
      this.onerror = null;
      audios.push(this);
    }
    play() {
      return Promise.resolve();
    }
    pause() {}
  }
  class FakeUtterance {
    constructor(text) {
      this.text = text;
    }
  }
  return {
    Audio: FakeAudio,
    AbortController,
    URL: { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} },
    fetch: async () => {
      if (!piper) throw new Error('no piper');
      return { ok: true, status: 200, blob: async () => new Blob([new Uint8Array([1])]) };
    },
    SpeechSynthesisUtterance: FakeUtterance,
    speechSynthesis: {
      getVoices: () => [
        { name: 'English', lang: 'en-IN' },
        { name: 'Hindi', lang: 'hi-IN' }
      ],
      cancel: () => {},
      speak: (u) => utterances.push(u)
    },
    __audios: audios,
    __utterances: utterances
  };
}

describe('stale TTS callbacks are ignored after cancellation/replacement', () => {
  it('Piper (Telugu): an error/ended event from a cancelled clip never reaches the caller', async () => {
    const win = makeWin({ piper: true });
    const onEnd = vi.fn();
    const onError = vi.fn();
    await speakResponse({ text: 'ఫార్మసీ', language: 'te', onEnd, onError }, win);
    const clip = win.__audios[0];
    const lateError = clip.onerror;
    const lateEnd = clip.onended;

    stopSpeaking(win);
    // Browsers fire an async 'error' for src='' on the cancelled element, even after cleanup.
    lateError?.(new Event('error'));
    lateEnd?.();
    clip.onerror?.(new Event('error'));

    expect(onError).not.toHaveBeenCalled();
    expect(onEnd).not.toHaveBeenCalled();
  });

  it('Piper: the superseded clip cannot reset state of the newer utterance', async () => {
    const win = makeWin({ piper: true });
    const firstError = vi.fn();
    const secondEnd = vi.fn();
    await speakResponse({ text: 'ఒకటి', language: 'te', onError: firstError }, win);
    const first = win.__audios[0];
    const staleHandler = first.onerror;

    await speakResponse({ text: 'రెండు', language: 'te', onEnd: secondEnd }, win);
    staleHandler?.(new Event('error'));
    expect(firstError).not.toHaveBeenCalled();

    win.__audios[1].onended();
    expect(secondEnd).toHaveBeenCalledTimes(1);
  });

  it('browser synthesis (Hindi): cancel()-induced onerror of the old utterance is ignored', async () => {
    const win = makeWin();
    const onError1 = vi.fn();
    const onStart2 = vi.fn();
    const onError2 = vi.fn();
    await speakResponse({ text: 'पहला', language: 'hi', onError: onError1 }, win);
    await speakResponse({ text: 'दूसरा', language: 'hi', onStart: onStart2, onError: onError2 }, win);

    const [first, second] = win.__utterances;
    first.onerror?.({ error: 'interrupted' });
    expect(onError1).not.toHaveBeenCalled();

    second.onstart?.();
    expect(onStart2).toHaveBeenCalledTimes(1);
    second.onerror?.({ error: 'synthesis-failed' });
    expect(onError2).toHaveBeenCalledTimes(1);
  });

  it('browser synthesis (English): normal start/end callbacks still fire', async () => {
    const win = makeWin();
    const onStart = vi.fn();
    const onEnd = vi.fn();
    await speakResponse({ text: 'Hello', language: 'en', onStart, onEnd }, win);
    win.__utterances[0].onstart();
    win.__utterances[0].onend();
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });
});
