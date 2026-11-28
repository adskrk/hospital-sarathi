import { describe, expect, it } from 'vitest';
import directory from '../../data/hospitalDirectory.json' with { type: 'json' };
import {
  getDestinationById,
  getDirectoryByFloor,
  resolveNavigation
} from '../navigationEngine.js';

describe('Hospital Sarathi — Data Integrity & Directory', () => {
  it('contains exactly 18 destinations across 4 floors', () => {
    expect(directory.floors).toHaveLength(4);
    expect(directory.destinations).toHaveLength(18);

    const floors = getDirectoryByFloor('en');
    expect(floors.map((f) => f.destinations.length)).toEqual([4, 5, 5, 4]);
  });

  it('marks New Age Hospitals as fictional demonstration data starting at Main Reception', () => {
    expect(directory.metadata.hospitalName).toBe('New Age Hospitals');
    expect(directory.metadata.startingLocation).toBe('Main Reception');
    expect(directory.metadata.isFictionalDemo).toBe(true);
  });
});

describe('All 18 Destinations — Direct & Policy Resolution', () => {
  const publicDestinations = [
    ['registration', 'ground', 'Counter 1'],
    ['pharmacy', 'ground', 'Counter 2'],
    ['general-enquiry', 'ground', 'Counter 3'],
    ['blood-lab', 'first', 'Room 105'],
    ['x-ray', 'first', 'Room 106'],
    ['ct-scan', 'first', 'Room 107'],
    ['mri-scan', 'first', 'Room 108'],
    ['ultrasound', 'first', 'Room 109'],
    ['cardiology', 'second', 'Room 201'],
    ['general-medicine', 'second', 'Room 202'],
    ['orthopaedics', 'second', 'Room 203'],
    ['paediatrics', 'second', 'Room 204'],
    ['neurology', 'second', 'Room 205']
  ];

  it.each(publicDestinations)(
    'resolves public destination %s on %s floor (%s) with step-by-step directions',
    (id, expectedFloor, expectedRoom) => {
      const dest = directory.destinations.find((d) => d.id === id);
      const result = resolveNavigation(dest.name.en, { language: 'en' });

      expect(result.status).toBe('found');
      expect(result.destination.id).toBe(id);
      expect(result.destination.floor).toBe(expectedFloor);
      expect(result.destination.roomOrCounter).toBe(expectedRoom);
      expect(result.steps.length).toBeGreaterThanOrEqual(3);
      expect(result.isUrgentEmergency).toBe(false);
    }
  );

  it('resolves Emergency Department via ordinary wayfinding query', () => {
    const result = resolveNavigation('Where is the Emergency Department?', { language: 'en' });
    expect(result.status).toBe('found');
    expect(result.isUrgentEmergency).toBe(false);
    expect(result.destination.id).toBe('emergency');
    expect(result.destination.floor).toBe('ground');
    expect(result.destination.roomOrCounter).toBe('Room E01');
    expect(result.steps.length).toBeGreaterThanOrEqual(3);
  });

  it('resolves Emergency Room E01 as ordinary navigation', () => {
    const result = resolveNavigation('Emergency Room E01', { language: 'en' });
    expect(result.status).toBe('found');
    expect(result.isUrgentEmergency).toBe(false);
    expect(result.destination.id).toBe('emergency');
  });

  it.each([
    ['General Ward', 'general-ward', 'Room 301'],
    ['Private Ward', 'private-ward', 'Room 302'],
    ['ICU', 'icu', 'Room 303']
  ])(
    'provides staff-assisted visitor guidance (never unrestricted access) for %s',
    (query, expectedId, expectedRoom) => {
      const result = resolveNavigation(query, { language: 'en' });
      expect(result.status).toBe('staff_assisted');
      expect(result.requiresStaffAssistance).toBe(true);
      expect(result.destination.id).toBe(expectedId);
      expect(result.destination.floor).toBe('third');
      expect(result.destination.roomOrCounter).toBe(expectedRoom);
      expect(result.notice).toMatch(/staff-assisted/i);
      expect(result.notice).toMatch(/unrestricted entry is not permitted/i);
      expect(result.steps.length).toBeGreaterThan(0);
    }
  );

  it('refuses visitor route steps for restricted Operation Theatre', () => {
    for (const query of ['Operation Theatre', 'Where is OT?', 'Room 304']) {
      const result = resolveNavigation(query, { language: 'en' });
      expect(result.status).toBe('restricted');
      expect(result.destination.id).toBe('operation-theatre');
      expect(result.destination.floor).toBe('third');
      expect(result.steps).toEqual([]);
      expect(result.notice).toMatch(/restricted/i);
    }
  });
});

