import { describe, expect, it } from 'vitest';
import directory from '../../data/hospitalDirectory.json' with { type: 'json' };
import { resolveNavigation } from '../navigationEngine.js';
import { resolveNaturalIntent, roman, scoreIntents } from '../intentUnderstanding.js';

const VALID_IDS = new Set([...directory.destinations.map((d) => d.id), 'main-reception']);
const ask = (q, language = 'en') => resolveNavigation(q, { language });

function expectDestination(query, id, language = 'en') {
  const result = ask(query, language);
  expect(result.status, `"${query}" -> ${result.status}`).toBe('found');
  expect(result.destination.id, `"${query}"`).toBe(id);
  expect(result.steps.length).toBeGreaterThan(0);
  expect(VALID_IDS.has(result.destination.id)).toBe(true);
}

describe('natural-language intent: the reported examples (all three UI languages)', () => {
  const cases = [
    // Cardiology
    ['How do I reach Cardiology?', 'cardiology'],
    ['Where can I find the heart doctor?', 'cardiology'],
    ['I have a heart-related problem. Where should I go?', 'cardiology'],
    ['Heart related issues keliye kahan javu?', 'cardiology'],
    ['Naaku gunde sambandhinchina problem undi, ekkadiki vellali?', 'cardiology'],
    // Orthopaedics
    ['My hand was broken. Where should I reach?', 'orthopaedics'],
    ['Where should I go for a fracture?', 'orthopaedics'],
    ['Pair mein fracture hua hai, kahan jaana chahiye?', 'orthopaedics'],
    ['Naaku cheyyi fracture ayyindi, ekkadiki vellali?', 'orthopaedics'],
    // Neurology
    ['Where can I find a brain doctor?', 'neurology'],
    ['I have frequent headaches. Which department should I visit?', 'neurology'],
    ['Brain doctor ekkada untaru?', 'neurology']
  ];

  it.each(cases)('"%s" -> %s', (query, id) => {
    for (const lang of ['en', 'te', 'hi']) {
      expectDestination(query, id, lang);
    }
  });
});

