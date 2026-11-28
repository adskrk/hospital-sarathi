import { afterEach, describe, expect, it, vi } from 'vitest';
import { findShortestPath, generateRouteSteps } from '../hospitalGraph.js';
import { resolveNavigation } from '../navigationEngine.js';
import { createSpeechRecognizer } from '../speechRecognition.js';
import { getVoiceDiagnostics } from '../speechSynthesis.js';

function createContinuousFakeWindow({
  voices = [
    { name: 'English India', lang: 'en-IN' },
    { name: 'Hindi India', lang: 'hi-IN' }
  ]
} = {}) {
  const instances = [];

  class FakeSpeechRecognition {
    constructor() {
      this.lang = '';
      this.interimResults = false;
      this.continuous = false;
      this.maxAlternatives = 1;
      instances.push(this);
    }
    start() {
      this.onstart?.();
    }
    stop() {
      this.onend?.();
    }
    abort() {
      this.onend?.();
    }
  }

  class FakeUtterance {
    constructor(text) {
      this.text = text;
    }
  }

  return {
    webkitSpeechRecognition: FakeSpeechRecognition,
    SpeechSynthesisUtterance: FakeUtterance,
    speechSynthesis: {
      getVoices: () => voices,
      cancel: () => {},
      speak: () => {}
    },
    __instances: instances
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('Phase 4 — Improved Microphone Listening', () => {
  it('configures continuous = true for complete sentences and enforces max listening duration', () => {
    vi.useFakeTimers();
    const fakeWin = createContinuousFakeWindow();
    const onError = vi.fn();
    const onEnd = vi.fn();

    const recognizer = createSpeechRecognizer(
      { language: 'en', maxDurationMs: 5000, onError, onEnd },
      fakeWin
    );
    recognizer.start();

    const rec = fakeWin.__instances[0];
    expect(rec.continuous).toBe(true);

    vi.advanceTimersByTime(5000);

    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ type: 'timeout' }));
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('handles unexpected recognition termination with bounded restarts (no infinite loop)', () => {
    const fakeWin = createContinuousFakeWindow();
    const onStart = vi.fn();
    const onError = vi.fn();
    const onEnd = vi.fn();

    const recognizer = createSpeechRecognizer(
      { language: 'en', maxUnexpectedRestarts: 2, onStart, onError, onEnd },
      fakeWin
    );
    recognizer.start();
    const rec = fakeWin.__instances[0];

    // Simulate 3 unexpected onend events without user stop or speech
    rec.onend();
    rec.onend();
    rec.onend();

    // Started once initially + 2 bounded restarts = 3 start calls; onStart only fires on initial start
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ type: 'no-speech' }));
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('handles manual stop cleanly and submits interim speech once if present', () => {
    const fakeWin = createContinuousFakeWindow();
    const onResult = vi.fn();
    const onEnd = vi.fn();

    const recognizer = createSpeechRecognizer({ language: 'en', onResult, onEnd }, fakeWin);
    recognizer.start();
    const rec = fakeWin.__instances[0];

    rec.onresult({
      resultIndex: 0,
      results: [{ isFinal: false, 0: { transcript: 'pharmacy from blood lab' } }]
    });

    recognizer.stop();
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith('pharmacy from blood lab');
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('prevents duplicate transcript submissions across multiple final events', () => {
    const fakeWin = createContinuousFakeWindow();
    const onResult = vi.fn();

    const recognizer = createSpeechRecognizer({ language: 'en', onResult }, fakeWin);
    recognizer.start();
    const rec = fakeWin.__instances[0];

    rec.onresult({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: 'Where is pharmacy?' } }]
    });
    rec.onresult({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: 'Where is pharmacy?' } }]
    });

    recognizer.stop();
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith('Where is pharmacy?');
  });
});