describe('Emergency Intent Fast-Path vs Ordinary Mentions', () => {
  it.each([
    'chest pain',
    'my father is bleeding heavily',
    'someone fainted near the gate',
    'I need emergency help right now',
    'urgent medical emergency'
  ])('triggers emergency fast-path for urgent query: "%s"', (query) => {
    const result = resolveNavigation(query, { language: 'en' });
    expect(result.status).toBe('emergency');
    expect(result.isUrgentEmergency).toBe(true);
    expect(result.destination.id).toBe('emergency');
    expect(result.steps.length).toBeGreaterThanOrEqual(3);
  });

  it('does not trigger urgent fast-path for ordinary Telugu/Hindi Emergency Department location queries', () => {
    const teResult = resolveNavigation('ఎమర్జెన్సీ విభాగం ఎక్కడ ఉంది?', { language: 'te' });
    expect(teResult.status).toBe('found');
    expect(teResult.isUrgentEmergency).toBe(false);
    expect(teResult.destination.id).toBe('emergency');

    const hiResult = resolveNavigation('इमरजेंसी विभाग कहाँ है?', { language: 'hi' });
    expect(hiResult.status).toBe('found');
    expect(hiResult.isUrgentEmergency).toBe(false);
    expect(hiResult.destination.id).toBe('emergency');
  });

  it('triggers emergency fast-path for urgent Telugu and Hindi queries', () => {
    const teUrgent = resolveNavigation('ఛాతీ నొప్పిగా ఉంది వెంటనే సహాయం కావాలి', { language: 'te' });
    expect(teUrgent.status).toBe('emergency');
    expect(teUrgent.isUrgentEmergency).toBe(true);

    const hiUrgent = resolveNavigation('सीने में दर्द है तुरंत मदद चाहिए', { language: 'hi' });
    expect(hiUrgent.status).toBe('emergency');
    expect(hiUrgent.isUrgentEmergency).toBe(true);
  });
});

describe('Multilingual & Mixed-Language Queries (English, Telugu, Hindi)', () => {
  it('handles Telugu native-script queries across floors and policies', () => {
    expect(resolveNavigation('ఫార్మసీ ఎక్కడ ఉంది', { language: 'te' }).destination.id).toBe('pharmacy');
    expect(resolveNavigation('రక్త పరీక్ష ఎక్కడ చేస్తారు', { language: 'te' }).destination.id).toBe('blood-lab');
    expect(resolveNavigation('కార్డియాలజీ గది ఎక్కడ', { language: 'te' }).destination.id).toBe('cardiology');
    expect(resolveNavigation('ఐసియు ఎక్కడ ఉంది', { language: 'te' }).status).toBe('staff_assisted');
    expect(resolveNavigation('ఆపరేషన్ థియేటర్', { language: 'te' }).steps).toEqual([]);
  });

  it('handles Hindi native-script queries across floors and policies', () => {
    expect(resolveNavigation('दवा की दुकान कहाँ है', { language: 'hi' }).destination.id).toBe('pharmacy');
    expect(resolveNavigation('खून की जांच कहाँ होगी', { language: 'hi' }).destination.id).toBe('blood-lab');
    expect(resolveNavigation('हड्डी के डॉक्टर का कमरा', { language: 'hi' }).destination.id).toBe('orthopaedics');
    expect(resolveNavigation('आईसीयू कहाँ है', { language: 'hi' }).status).toBe('staff_assisted');
    expect(resolveNavigation('ऑपरेशन थिएटर', { language: 'hi' }).steps).toEqual([]);
  });

  it('handles mixed-language and Romanized queries', () => {
    expect(resolveNavigation('CT scan ekkada undi', { language: 'te' }).destination.id).toBe('ct-scan');
    expect(resolveNavigation('cardiology kahan hai', { language: 'hi' }).destination.id).toBe('cardiology');
    expect(resolveNavigation('dawai counter', { language: 'hi' }).destination.id).toBe('pharmacy');
    expect(resolveNavigation('mandula shop', { language: 'te' }).destination.id).toBe('pharmacy');
    expect(resolveNavigation('bacchon ka doctor', { language: 'hi' }).destination.id).toBe('paediatrics');
    expect(resolveNavigation('pillala doctor room', { language: 'te' }).destination.id).toBe('paediatrics');
  });

  it('resolves Telugu, English, and Hindi Blood Laboratory queries including "బ్లడ్ టెస్ట్ కోసం ఎక్కడికి వెళ్లాలి"', () => {
    const exactBugQuery = resolveNavigation('బ్లడ్ టెస్ట్ కోసం ఎక్కడికి వెళ్లాలి', { language: 'te' });
    expect(exactBugQuery.status).toBe('found');
    expect(exactBugQuery.destination.id).toBe('blood-lab');
    expect(exactBugQuery.destination.floor).toBe('first');
    expect(exactBugQuery.destination.roomOrCounter).toBe('Room 105');

    for (const [query, lang] of [
      ['బ్లడ్ టెస్టులు', 'te'],
      ['రక్త పరీక్షల కోసం', 'te'],
      ['Where is the blood sample test?', 'en'],
      ['blood test centre', 'en'],
      ['blood collection', 'en'],
      ['ब्लड टेस्ट कहाँ है?', 'hi'],
      ['रक्त परीक्षण', 'hi'],
      ['khoon ki jaanch', 'hi']
    ]) {
      const res = resolveNavigation(query, { language: lang });
      expect(res.status).toBe('found');
      expect(res.destination.id).toBe('blood-lab');
      expect(res.destination.roomOrCounter).toBe('Room 105');
    }
  });
});

