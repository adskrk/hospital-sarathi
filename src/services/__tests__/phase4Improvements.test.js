import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildSpokenText, processNavigationQuery } from '../assistantCoordinator.js';
import { calculateRoute, findShortestPath, generateRouteSteps } from '../hospitalGraph.js';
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

describe('Concise Route Narration — Corridors, Turns, Floors & Arrival', () => {
  it('summarizes a long straight corridor without enumerating intermediate rooms', () => {
    const steps = generateRouteSteps('blood-lab', 'ultrasound', 'en');
    const joined = steps.join(' ');

    expect(steps).toHaveLength(3);
    expect(joined).toMatch(/Continue straight along the Diagnostics Corridor/i);
    expect(joined).toMatch(/Arrive at Ultrasound — Room 109/i);
    // Must NOT enumerate intermediate rooms 106, 107, 108
    expect(joined).not.toMatch(/106|107|108|X-ray|CT Scan|MRI Scan/i);

    const teSteps = generateRouteSteps('cardiology', 'neurology', 'te');
    const teJoined = teSteps.join(' ');
    expect(teJoined).not.toMatch(/202|203|204/);

    const hiSteps = generateRouteSteps('blood-lab', 'ultrasound', 'hi');
    const hiJoined = hiSteps.join(' ');
    expect(hiJoined).not.toMatch(/106|107|108/);
  });

  it('gives clear turn, floor-change, and arrival instructions without listing passed rooms', () => {
    const toMri = generateRouteSteps('pharmacy', 'mri-scan', 'en');
    const toMriJoined = toMri.join(' ');
    expect(toMriJoined).toMatch(/Central Lift & Staircase/i);
    expect(toMriJoined).toMatch(/up to the First Floor/i);
    expect(toMriJoined).toMatch(/Turn right into the Diagnostics Corridor/i);
    expect(toMriJoined).toMatch(/MRI Scan — Room 108/i);
    expect(toMriJoined).not.toMatch(/105|106|107/);

    const toNeuro = generateRouteSteps('ultrasound', 'neurology', 'en');
    const toNeuroJoined = toNeuro.join(' ');
    expect(toNeuroJoined).toMatch(/up to the Second Floor/i);
    expect(toNeuroJoined).toMatch(/Turn left into the Specialist Consultation Corridor/i);
    expect(toNeuroJoined).not.toMatch(/106|107|108|201|202|203|204/);
  });

  it('generates natural spoken responses in Telugu, Hindi, and English while keeping written steps unchanged', () => {
    // Telugu: Cardiology -> CT Scan
    const teRes = resolveNavigation('సిటీ స్కాన్ ఎక్కడ ఉంది?', {
      language: 'te',
      startingLocationId: 'cardiology'
    });
    const teSpoken = buildSpokenText(teRes);
    expect(teSpoken).toMatch(/కార్డియాలజీ/);
    expect(teSpoken).toMatch(/సెంట్రల్ లిఫ్ట్/);
    expect(teSpoken).toMatch(/మొదటి అంతస్తు/);
    expect(teSpoken).toMatch(/కుడివైపు/);
    expect(teSpoken).toMatch(/డయాగ్నోస్టిక్స్ కారిడార్/);
    expect(teSpoken).toMatch(/గది 107/);
    expect(teSpoken).not.toMatch(/\?|1\.|Directions/i);
    // Written steps remain untouched
    expect(teRes.steps[0]).toMatch(/కార్డియాలజీ/);
    expect(teRes.steps).toHaveLength(4);

    // Default starting point: Main Reception
    const defaultRes = resolveNavigation('Where is Pharmacy?', { language: 'en' });
    const defaultSpoken = buildSpokenText(defaultRes);
    expect(defaultSpoken).toMatch(/Main Reception/i);
    expect(defaultSpoken).toMatch(/Counter 2/i);
    expect(defaultSpoken).not.toMatch(/\?/);

    // English multi-floor: Blood Lab -> Pharmacy
    const enRes = resolveNavigation('From Blood Lab to Pharmacy', { language: 'en' });
    const enSpoken = buildSpokenText(enRes);
    expect(enSpoken).toMatch(/^For Pharmacy,/i);
    expect(enSpoken).toMatch(/Central Lift or Staircase down from Blood Laboratory/i);
    expect(enSpoken).toMatch(/Ground Floor/i);
    expect(enSpoken).toMatch(/Counter 2/i);
    expect(enRes.steps[0]).toMatch(/^Start at Blood Laboratory/);

    // Hindi multi-floor: Cardiology -> CT Scan
    const hiRes = resolveNavigation('सीटी स्कैन कहाँ है?', {
      language: 'hi',
      startingLocationId: 'cardiology'
    });
    const hiSpoken = buildSpokenText(hiRes);
    expect(hiSpoken).toMatch(/कार्डियोलॉजी/);
    expect(hiSpoken).toMatch(/सेंट्रल लिफ्ट/);
    expect(hiSpoken).toMatch(/पहली मंजिल/);
    expect(hiSpoken).toMatch(/कमरा 107/);
    expect(hiRes.steps).toHaveLength(4);
  });

  it('passes concise narration (not printed steps) to the live TTS call site', async () => {
    const piperBodies = [];
    const spokenUtterances = [];

    class FakeAudio {
      play() {
        return Promise.resolve();
      }
      pause() {}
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
        createObjectURL: () => 'blob:test-tts',
        revokeObjectURL: () => {}
      },
      fetch: async (_url, init) => {
        if (init?.body) {
          piperBodies.push(JSON.parse(init.body).text);
        }
        return {
          ok: true,
          status: 200,
          blob: async () => new Blob([new Uint8Array([82, 73, 70, 70])], { type: 'audio/wav' })
        };
      },
      SpeechSynthesisUtterance: FakeUtterance,
      speechSynthesis: {
        getVoices: () => [{ name: 'English India', lang: 'en-IN' }],
        cancel: () => {},
        speak: (u) => {
          spokenUtterances.push(u.text);
          u.onstart?.();
          u.onend?.();
        }
      }
    };

    const teOutcome = await processNavigationQuery(
      {
        query: 'సిటీ స్కాన్ ఎక్కడ ఉంది?',
        language: 'te',
        startingLocationId: 'cardiology',
        source: 'voice'
      },
      fakeWin
    );

    expect(piperBodies).toHaveLength(1);
    expect(piperBodies[0]).toBe(teOutcome.spokenText);
    expect(piperBodies[0]).not.toBe(teOutcome.result.steps.join(' '));
    expect(piperBodies[0]).not.toMatch(/ప్రారంభించండి/);
    expect(teOutcome.result.steps[0]).toMatch(/ప్రారంభించండి/);

    const enOutcome = await processNavigationQuery(
      {
        query: 'From Blood Lab to Pharmacy',
        language: 'en',
        source: 'text'
      },
      fakeWin
    );

    expect(spokenUtterances).toHaveLength(1);
    expect(spokenUtterances[0]).toBe(enOutcome.spokenText);
    expect(spokenUtterances[0]).not.toBe(enOutcome.result.steps.join(' '));
    expect(enOutcome.result.steps[0]).toMatch(/^Start at Blood Laboratory/);
  });

  it('does not misinterpret non-origin "from" / "से" queries as origin-destination splits (Fix 1)', () => {
    const enReports = resolveNavigation('Where do I collect reports from blood lab?', {
      language: 'en'
    });
    expect(enReports.status).toBe('found');
    expect(enReports.startingLocation.id).toBe('main-reception');
    expect(enReports.destination.id).toBe('blood-lab');
    expect(enReports.steps.length).toBeGreaterThan(0);

    const hiReports = resolveNavigation('ब्लड लैब से रिपोर्ट कहाँ मिलेगी', { language: 'hi' });
    expect(hiReports.status).toBe('found');
    expect(hiReports.startingLocation.id).toBe('main-reception');
    expect(hiReports.destination.id).toBe('blood-lab');
    expect(hiReports.steps.length).toBeGreaterThan(0);

    // Valid origin-destination queries still work
    const validHi = resolveNavigation('ब्लड लैब से फार्मेसी कैसे जाएं?', { language: 'hi' });
    expect(validHi.status).toBe('found');
    expect(validHi.startingLocation.id).toBe('blood-lab');
    expect(validHi.destination.id).toBe('pharmacy');
  });

  it('normalizes missing and invalid startingLocationId consistently with non-empty steps (Fix 3)', () => {
    const missingStart = resolveNavigation('Where is Pharmacy?', { language: 'en' });
    expect(missingStart.status).toBe('found');
    expect(missingStart.startingLocation.id).toBe('main-reception');
    expect(missingStart.steps.length).toBeGreaterThan(0);

    const validStart = resolveNavigation('Where is Pharmacy?', {
      language: 'en',
      startingLocationId: 'cardiology'
    });
    expect(validStart.status).toBe('found');
    expect(validStart.startingLocation.id).toBe('cardiology');
    expect(validStart.steps[0]).toMatch(/Cardiology/i);

    for (const badStart of ['invalid-wing', '', 'operation-theatre']) {
      const res = resolveNavigation('Where is Pharmacy?', {
        language: 'en',
        startingLocationId: badStart
      });
      expect(res.status).toBe('found');
      expect(res.startingLocation.id).toBe('main-reception');
      expect(res.startingLocation.name).toBe('Main Reception');
      expect(res.steps.length).toBeGreaterThan(0);
    }
  });

  it('cancels older in-flight TTS when a newer navigation query starts concurrently (Fix 2)', async () => {
    let resolveSlowFetch;
    const slowPromise = new Promise((resolve) => {
      resolveSlowFetch = resolve;
    });

    class FakeAudio {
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

    const fakeWin = {
      Audio: FakeAudio,
      AbortController,
      URL: {
        createObjectURL: () => 'blob:concurrent',
        revokeObjectURL: () => {}
      },
      fetch: async () => slowPromise,
      SpeechSynthesisUtterance: FakeUtterance,
      speechSynthesis: {
        getVoices: () => [{ name: 'English India', lang: 'en-IN' }],
        cancel: () => {},
        speak: (u) => {
          u.onstart?.();
          u.onend?.();
        }
      }
    };

    const olderTelugu = processNavigationQuery(
      { query: 'ఫార్మసీ ఎక్కడ ఉంది', language: 'te', source: 'voice' },
      fakeWin
    );
    const newerEnglish = processNavigationQuery(
      { query: 'Where is Cardiology?', language: 'en', source: 'text' },
      fakeWin
    );

    const newerRes = await newerEnglish;
    expect(newerRes.speechOutcome.spoken).toBe(true);

    resolveSlowFetch({
      ok: true,
      status: 200,
      blob: async () => new Blob([new Uint8Array([82, 73, 70, 70])], { type: 'audio/wav' })
    });

    const olderRes = await olderTelugu;
    expect(olderRes.speechOutcome.spoken).toBe(false);
    expect(olderRes.speechOutcome.reason).toBe('cancelled');
  });
});