describe('Phase 4.1 — Natural Pause Handling & Session Accumulation', () => {
  it('accumulates speech across a natural pause without submitting a partial transcript', () => {
    vi.useFakeTimers();
    const fakeWin = createContinuousFakeWindow();
    const onInterim = vi.fn();
    const onResult = vi.fn();

    const recognizer = createSpeechRecognizer(
      {
        language: 'en',
        inactivityAfterSpeechMs: 3500,
        noSpeechTimeoutMs: 6000,
        maxDurationMs: 35000,
        onInterim,
        onResult
      },
      fakeWin
    );
    recognizer.start();
    const rec1 = fakeWin.__instances[0];

    // User speaks first part then pauses
    rec1.onresult({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: 'Where can I find' } }]
    });
    expect(onResult).not.toHaveBeenCalled();

    // Natural 2-second pause
    vi.advanceTimersByTime(2000);
    expect(onResult).not.toHaveBeenCalled();

    // User continues speaking
    rec1.onresult({
      resultIndex: 1,
      results: [
        { isFinal: true, 0: { transcript: 'Where can I find' } },
        { isFinal: true, 0: { transcript: 'the blood laboratory?' } }
      ]
    });
    expect(onInterim).toHaveBeenLastCalledWith('Where can I find the blood laboratory?');
    expect(onResult).not.toHaveBeenCalled();

    // User presses Stop Listening
    recognizer.stop();
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith('Where can I find the blood laboratory?');
  });

  it('restarts on unexpected browser onend after partial speech without losing or duplicating segments', () => {
    const fakeWin = createContinuousFakeWindow();
    const onStart = vi.fn();
    const onResult = vi.fn();
    const onEnd = vi.fn();

    const recognizer = createSpeechRecognizer(
      { language: 'en', onStart, onResult, onEnd },
      fakeWin
    );
    recognizer.start();
    const rec1 = fakeWin.__instances[0];

    rec1.onresult({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: 'Where can I find' } }]
    });

    // Browser unexpectedly fires onend during mid-sentence pause
    rec1.onend();

    // Session stays visibly active (onStart only once, onEnd not fired yet, new instance created)
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onEnd).not.toHaveBeenCalled();
    expect(onResult).not.toHaveBeenCalled();
    expect(fakeWin.__instances).toHaveLength(2);

    const rec2 = fakeWin.__instances[1];
    rec2.onresult({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: 'the blood laboratory?' } }]
    });

    recognizer.stop();
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith('Where can I find the blood laboratory?');
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('stops an empty session on no-speech timeout without faking recognition', () => {
    vi.useFakeTimers();
    const fakeWin = createContinuousFakeWindow();
    const onResult = vi.fn();
    const onError = vi.fn();
    const onEnd = vi.fn();

    const recognizer = createSpeechRecognizer(
      { language: 'en', noSpeechTimeoutMs: 5000, onResult, onError, onEnd },
      fakeWin
    );
    recognizer.start();

    vi.advanceTimersByTime(5000);
    expect(onResult).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ type: 'no-speech' }));
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('submits accumulated transcript after post-speech inactivity timeout', () => {
    vi.useFakeTimers();
    const fakeWin = createContinuousFakeWindow();
    const onResult = vi.fn();
    const onEnd = vi.fn();

    const recognizer = createSpeechRecognizer(
      { language: 'en', inactivityAfterSpeechMs: 3500, onResult, onEnd },
      fakeWin
    );
    recognizer.start();
    const rec = fakeWin.__instances[0];

    rec.onresult({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: 'Where is Cardiology?' } }]
    });

    vi.advanceTimersByTime(3499);
    expect(onResult).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith('Where is Cardiology?');
    expect(onEnd).toHaveBeenCalledTimes(1);
  });
});

describe('Phase 4 — Voice Diagnostics (Telugu Output Investigation)', () => {
  it('reports installed English/Hindi voices and missing Telugu te-IN voice honestly', async () => {
    const fakeWin = createContinuousFakeWindow({
      voices: [
        { name: 'Microsoft Ravi - English (India)', lang: 'en-IN' },
        { name: 'Microsoft Hemant - Hindi (India)', lang: 'hi-IN' }
      ]
    });

    const diag = await getVoiceDiagnostics(fakeWin);
    expect(diag.supported).toBe(true);
    expect(diag.languages.en.available).toBe(true);
    expect(diag.languages.hi.available).toBe(true);
    expect(diag.languages.te.available).toBe(false);
    expect(diag.languages.te.bcp47).toBe('te-IN');
  });
});