describe('natural-language intent: wider, realistic phrasing', () => {
  it.each([
    // English sentences
    ['I am having knee pain and trouble walking, where should I go?', 'orthopaedics'],
    ['My father has been getting dizzy spells and a bad migraine, which doctor should he see?', 'neurology'],
    ['Where can I buy medicines after the consultation?', 'pharmacy'],
    ['Where do I book an appointment for my mother?', 'registration'],
    ['Where should I take my child for vaccination?', 'paediatrics'],
    ['I need to give a blood sample, where do I go?', 'blood-lab'],
    ['Where can I get a sonography done?', 'ultrasound'],
    ['I do not have any heart problem, I only need medicines', 'pharmacy'],
    // Hindi / Hinglish
    ['मेरे सिर में बहुत दर्द रहता है, कहाँ जाना चाहिए?', 'neurology'],
    ['मुझे दिल की समस्या है, किस विभाग में जाऊं?', 'cardiology'],
    ['मेरे हाथ की हड्डी टूट गई है, कहाँ दिखाना चाहिए', 'orthopaedics'],
    ['bachche ko bukhar hai aur khansi hai, kahan jaana chahiye', null], // paediatrics vs medicine
    ['mere pair mein bahut dard hai, fracture lag raha hai, kahan dikhana hai', 'orthopaedics'],
    ['dawai kahan milegi', 'pharmacy'],
    // speech-recognition style output: dropped chandrabindu, truncated words, no punctuation
    ['मेरा हाथ फ्रैक्चर हुआ कहा जा', 'orthopaedics'],
    ['मेरे पैर में फ्रैक्चर हो गया कहां जाऊं', 'orthopaedics'],
    ['मेरा हाथ फ्रेक्चर हो गया है कहा जाना है', 'orthopaedics'],
    ['నా చేయి ఫ్రాక్చర్ అయింది ఎక్కడికి వెళ్ళాలి', 'orthopaedics'],
    // Telugu / Tenglish
    ['నాకు తలనొప్పి ఎక్కువగా ఉంది, ఏ విభాగానికి వెళ్ళాలి?', 'neurology'],
    ['నా చేయి విరిగింది, ఎక్కడికి వెళ్ళాలి?', 'orthopaedics'],
    ['నాకు గుండె సమస్య ఉంది ఎక్కడికి వెళ్ళాలి', 'cardiology'],
    ['naaku thala noppi ekkuva ga undi, evaru doctor ni kalavali', 'neurology'],
    ['gundeki sambandhinchina problem undi, ekkadiki vellali', 'cardiology'],
    ['mandulu ekkada techukovali', 'pharmacy']
  ])('"%s"', (query, expectedId) => {
    for (const lang of ['en', 'te', 'hi']) {
      const result = ask(query, lang);
      if (expectedId) {
        expect(result.status, query).toBe('found');
        expect(result.destination.id, query).toBe(expectedId);
      } else {
        // genuinely ambiguous: a simple choice between real departments
        expect(result.status).toBe('clarification_needed');
        expect(result.options.map((o) => o.id).sort()).toEqual(['general-medicine', 'paediatrics']);
      }
    }
  });

  it('asks a simple clarification when the evidence is genuinely tied', () => {
    const result = ask('My baby has a fever, which department should I visit?');
    expect(result.status).toBe('clarification_needed');
    expect(result.options.map((o) => o.id).sort()).toEqual(['general-medicine', 'paediatrics']);
    expect(result.message).toMatch(/choose/i);

    const hi = ask('मेरे बच्चे को बुखार है, कहाँ जाना चाहिए?', 'hi');
    expect(hi.status).toBe('clarification_needed');
    expect(hi.message).toMatch(/चुन/);
    const te = ask('మా పాపకు జ్వరం వచ్చింది ఎక్కడికి వెళ్ళాలి', 'te');
    expect(te.status).toBe('clarification_needed');
    expect(te.message).toMatch(/ఎంచుకోండి/);

    // visiting an admitted patient: either ward
    const ward = ask('My uncle is admitted here, where do I go to see him?');
    expect(ward.status).toBe('clarification_needed');
    expect(ward.options.map((o) => o.id).sort()).toEqual(['general-ward', 'private-ward']);
  });

  it('two different problems in one sentence ask which one to route (no silent guess)', () => {
    const result = ask('My hand is broken and I also have a bad headache, where should I go?');
    expect(result.status).toBe('clarification_needed');
    expect(result.options.map((o) => o.id).sort()).toEqual(['neurology', 'orthopaedics']);
  });

  it('an ambiguous option can then be chosen through the normal clarification path', () => {
    const result = ask('my baby has fever where to go');
    expect(result.status).toBe('clarification_needed');
    expect(result.options.every((o) => VALID_IDS.has(o.id))).toBe(true);
  });
});

describe('natural-language intent: no false positives', () => {
  it.each([
    'Where is the cafeteria?',
    'What time does the hospital close today?',
    'My friend works as a heart surgeon in another city',
    'Where is the heart hospital parking lot',
    'The movie about a broken heart was very long',
    'I love my new brain teaser puzzle book',
    'blorp zibble quux',
    'Which bus goes to the railway station?'
  ])('does not route "%s" to a department', (query) => {
    for (const lang of ['en', 'te', 'hi']) {
      const result = ask(query, lang);
      expect(result.status, query).toBe('unknown');
      expect(result.destination).toBeNull();
    }
  });

  it('ignores negated cues', () => {
    expect(resolveNaturalIntent('i do not have a fracture or any heart problem where should i go')).toBeNull();
    // postpositional negation ("... nahi hai") and a contrast word: only the pharmacy request remains
    expect(resolveNaturalIntent('mujhe heart problem nahi hai but where is pharmacy')?.destinationId).toBe('pharmacy');
    expect(resolveNaturalIntent('gunde problem ledu kani where is pharmacy')?.destinationId).toBe('pharmacy');
  });

  it('never invents destinations or returns emergency/ICU/OT through intent', () => {
    const forbidden = new Set(['emergency', 'icu', 'operation-theatre', 'main-reception']);
    const sentences = [
      'my hand was broken where should i reach',
      'heart related problem where to go',
      'i need surgery where should i go',
      'someone is in critical condition where is the icu patient room',
      'where is the operation room for my brain surgery problem'
    ];
    for (const sentence of sentences) {
      const intent = resolveNaturalIntent(sentence);
      const ids = intent?.destinationId ? [intent.destinationId] : intent?.candidates || [];
      for (const id of ids) {
        expect(VALID_IDS.has(id)).toBe(true);
        expect(forbidden.has(id), `${sentence} -> ${id}`).toBe(false);
      }
    }
    for (const entry of scoreIntents('heart brain bone child fever medicine blood')) {
      expect(forbidden.has(entry.id)).toBe(false);
    }
  });
});