describe('Finale Fixes — Bare Origin-to-Destination Parsing (Part A)', () => {
  it.each([
    'Blood Lab to Pharmacy',
    'from Blood Lab to Pharmacy',
    'I am at Blood Lab, how do I get to Pharmacy?'
  ])('resolves origin Blood Lab and destination Pharmacy for: "%s"', (query) => {
    const res = resolveNavigation(query, { language: 'en' });
    expect(res.status).toBe('found');
    expect(res.startingLocation.id).toBe('blood-lab');
    expect(res.destination.id).toBe('pharmacy');
    expect(res.steps.length).toBeGreaterThan(0);
  });

  it('does not falsely split ordinary "to" sentences and preserves single-destination defaults', () => {
    const simple = resolveNavigation('Where is Pharmacy?', { language: 'en' });
    expect(simple.status).toBe('found');
    expect(simple.startingLocation.id).toBe('main-reception');
    expect(simple.destination.id).toBe('pharmacy');

    const howTo = resolveNavigation('how do i get to pharmacy', { language: 'en' });
    expect(howTo.status).toBe('found');
    expect(howTo.startingLocation.id).toBe('main-reception');
    expect(howTo.destination.id).toBe('pharmacy');
  });

  it('rejects invalid explicit origin without silently turning it into a valid route', () => {
    const invalidOrigin = resolveNavigation('from Helipad to Pharmacy', { language: 'en' });
    expect(invalidOrigin.status).toBe('unknown');
    expect(invalidOrigin.destination).toBeNull();
    expect(invalidOrigin.steps).toEqual([]);
    expect(invalidOrigin.fallbackDestination.id).toBe('general-enquiry');
  });

  it('supports Telugu and Hindi origin-destination queries and preserves ambiguity handling', () => {
    const teRes = resolveNavigation('బ్లడ్ ల్యాబ్ నుండి ఫార్మసీ', { language: 'te' });
    expect(teRes.status).toBe('found');
    expect(teRes.startingLocation.id).toBe('blood-lab');
    expect(teRes.destination.id).toBe('pharmacy');

    const hiRes = resolveNavigation('ब्लड लैब से फार्मेसी', { language: 'hi' });
    expect(hiRes.status).toBe('found');
    expect(hiRes.startingLocation.id).toBe('blood-lab');
    expect(hiRes.destination.id).toBe('pharmacy');

    const hiDandaRes = resolveNavigation('मैं ब्लड लैब में हूँ। फार्मेसी कैसे जाऊं?', {
      language: 'hi',
      startingLocationId: 'pharmacy'
    });
    expect(hiDandaRes.status).toBe('found');
    expect(hiDandaRes.startingLocation.id).toBe('blood-lab');
    expect(hiDandaRes.destination.id).toBe('pharmacy');

    const ambig = resolveNavigation('scan centre', { language: 'en' });
    expect(ambig.status).toBe('clarification_needed');
  });
});

