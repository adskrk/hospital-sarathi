import { describe, expect, it } from 'vitest';
import { resolveNavigation } from '../navigationEngine.js';

describe('Specific Scan Modalities — Must Resolve Directly (No Generic Scan Ambiguity)', () => {
  it.each([
    'సిటీ స్కాన్ ఎక్కడ చేయించుకోవాలి',
    'సిటీ స్కాన్ ఎక్కడ ఉంది',
    'CT స్కాన్ ఎక్కడ ఉంది',
    'సీటీ స్కాన్ ఎక్కడ ఉంది',
    'Where is the CT scan?'
  ])('resolves CT Scan directly for: %s', (query) => {
    const res = resolveNavigation(query, { language: 'te' });
    expect(res.status).toBe('found');
    expect(res.destination.id).toBe('ct-scan');
    expect(res.destination.floor).toBe('first');
    expect(res.destination.roomOrCounter).toBe('Room 107');
  });

  it.each([
    'MRI స్కాన్ ఎక్కడ ఉంది',
    'ఎంఆర్ఐ ఎక్కడ ఉంది',
    'ఎం ఆర్ ఐ స్కాన్ ఎక్కడ ఉంది',
    'Where is the MRI scan?'
  ])('resolves MRI Scan directly for: %s', (query) => {
    const res = resolveNavigation(query, { language: 'te' });
    expect(res.status).toBe('found');
    expect(res.destination.id).toBe('mri-scan');
    expect(res.destination.floor).toBe('first');
    expect(res.destination.roomOrCounter).toBe('Room 108');
  });

  it.each([
    'ఎక్సరే ఎక్కడ ఉంది',
    'ఎక్స్ రే ఎక్కడ ఉంది',
    'X-ray ఎక్కడ ఉంది',
    'Where is the X-ray?'
  ])('resolves X-ray directly for: %s', (query) => {
    const res = resolveNavigation(query, { language: 'te' });
    expect(res.status).toBe('found');
    expect(res.destination.id).toBe('x-ray');
    expect(res.destination.floor).toBe('first');
    expect(res.destination.roomOrCounter).toBe('Room 106');
  });

  it.each([
    'అల్ట్రాసౌండ్ ఎక్కడ ఉంది',
    'అల్ట్రాసౌండ్ స్కాన్ ఎక్కడ ఉంది',
    'Where is the ultrasound?'
  ])('resolves Ultrasound directly for: %s', (query) => {
    const res = resolveNavigation(query, { language: 'te' });
    expect(res.status).toBe('found');
    expect(res.destination.id).toBe('ultrasound');
    expect(res.destination.floor).toBe('first');
    expect(res.destination.roomOrCounter).toBe('Room 109');
  });
});

describe('Generic Scan & Generic Doctor Queries — Must Ask for Clarification', () => {
  it.each([
    'స్కాన్ ఎక్కడ ఉంది',
    'scan centre',
    'scan centre ఎక్కడ ఉంది',
    'నాకు స్కాన్ చేయించుకోవాలి'
  ])('asks for clarification on generic scan query: %s', (query) => {
    const res = resolveNavigation(query, { language: 'te' });
    expect(res.status).toBe('clarification_needed');
    expect(res.destination).toBeNull();
    expect(res.steps).toEqual([]);
    expect(res.options.map((o) => o.id)).toEqual(['ct-scan', 'mri-scan', 'ultrasound', 'x-ray']);
  });

  it.each([
    ['డాక్టర్ ఎక్కడ ఉంటారు', 'te'],
    ['వైద్యుడు ఎక్కడ', 'te'],
    ['Which doctor should I see?', 'en'],
    ['डॉक्टर कहाँ मिलेंगे', 'hi']
  ])('asks for clarification on generic doctor query without picking Neurology arbitrarily: %s', (query, lang) => {
    const res = resolveNavigation(query, { language: lang });
    expect(res.status).toBe('clarification_needed');
    expect(res.destination).toBeNull();
    expect(res.options.map((o) => o.id)).toContain('neurology');
    expect(res.options.map((o) => o.id)).toContain('paediatrics');
  });
});

describe('Telugu Specialist & Diagnostic Failures Fixed (Neurology, Paediatrics, Hindi/English Equivalents)', () => {
  it.each([
    'న్యూరాలజిస్ట్ ఎక్కడ ఉంటాడు',
    'న్యూరాలజీ ఎక్కడ ఉంది',
    'నరాల వైద్యుడు ఎక్కడ ఉంటారు',
    'నరాల డాక్టర్ ఎక్కడ ఉన్నారు',
    'Where is the neurologist?',
    'न्यूरोलॉजी कहाँ है'
  ])('resolves Neurology (Room 205, Second Floor) for: %s', (query) => {
    const res = resolveNavigation(query, { language: 'te' });
    expect(res.status).toBe('found');
    expect(res.destination.id).toBe('neurology');
    expect(res.destination.floor).toBe('second');
    expect(res.destination.roomOrCounter).toBe('Room 205');
  });

  it.each([
    'పిల్లల వైద్యులు ఎక్కడ ఉంటారు',
    'పిల్లల డాక్టర్ ఎక్కడ ఉంటారు',
    'పీడియాట్రిక్స్ ఎక్కడ ఉంటారు',
    'Where is Paediatrics?',
    'बच्चों के डॉक्टर कहाँ हैं'
  ])('resolves Paediatrics (Room 204, Second Floor) for: %s', (query) => {
    const res = resolveNavigation(query, { language: 'te' });
    expect(res.status).toBe('found');
    expect(res.destination.id).toBe('paediatrics');
    expect(res.destination.floor).toBe('second');
    expect(res.destination.roomOrCounter).toBe('Room 204');
  });
});

describe('Preserved Existing Functionality & Safety Policies', () => {
  it('preserves Blood Laboratory, Pharmacy, ICU staff-assisted, and Operation Theatre restricted policies', () => {
    const blood = resolveNavigation('బ్లడ్ టెస్ట్ కోసం ఎక్కడికి వెళ్లాలి', { language: 'te' });
    expect(blood.status).toBe('found');
    expect(blood.destination.id).toBe('blood-lab');
    expect(blood.destination.roomOrCounter).toBe('Room 105');

    const pharmacy = resolveNavigation('మందుల షాప్ ఎక్కడుంది', { language: 'te' });
    expect(pharmacy.status).toBe('found');
    expect(pharmacy.destination.id).toBe('pharmacy');
    expect(pharmacy.destination.roomOrCounter).toBe('Counter 2');

    const icu = resolveNavigation('ఐసీయూ కి ఎలా వెళ్లాలి', { language: 'te' });
    expect(icu.status).toBe('staff_assisted');
    expect(icu.requiresStaffAssistance).toBe(true);

    const icuSpaced = resolveNavigation('ఐ సీ యు కి ఎలా వెళ్ళాలి?', { language: 'te' });
    expect(icuSpaced.status).toBe('staff_assisted');
    expect(icuSpaced.destination.id).toBe('icu');
    expect(icuSpaced.requiresStaffAssistance).toBe(true);

    const icuHiShort = resolveNavigation('आइसीयू को रास्ता क्या है?', { language: 'hi' });
    expect(icuHiShort.status).toBe('staff_assisted');
    expect(icuHiShort.destination.id).toBe('icu');
    expect(icuHiShort.requiresStaffAssistance).toBe(true);

    const ot = resolveNavigation('ఆపరేషన్ థియేటర్ ఎక్కడ ఉంది', { language: 'te' });
    expect(ot.status).toBe('restricted');
    expect(ot.steps).toEqual([]);
  });
});