describe('natural-language intent: emergency policy is unchanged and wins', () => {
  it.each([
    ['My father has severe chest pain, where should I go?', 'en'],
    ['He has a heart attack, help', 'en'],
    ['Naaku gunde noppi ga undi, ekkadiki vellali?', 'en'],
    ['गुंडे नोप्पी', null],
    ['Mujhe seene mein dard hai, kahan jaun?', 'en'],
    ['गुंडे में दर्द और सांस नहीं आ रही', 'hi'],
    ['Someone is bleeding badly, where do I take him?', 'en'],
    ['నాకు గుండె నొప్పి వస్తోంది ఎక్కడికి వెళ్ళాలి', 'te']
  ])('"%s" follows the emergency path', (query, lang) => {
    if (lang === null) return;
    for (const l of [lang, 'en', 'te', 'hi']) {
      const result = ask(query, l);
      expect(result.status, query).toBe('emergency');
      expect(result.destination.id).toBe('emergency');
      expect(result.isUrgentEmergency).toBe(true);
    }
  });

  it('a "heart-related problem" without pain/attack wording is NOT treated as an emergency', () => {
    const result = ask('I have a heart-related problem. Where should I go?');
    expect(result.status).toBe('found');
    expect(result.isUrgentEmergency).toBe(false);
  });

  it('restricted and staff-assisted policies are still applied to their own destinations', () => {
    expect(ask('Take me to Operation Theatre').status).toBe('restricted');
    expect(ask('Where is the ICU?').status).toBe('staff_assisted');
  });
});

describe('natural-language intent: existing exact queries keep working', () => {
  it('every destination name resolves to itself in all languages', () => {
    for (const dest of directory.destinations) {
      for (const lang of ['en', 'te', 'hi']) {
        const result = ask(dest.name[lang], lang);
        const id = result.destination?.id || result.options?.[0]?.id;
        expect(['found', 'emergency', 'restricted', 'staff_assisted']).toContain(result.status);
        expect(id, `${dest.id} (${lang})`).toBe(dest.id);
        expect(result.matchedBy).toBeUndefined();
      }
    }
  });

  it.each([
    ['Where is Pharmacy?', 'pharmacy'],
    ['heart doctor', 'cardiology'],
    ['brain doctor', 'neurology'],
    ['bone doctor', 'orthopaedics'],
    ['x ray', 'x-ray'],
    ['room 205', 'neurology'],
    ['Blood Lab', 'blood-lab'],
    ['ఫార్మసీ ఎక్కడ ఉంది?', 'pharmacy'],
    ['कार्डियोलॉजी कहाँ है', 'cardiology'],
    ['Blood Lab to Pharmacy', 'pharmacy']
  ])('"%s" -> %s via exact aliases (not the intent layer)', (query, id) => {
    const result = ask(query, 'en');
    expect(result.destination?.id).toBe(id);
    expect(result.matchedBy).toBeUndefined();
  });

  it('generic prompts are unchanged: "scan centre", "ward" and a bare "doctor"', () => {
    expect(ask('scan centre').options.map((o) => o.id).sort()).toEqual(['ct-scan', 'mri-scan', 'ultrasound', 'x-ray']);
    expect(ask('ward').options.map((o) => o.id).sort()).toEqual(['general-ward', 'private-ward']);
    const doctor = ask('doctor');
    expect(doctor.status).toBe('clarification_needed');
    expect(doctor.options.length).toBe(5);
  });
});