describe('Ambiguous, Unknown, and Unrelated Queries', () => {
  it('does not auto-resolve generic test queries like "test centre" or "పరీక్ష ఎక్కడ" to Blood Laboratory', () => {
    for (const [query, lang] of [
      ['test centre', 'en'],
      ['పరీక్ష ఎక్కడ', 'te']
    ]) {
      const result = resolveNavigation(query, { language: lang });
      expect(result.status).toBe('clarification_needed');
      expect(result.destination).toBeNull();
      expect(result.steps).toEqual([]);
      expect(result.options.length).toBeGreaterThan(1);
    }
  });
  it('asks for clarification on generic scan centre queries', () => {
    for (const query of ['scan centre', 'Where is the scan center?', 'స్కాన్ సెంటర్', 'स्कैन सेंटर']) {
      const result = resolveNavigation(query, { language: 'en' });
      expect(result.status).toBe('clarification_needed');
      expect(result.steps).toEqual([]);
      const optionIds = result.options.map((o) => o.id);
      expect(optionIds).toEqual(['ct-scan', 'mri-scan', 'ultrasound', 'x-ray']);
    }
  });

  it('asks for clarification on generic ward queries', () => {
    const result = resolveNavigation('Where is the ward?', { language: 'en' });
    expect(result.status).toBe('clarification_needed');
    expect(result.options.map((o) => o.id)).toEqual(['general-ward', 'private-ward']);
  });

  it('never invents directions for unknown destinations and directs to General Enquiry', () => {
    for (const query of ['Where is the cafeteria?', 'parking lot', 'helipad', 'dental clinic']) {
      const result = resolveNavigation(query, { language: 'en' });
      expect(result.status).toBe('unknown');
      expect(result.steps).toEqual([]);
      expect(result.destination).toBeNull();
      expect(result.fallbackDestination.id).toBe('general-enquiry');
    }
  });

  it('does not accidentally match destinations from unrelated words containing short substrings', () => {
    for (const query of [
      'I am staying at a hotel nearby',
      'Tell me a fact about the building',
      'Good morning',
      'Where is the exit?'
    ]) {
      const result = resolveNavigation(query, { language: 'en' });
      expect(result.status).toBe('unknown');
      expect(result.destination).toBeNull();
    }
  });

  it('handles empty or whitespace-only queries gracefully', () => {
    const result = resolveNavigation('   ', { language: 'en' });
    expect(result.status).toBe('empty');
    expect(result.steps).toEqual([]);
  });

  it('supports direct lookup via getDestinationById', () => {
    const ot = getDestinationById('operation-theatre', 'en');
    expect(ot.status).toBe('restricted');
    expect(ot.steps).toEqual([]);
    expect(getDestinationById('non-existent', 'en')).toBeNull();
  });
});
