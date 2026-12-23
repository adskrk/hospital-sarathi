import { describe, expect, it } from 'vitest';
import {
  VISIT_TTL_MS, addStop, completeCurrent, createSession, currentStop, describeSession, isComplete, isExpired,
  nextStop, parseVisitCommand, parseVisitPlan, skipCurrent, splitStops
} from '../visitSession.js';

const ids = (plan) => plan.stops.map((s) => s.id);

describe('splitStops', () => {
  it('splits on ordered connectors only', () => {
    expect(splitStops('cardiology then blood test and then pharmacy')).toEqual(['cardiology', 'blood test', 'pharmacy']);
    expect(splitStops('నేను కార్డియాలజీ తర్వాత ఫార్మసీ')).toHaveLength(2);
    expect(splitStops('कार्डियोलॉजी फिर फार्मेसी')).toHaveLength(2);
  });
  it('does not split plain "and" / "after" / words that merely contain a connector', () => {
    expect(splitStops('cardiology and pharmacy')).toHaveLength(1);
    expect(splitStops('pharmacy after lunch')).toHaveLength(1);
    expect(splitStops('Where is the nextdoor clinic')).toHaveLength(1);
  });
});

describe('parseVisitPlan', () => {
  it('builds an ordered plan in the spoken order', () => {
    const plan = parseVisitPlan('Cardiology then blood test then pharmacy', { language: 'en' });
    expect(plan.status).toBe('plan');
    expect(ids(plan)).toEqual(['cardiology', 'blood-lab', 'pharmacy']);
  });
  it('works for Telugu and Hindi connectors', () => {
    expect(ids(parseVisitPlan('కార్డియాలజీ తర్వాత ఫార్మసీ', { language: 'te' }))).toEqual(['cardiology', 'pharmacy']);
    expect(ids(parseVisitPlan('कार्डियोलॉजी फिर फार्मेसी', { language: 'hi' }))).toEqual(['cardiology', 'pharmacy']);
  });
  it('returns null for a single destination (normal flow handles it)', () => {
    expect(parseVisitPlan('Where is Cardiology?')).toBeNull();
    expect(parseVisitPlan('cardiology then cardiology')).toBeNull();
  });
  it('never guesses: an unclear segment blocks the plan', () => {
    const r = parseVisitPlan('cardiology then blorp zibble', { language: 'en' });
    expect(r).toMatchObject({ status: 'blocked', reason: 'unclear' });
  });
  it('never folds emergency or restricted places into a plan', () => {
    expect(parseVisitPlan('cardiology then operation theatre', { language: 'en' })).toMatchObject({ status: 'blocked', reason: 'restricted' });
    expect(parseVisitPlan('pharmacy then I have chest pain', { language: 'en' })).toMatchObject({ status: 'blocked', reason: 'emergency' });
  });
});

describe('session state machine', () => {
  const t0 = 1_000_000;
  const stops = [{ id: 'cardiology', name: 'Cardiology' }, { id: 'blood-lab', name: 'Blood Lab' }, { id: 'pharmacy', name: 'Pharmacy' }];

  it('starts with the first stop current and advances in order', () => {
    let s = createSession(stops, t0);
    expect(currentStop(s).id).toBe('cardiology');
    expect(nextStop(s).id).toBe('blood-lab');
    s = completeCurrent(s, t0 + 1);
    expect(currentStop(s).id).toBe('blood-lab');
    expect(s.lastDestinationId).toBe('cardiology');
    s = skipCurrent(s, t0 + 2);
    expect(s.stops.map((x) => x.status)).toEqual(['done', 'skipped', 'current']);
    s = completeCurrent(s, t0 + 3);
    expect(isComplete(s)).toBe(true);
    expect(completeCurrent(s, t0 + 4)).toBe(s); // no-op when finished
  });

  it('is immutable', () => {
    const s = createSession(stops, t0);
    completeCurrent(s, t0 + 1);
    expect(currentStop(s).id).toBe('cardiology');
  });

  it('expires after the TTL so stale context cannot steer a later visit', () => {
    const s = createSession(stops, t0);
    expect(isExpired(s, t0 + VISIT_TTL_MS - 1)).toBe(false);
    expect(isExpired(s, t0 + VISIT_TTL_MS + 1)).toBe(true);
    expect(isExpired(null)).toBe(true);
  });

  it('adds a next-step stop without duplicating pending ones', () => {
    let s = createSession([stops[0]], t0);
    s = addStop(s, stops[1], t0 + 1);
    s = addStop(s, stops[1], t0 + 2);
    expect(s.stops).toHaveLength(2);
    s = completeCurrent(completeCurrent(s, t0 + 3), t0 + 4);
    s = addStop(s, stops[2], t0 + 5); // finished plan: new stop becomes current
    expect(currentStop(s).id).toBe('pharmacy');
  });

  it('describes the session in all three languages', () => {
    const s = completeCurrent(createSession(stops, t0), t0 + 1);
    expect(describeSession(s, 'en')).toMatch(/Now: Blood Lab\. 1 of 3 done\. Next: Pharmacy/);
    expect(describeSession(s, 'te')).toContain('Blood Lab');
    expect(describeSession(s, 'hi')).toContain('Blood Lab');
  });
});

describe('parseVisitCommand', () => {
  it.each([
    ['done', 'next'], ['Next stop', 'next'], ['हो गया', 'next'], ['పూర్తయింది', 'next'],
    ['skip', 'skip'], ['repeat that', 'repeat'], ['where am I?', 'where'], ['cancel plan', 'cancel'], ['प्लान रद्द', 'cancel']
  ])('"%s" -> %s', (text, cmd) => expect(parseVisitCommand(text)).toBe(cmd));

  it('only matches the whole utterance, never a destination query', () => {
    for (const q of ['Where is the pharmacy next to cardiology', 'I am done with lunch where is x-ray', 'next to reception', '']) {
      expect(parseVisitCommand(q)).toBeNull();
    }
  });
});
