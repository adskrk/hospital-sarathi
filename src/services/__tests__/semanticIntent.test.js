import { describe, expect, it, vi } from 'vitest';
import { resolveSemantic, classifySemantic } from '../semanticIntent.js';
import { processNavigationQuery } from '../assistantCoordinator.js';
import { resolveSemanticDecision } from '../navigationEngine.js';

const okFetch = (body) => vi.fn(async () => ({ ok: true, json: async () => body }));
const silentWin = { speechSynthesis: undefined };

describe('semantic fallback client + decision mapping', () => {
  it('routes a confident decision through the existing graph engine', async () => {
    const fetchImpl = okFetch({ decision: 'route', destinationId: 'orthopaedics' });
    const result = await resolveSemantic('मेरा हाथ फ्रैक्चर हुआ कहा जा', 'hi', 'main-reception', { fetchImpl });
    expect(result.status).toBe('found');
    expect(result.destination.id).toBe('orthopaedics');
    expect(result.matchedBy).toBe('semantic');
    expect(result.steps.length).toBeGreaterThan(0); // BFS route, not model output
    expect(fetchImpl.mock.calls[0][0]).toBe('/api/intent/classify');
  });

  it('turns a "clarify" decision into the normal clarification card (real ids only)', async () => {
    const result = await resolveSemantic('x', 'en', 'main-reception', {
      fetchImpl: okFetch({ decision: 'clarify', candidates: ['paediatrics', 'general-medicine', 'not-a-place'] })
    });
    expect(result.status).toBe('clarification_needed');
    expect(result.options.map((o) => o.id).sort()).toEqual(['general-medicine', 'paediatrics']);
  });

  it.each([
    [{ decision: 'unknown', reason: 'reject' }],
    [{ decision: 'unavailable' }],
    [{ decision: 'route', destinationId: 'invented-clinic' }],
    [{ decision: 'route', destinationId: 'emergency' }],
    [{ decision: 'route', destinationId: 'operation-theatre' }],
    [{ decision: 'clarify', candidates: ['emergency', 'operation-theatre'] }],
    [{ decision: 'clarify', candidates: ['cardiology'] }],
    [null],
    ['garbage']
  ])('never produces a result from %j', (decision) => {
    expect(resolveSemanticDecision(decision, { language: 'en' })).toBeNull();
  });

  it('fails soft: network error, HTTP error, timeout and missing fetch all return null', async () => {
    const boom = vi.fn(async () => {
      throw new Error('offline');
    });
    expect(await resolveSemantic('q', 'en', 'main-reception', { fetchImpl: boom })).toBeNull();
    const http500 = vi.fn(async () => ({ ok: false, status: 500 }));
    expect(await resolveSemantic('q', 'en', 'main-reception', { fetchImpl: http500 })).toBeNull();
    const hang = vi.fn(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(new Error('aborted')));
        })
    );
    const started = Date.now();
    expect(await classifySemantic('q', 'en', { fetchImpl: hang, timeoutMs: 50 })).toBeNull();
    expect(Date.now() - started).toBeLessThan(1000);
    expect(await resolveSemantic('q', 'en', 'main-reception')).toBeNull(); // node: no window.fetch
  });
});

describe('semantic fallback is consulted only after deterministic layers say unknown', () => {
  const run = (query, semanticFallback, language = 'en') =>
    processNavigationQuery({ query, language, semanticFallback }, silentWin);

  it('is used for an unknown query', async () => {
    const fallback = vi.fn(async (q, lang, start) =>
      resolveSemanticDecision({ decision: 'route', destinationId: 'neurology' }, { language: lang, startingLocationId: start })
    );
    const outcome = await run('my head feels like it is splitting open every morning', fallback);
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(outcome.result.destination.id).toBe('neurology');
  });

  it.each([
    'Where is Pharmacy?',
    'heart doctor',
    'I have a heart-related problem. Where should I go?',
    'My hand was broken. Where should I reach?',
    'scan centre',
    'Take me to Operation Theatre',
    'My father has severe chest pain, where should I go?',
    'Where is the ICU?'
  ])('does NOT consult it for "%s" (alias / cue / policy decides)', async (query) => {
    const fallback = vi.fn(async () => resolveSemanticDecision({ decision: 'route', destinationId: 'x-ray' }));
    const outcome = await run(query, fallback);
    expect(fallback).not.toHaveBeenCalled();
    expect(outcome.result.destination?.id ?? outcome.result.options?.[0]?.id).not.toBe('x-ray');
  });

  it('emergency and restricted outcomes can never be replaced by a semantic answer', async () => {
    const hostile = vi.fn(async () => resolveSemanticDecision({ decision: 'route', destinationId: 'pharmacy' }));
    const emergency = await run('urgent help heart attack', hostile);
    expect(emergency.result.status).toBe('emergency');
    const restricted = await run('operation theatre', hostile);
    expect(restricted.result.status).toBe('restricted');
    expect(hostile).not.toHaveBeenCalled();
  });

  it('keeps the original unknown result when the service has no confident answer or fails', async () => {
    const none = vi.fn(async () => null);
    const outcome = await run('blorp zibble quux', none);
    expect(none).toHaveBeenCalled();
    expect(outcome.result.status).toBe('unknown');
    expect(outcome.result.fallbackDestination.id).toBe('general-enquiry');
  });
});