describe('Phase 4 — Route Graph, BFS Pathfinding & Starting-Location Navigation', () => {
  it('finds shortest BFS paths across floors and corridors', () => {
    const path = findShortestPath('blood-lab', 'pharmacy');
    expect(path).toEqual(['blood-lab', 'lift-first', 'lift-ground', 'pharmacy']);

    const sameFloorPath = findShortestPath('blood-lab', 'ultrasound');
    expect(sameFloorPath).toEqual(['blood-lab', 'x-ray', 'ct-scan', 'mri-scan', 'ultrasound']);
  });

  it('routes from Blood Laboratory to Pharmacy in English, Telugu, and Hindi', () => {
    const enRes = resolveNavigation('How do I reach the pharmacy from the blood laboratory?', {
      language: 'en'
    });
    expect(enRes.status).toBe('found');
    expect(enRes.startingLocation.id).toBe('blood-lab');
    expect(enRes.destination.id).toBe('pharmacy');
    expect(enRes.steps[0]).toMatch(/Blood Laboratory/i);
    expect(enRes.steps.join(' ')).toMatch(/down to the Ground Floor/i);
    expect(enRes.steps[enRes.steps.length - 1]).toMatch(/Pharmacy Counter 2/i);

    const teRes = resolveNavigation('Blood laboratory nunchi pharmacy ki ela vellali?', {
      language: 'te'
    });
    expect(teRes.status).toBe('found');
    expect(teRes.startingLocation.id).toBe('blood-lab');
    expect(teRes.destination.id).toBe('pharmacy');
    expect(teRes.steps[0]).toMatch(/బ్లడ్ లాబొరేటరీ/);

    const hiRes = resolveNavigation('मैं ब्लड लैब में हूं, फार्मेसी कैसे जाऊं?', {
      language: 'hi'
    });
    expect(hiRes.status).toBe('found');
    expect(hiRes.startingLocation.id).toBe('blood-lab');
    expect(hiRes.destination.id).toBe('pharmacy');
    expect(hiRes.steps[0]).toMatch(/ब्लड लैबोरेटरी/);
  });

  it('routes from Cardiology to Pharmacy and Cardiology to Registration', () => {
    const toPharmacy = resolveNavigation('I am at Cardiology. Where is the pharmacy?', {
      language: 'en'
    });
    expect(toPharmacy.status).toBe('found');
    expect(toPharmacy.startingLocation.id).toBe('cardiology');
    expect(toPharmacy.destination.id).toBe('pharmacy');

    const toReg = resolveNavigation('From Cardiology to Registration', { language: 'en' });
    expect(toReg.status).toBe('found');
    expect(toReg.startingLocation.id).toBe('cardiology');
    expect(toReg.destination.id).toBe('registration');
    expect(toReg.steps.join(' ')).toMatch(/Second Floor/i);
    expect(toReg.steps.join(' ')).toMatch(/Ground Floor/i);
  });

  it('retains Main Reception as default starting location when none is specified', () => {
    const res = resolveNavigation('Where is Cardiology?', { language: 'en' });
    expect(res.status).toBe('found');
    expect(res.startingLocation.id).toBe('main-reception');
    expect(res.startingLocation.name).toBe('Main Reception');
  });

  it('asks for clarification when the starting location is ambiguous', () => {
    const res = resolveNavigation('From scan centre to pharmacy', { language: 'en' });
    expect(res.status).toBe('clarification_needed');
    expect(res.clarificationTarget).toBe('start');
    expect(res.options.map((o) => o.id)).toEqual(['ct-scan', 'mri-scan', 'ultrasound', 'x-ray']);
  });

  it('preserves restricted Operation Theatre policy regardless of starting location', () => {
    const res = resolveNavigation('From Cardiology to Operation Theatre', { language: 'en' });
    expect(res.status).toBe('restricted');
    expect(res.steps).toEqual([]);
    expect(generateRouteSteps('cardiology', 'operation-theatre', 'en')).toEqual([]);
  });

  it('preserves staff-assisted ICU and ward guidance from non-reception starting locations', () => {
    const icuRes = resolveNavigation('From Pharmacy to ICU', { language: 'en' });
    expect(icuRes.status).toBe('staff_assisted');
    expect(icuRes.requiresStaffAssistance).toBe(true);
    expect(icuRes.startingLocation.id).toBe('pharmacy');
    expect(icuRes.steps.join(' ')).toMatch(/Nurse Station/i);

    const wardRes = resolveNavigation('From Blood Lab to Private Ward', { language: 'en' });
    expect(wardRes.status).toBe('staff_assisted');
    expect(wardRes.requiresStaffAssistance).toBe(true);
  });

  it('preserves emergency fast-path from any starting location', () => {
    const res = resolveNavigation('chest pain urgent help', {
      language: 'en',
      startingLocationId: 'cardiology'
    });
    expect(res.status).toBe('emergency');
    expect(res.isUrgentEmergency).toBe(true);
    expect(res.startingLocation.id).toBe('cardiology');
    expect(res.destination.id).toBe('emergency');
    expect(res.steps[0]).toMatch(/Cardiology/i);
  });
});