describe('Finale Fixes — Spoken Route Alignment in EN, TE, and HI (Part B)', () => {
  it('1. Main Reception -> Blood Lab preserves General Enquiry Counter 3, Lift/Staircase, and right turn', () => {
    for (const lang of ['en', 'te', 'hi']) {
      const res = resolveNavigation('Where is Blood Laboratory?', {
        language: lang,
        startingLocationId: 'main-reception'
      });
      const spoken = buildSpokenText(res);
      expect(res.routePlan.landmarks.passesGeneralEnquiry).toBe(true);
      expect(res.routePlan.arrival.turn).toBe('right');
      expect(spoken).toMatch(/Counter 3|కౌంటర్ 3|काउंटर 3/);
      expect(spoken).toMatch(/Staircase|మెట్ల|सीढ़ियों/);
      expect(spoken).toMatch(/right|కుడివైపు|दाईं ओर/i);
      expect(spoken).toMatch(/105/);
    }
  });

  it('2. Pharmacy -> Emergency includes red-marked Emergency Corridor and right turn in BOTH written and spoken', () => {
    for (const lang of ['en', 'te', 'hi']) {
      const res = resolveNavigation('Where is the Emergency Department?', {
        language: lang,
        startingLocationId: 'pharmacy'
      });
      const spoken = buildSpokenText(res);
      const written = res.steps.join(' ');
      expect(res.routePlan.arrival.turn).toBe('right');
      expect(res.routePlan.arrival.corridorTag).toBe('red-marked-emergency');
      expect(written).toMatch(/Emergency Corridor|ఎమర్జెన్సీ కారిడార్|इमरजेंसी कॉरिडोर/i);
      expect(written).toMatch(/right|కుడివైపు|दाईं ओर/i);
      expect(spoken).toMatch(/Emergency Corridor|ఎమర్జెన్సీ కారిడార్|इमरजेंसी कॉरिडोर/i);
      expect(spoken).toMatch(/right|కుడివైపు|दाईं ओर/i);
      expect(spoken).toMatch(/E01/);
    }
  });

  it('3. Blood Lab -> Pharmacy preserves downward transition, Lift/Staircase, and avoids repeating Counter 2', () => {
    for (const lang of ['en', 'te', 'hi']) {
      const res = resolveNavigation('Blood Lab to Pharmacy', { language: lang });
      const spoken = buildSpokenText(res);
      expect(res.routePlan.verticalDirection).toBe('down');
      expect(spoken).toMatch(/Staircase|మెట్ల|सीढ़ियों/);
      expect(spoken).toMatch(/down|దిగండి|नीचे/i);
      const counterMatches = spoken.match(/Counter 2|కౌంటర్ 2|काउंटर 2/g) || [];
      expect(counterMatches).toHaveLength(1);
    }
  });

  it('4. Blood Lab -> Ultrasound stays concise without listing intermediate rooms', () => {
    for (const lang of ['en', 'te', 'hi']) {
      const res = resolveNavigation('Where is Ultrasound?', {
        language: lang,
        startingLocationId: 'blood-lab'
      });
      const spoken = buildSpokenText(res);
      const written = res.steps.join(' ');
      expect(res.routePlan.mode).toBe('same-floor');
      expect(written).not.toMatch(/106|107|108/);
      expect(spoken).not.toMatch(/106|107|108/);
      expect(spoken).toMatch(/109/);
    }
  });

  it('5. Restricted Operation Theatre never generates visitor directions in EN, TE, or HI', () => {
    for (const lang of ['en', 'te', 'hi']) {
      const res = resolveNavigation('Where is Operation Theatre?', {
        language: lang,
        startingLocationId: 'pharmacy'
      });
      const spoken = buildSpokenText(res);
      expect(res.status).toBe('restricted');
      expect(res.routePlan).toBeNull();
      expect(res.steps).toEqual([]);
      expect(spoken).toMatch(/restricted|నియంత్రిత|प्रतिबंधित/i);
      expect(spoken).not.toMatch(/Lift|లిఫ్ట్|लिफ्ट/i);
    }
  });

  it('6. Pharmacy -> ICU preserves staff-assisted guidance, Nurse Station, and no unrestricted entry', () => {
    for (const lang of ['en', 'te', 'hi']) {
      const res = resolveNavigation('Where is ICU?', {
        language: lang,
        startingLocationId: 'pharmacy'
      });
      const spoken = buildSpokenText(res);
      expect(res.status).toBe('staff_assisted');
      expect(res.routePlan.landmarks.nurseStationId).toBe('inpatient-reception');
      expect(spoken).toMatch(/Nurse Station|నర్స్ స్టేషన్|नर्स स्टेशन/i);
      expect(spoken).toMatch(/unrestricted entry is not permitted|నేరుగా ప్రవేశం అనుమతించబడదు|बिना अनुमति प्रवेश की अनुमति नहीं है/i);
      expect(spoken).toMatch(/303/);
    }
  });

  it('handles same-node navigation, unreachable nodes, missing routePlan fallback, and emergency from any start', () => {
    const sameNode = resolveNavigation('Blood Lab to Blood Lab', { language: 'en' });
    expect(sameNode.routePlan.mode).toBe('same-node');
    expect(buildSpokenText(sameNode)).toMatch(/already at/i);

    const unreachable = calculateRoute('unknown-node', 'pharmacy', 'en');
    expect(unreachable).toEqual({ routePlan: null, steps: [] });

    // Missing routePlan fallback (older response object)
    const legacySpoken = buildSpokenText({
      status: 'found',
      language: 'en',
      destination: { name: 'Pharmacy Counter 2', roomOrCounter: 'Counter 2' },
      steps: ['Start at Main Reception.', 'Turn right to Pharmacy Counter 2.']
    });
    expect(legacySpoken).toBe('Start at Main Reception. Turn right to Pharmacy Counter 2.');

    // No invented turns on unverified Ground Floor cross-lobby routes (Registration -> Pharmacy)
    const regToPharm = resolveNavigation('from Registration to Pharmacy', { language: 'en' });
    expect(regToPharm.routePlan.arrival.turn).toBeNull();
    expect(buildSpokenText(regToPharm)).not.toMatch(/turn left|turn right/i);

    // Emergency from Blood Lab
    const urgentFromLab = resolveNavigation('chest pain urgent help', {
      language: 'en',
      startingLocationId: 'blood-lab'
    });
    expect(urgentFromLab.status).toBe('emergency');
    expect(urgentFromLab.startingLocation.id).toBe('blood-lab');
    expect(buildSpokenText(urgentFromLab)).toMatch(/Emergency Corridor/i);
  });

  it('resolves all language-specific "Try asking" example queries in EN, TE, and HI', () => {
    const cases = [
      ['Where is Pharmacy?', 'en', 'found', 'main-reception', 'pharmacy'],
      ['Blood Lab to Pharmacy', 'en', 'found', 'blood-lab', 'pharmacy'],
      ['Where is Cardiology?', 'en', 'found', 'main-reception', 'cardiology'],
      ['Where is X-ray?', 'en', 'found', 'main-reception', 'x-ray'],
      ['Urgent help', 'en', 'emergency', 'main-reception', 'emergency'],
      ['ఫార్మసీ ఎక్కడ ఉంది?', 'te', 'found', 'main-reception', 'pharmacy'],
      ['బ్లడ్ ల్యాబ్ నుంచి ఫార్మసీకి ఎలా వెళ్లాలి?', 'te', 'found', 'blood-lab', 'pharmacy'],
      ['సిటీ స్కాన్ ఎక్కడ ఉంది?', 'te', 'found', 'main-reception', 'ct-scan'],
      ['ఎక్స్-రే ఎక్కడ ఉంది?', 'te', 'found', 'main-reception', 'x-ray'],
      ['వెంటనే సహాయం', 'te', 'emergency', 'main-reception', 'emergency'],
      ['फार्मेसी कहाँ है?', 'hi', 'found', 'main-reception', 'pharmacy'],
      ['ब्लड लैब से फार्मेसी कैसे जाएँ?', 'hi', 'found', 'blood-lab', 'pharmacy'],
      ['सीटी स्कैन कहाँ है?', 'hi', 'found', 'main-reception', 'ct-scan'],
      ['एक्स-रे कहाँ है?', 'hi', 'found', 'main-reception', 'x-ray'],
      ['तुरंत मदद', 'hi', 'emergency', 'main-reception', 'emergency']
    ];

    for (const [query, lang, expectedStatus, expectedStart, expectedDest] of cases) {
      const res = resolveNavigation(query, { language: lang });
      expect(res.status).toBe(expectedStatus);
      expect(res.startingLocation.id).toBe(expectedStart);
      expect(res.destination.id).toBe(expectedDest);
      expect(res.steps.length).toBeGreaterThan(0);
    }
  });
});