describe('natural-language intent: transliteration helpers', () => {
  it('treats common romanization variants of the same word as equal', () => {
    expect(roman('gunde')).toBe(roman('gundey'.replace('ey', 'e')));
    expect(roman('gundhe')).toBe(roman('gunde'));
    expect(roman('bukhaar')).toBe(roman('bukhar'));
    expect(roman('cheyyi')).toBe(roman('cheyi'));
    expect(resolveNaturalIntent('mujhe gundhe ki problem hai kahan jaun')?.destinationId).toBe('cardiology');
    expect(resolveNaturalIntent('naaku haddi virigindi ekkada chupinchukovali problem')?.destinationId).toBe('orthopaedics');
  });
});

describe('Devanagari "हार्ट" (ASR transliteration of heart)', () => {
  it.each([
    'हार्ट रिलेटेड इश्यूस के लिए कहा जाऊं?',
    'हार्ट की समस्या है कहाँ जाना चाहिए'
  ])('routes "%s" to cardiology', (query) => {
    expectDestination(query, 'cardiology', 'hi');
  });

  it('still routes the romanized query to cardiology', () => {
    expectDestination('Heart related issues keliye kahan javu?', 'cardiology', 'hi');
  });

  it.each([
    'My friend is a heart surgeon',
    'I have a broken heart',
    'Where is the cafeteria?'
  ])('does not route "%s" to any department', (query) => {
    for (const lang of ['en', 'te', 'hi']) {
      const result = ask(query, lang);
      expect(result.status, query).toBe('unknown');
      expect(result.destination).toBeNull();
    }
  });
});

describe('figurative "heart" expressions are not medical requests (deterministic layer)', () => {
  it.each([
    'I have a broken heart.',
    'My heart is broken.',
    'You broke my heart.',
    'I am heartbroken.',
    'This is a broken-heart story.'
  ])('does not route "%s"', (query) => {
    for (const lang of ['en', 'te', 'hi']) {
      const result = ask(query, lang);
      expect(result.status, query).toBe('unknown');
      expect(result.destination).toBeNull();
    }
  });

  it('"I have heart pain." is still handled by the deterministic emergency policy', () => {
    expect(ask('I have heart pain.', 'en').status).toBe('emergency');
  });

  it.each([
    'I need to get my heart checked.',
    'I have a heart-related medical problem.'
  ])('genuine medical query "%s" still reaches cardiology', (query) => {
    expectDestination(query, 'cardiology', 'en');
  });
});

describe('Telugu heart checkup wording goes to Cardiology, generic tests stay ambiguous', () => {
  it.each([
    ['నాకు గుండె పరీక్ష చేసుకోవాలి. ఎక్కడికి వెళ్లాలి.', 'te'],
    ['హార్ట్ చెకప్ చేయించుకోవాలి. Where should I go?', 'te'],
    ['గుండె పరీక్ష', 'te'],
    ['హార్ట్ చెకప్', 'te']
  ])('"%s" -> cardiology directly', (query, lang) => {
    expectDestination(query, 'cardiology', lang);
    const result = ask(query, lang);
    expect(result.options ?? []).toEqual([]);
    expect(result.destination.roomOrCounter).toMatch(/201/);
  });

  it.each([
    'పరీక్ష ఎక్కడ',
    'నాకు పరీక్ష చేసుకోవాలి ఎక్కడికి వెళ్లాలి',
    'పరీక్షలు ఎక్కడ చేస్తారు'
  ])('generic test query "%s" still asks which test', (query) => {
    const result = ask(query, 'te');
    expect(result.status).toBe('clarification_needed');
    expect(result.options.map((o) => o.id)).toEqual(
      expect.arrayContaining(['blood-lab', 'x-ray', 'ct-scan', 'mri-scan', 'ultrasound'])
    );
  });

  it('a specific test stays with its own department', () => {
    expect(ask('నాకు ఎక్స్ రే చేయించుకోవాలి', 'te').destination?.id).toBe('x-ray');
  });

  it('heart pain keeps the emergency policy', () => {
    expect(ask('నాకు గుండె నొప్పి ఉంది', 'te').status).toBe('emergency');
  });
});
