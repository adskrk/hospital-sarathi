/**
 * Deterministic multilingual intent layer (English / Hindi / Telugu, including romanized
 * Hinglish and Tenglish) that maps what patients actually say - symptoms, body parts, services
 * and indirect descriptions - onto EXISTING hospital destinations.
 *
 * Design rules (see tests):
 *  - Offline and deterministic; no network, no model.
 *  - Only ever returns ids of real, public destinations. It never invents a destination and never
 *    returns Emergency, ICU or Operation Theatre (those keep their existing policies).
 *  - It is a routing aid, not a diagnosis: cues point at the department that handles an area.
 *  - One incidental keyword is not enough: weighted evidence must reach a threshold, a sentence
 *    needs a help-seeking/problem/wayfinding cue, negated cues are ignored, and genuinely tied
 *    evidence yields a short clarification between the tied departments.
 *  - It runs only AFTER exact destination names/aliases fail to match, so existing queries behave
 *    exactly as before.
 */

export const MIN_INTENT_SCORE = 2;
const MAX_SCORE_PER_DESTINATION = 6;
const MAX_CANDIDATES = 4;
const SHORT_QUERY_TOKENS = 4;

function norm(input) {
  return String(input || '')
    .normalize('NFKC')
    .replace(/[​-‍﻿]/g, '')
    .toLowerCase()
    .replace(/[.,!?;:'"“”‘’()[\]{}—–\-_/\\।॥]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const isAscii = (s) => /^[\x20-\x7E]+$/.test(s);

/**
 * Romanization-insensitive form for Latin-script words, so common Telugu/Hindi spelling variants
 * ("gunde"/"gundey"/"gundhe", "bukhar"/"bukhaar", "cheyyi"/"cheyi") compare equal.
 */
export function roman(word) {
  return word
    .toLowerCase()
    .replace(/ck/g, 'k')
    .replace(/([kgcjtdpb])h/g, '$1')
    .replace(/ph/g, 'f')
    .replace(/w/g, 'v')
    .replace(/z/g, 'j')
    .replace(/q/g, 'k')
    .replace(/(aa|ee|ii|oo|uu)/g, (m) => m[0])
    .replace(/([a-z])\1+/g, '$1');
}

function latinTokenMatches(queryToken, cueToken) {
  if (queryToken === cueToken) return true;
  // inflected/suffixed forms ("headaches", "gundeki", "fractured") - stems of 4+ letters only
  return cueToken.length >= 4 && queryToken.startsWith(cueToken);
}

/** Evidence lists: [weight, [phrases...]] - 3 = specialist/strong, 2 = clear cue, 1 = weak cue. */
const INTENTS = {
  cardiology: [
    [3, ['cardiology', 'cardiologist', 'cardiac', 'cardio', 'heart doctor', 'heart specialist', 'heart clinic',
      'heart department', 'గుండె డాక్టర్', 'గుండె వైద్య', 'కార్డియాలజీ', 'కార్డియాలజిస్ట్', 'दिल के डॉक्टर',
      'दिल का डॉक्टर', 'हृदय रोग', 'कार्डियोलॉजी']],
    [2, ['heart', 'gunde', 'hrudaya', 'hridaya', 'hrdaya', 'dil', 'palpitation', 'palpitations', 'heartbeat',
      'ecg', 'ekg', 'angiogram', 'angioplasty', 'pacemaker', 'గుండె', 'హార్ట్', 'హృదయ', 'दिल', 'हृदय', 'धड़कन', 'दिल की', 'हार्ट']],
    [1, ['chest', 'cholesterol', 'ఛాతీ', 'छाती', 'seena', 'सीने']]
  ],
  neurology: [
    [3, ['neurology', 'neurologist', 'neuro', 'brain doctor', 'brain specialist', 'nerve doctor', 'nerve specialist',
      'న్యూరాలజీ', 'న్యూరాలజిస్ట్', 'మెదడు డాక్టర్', 'नसों के डॉक्टर', 'दिमाग के डॉक्टर', 'न्यूरोलॉजी']],
    [2, ['brain', 'dimag', 'dimaag', 'mendu', 'medadu', 'headache', 'migraine', 'dizziness', 'dizzy', 'vertigo',
      'giddiness', 'epilepsy', 'paralysis', 'numbness', 'tingling', 'tremor', 'tremors', 'forgetful', 'memory loss',
      'nerve', 'nerves', 'naralu', 'narala', 'thalanoppi', 'thala noppi', 'sir dard', 'sirdard', 'sar dard',
      'మెదడు', 'తలనొప్పి', 'తల నొప్పి', 'తల తిరుగ', 'నరాల', 'మైగ్రేన్', 'मस्तिष्क', 'दिमाग', 'दिमाग़', 'सिरदर्द',
      'सिर दर्द', 'माइग्रेन', 'चक्कर', 'मिर्गी', 'लकवा', 'नसों', 'नस में']],
    [1, ['head', 'తల', 'सिर']]
  ],
  orthopaedics: [
    [3, ['orthopedics', 'orthopaedics', 'orthopedic', 'orthopaedic', 'ortho', 'bone doctor', 'bone specialist',
      'fracture', 'fractures', 'fractured', 'dislocation', 'dislocated', 'sprain', 'ligament', 'ఫ్రాక్చర్',
      'ఫ్రాక్చరు', 'ఎముకల డాక్టర్', 'ఎముక విరిగ', 'ఎముకలు విరిగ', 'ఆర్థోపెడిక్స్', 'फ्रैक्चर', 'फ्रेक्चर', 'फ्रैकचर', 'फ्रेकचर', 'फ्रक्चर',
      'हड्डी टूट', 'हड्डी के डॉक्टर', 'हड्डी रोग', 'ऑर्थोपेडिक्स', 'मोच']],
    [2, ['bone', 'bones', 'joint', 'joints', 'knee', 'shoulder', 'spine', 'backache', 'back pain', 'arthritis',
      'plaster', 'haddi', 'emuka', 'emukalu', 'emukala', 'ghutna', 'kamar dard', 'virigindi', 'virigi', 'కీళ్ల',
      'మోకాలు', 'భుజం', 'వెన్ను', 'ఎముక', 'విరిగింది', 'हड्डी', 'जोड़', 'घुटना', 'कमर दर्द', 'कंधा']],
    [1, ['hand', 'arm', 'leg', 'foot', 'ankle', 'wrist', 'finger', 'fingers', 'elbow', 'broken', 'broke', 'injury',
      'injured', 'pair', 'haath', 'hath', 'taang', 'tang', 'kalai', 'cheyyi', 'cheyi', 'chethi', 'kaalu',
      'kalu', 'padam', 'toot', 'tooti', 'tuta', 'tuti', 'చేయి', 'చెయ్యి', 'కాలు', 'పాదం', 'వేలు', 'हाथ', 'पैर',
      'टांग', 'कलाई', 'उंगली', 'टूट']]
  ],
  paediatrics: [
    [3, ['paediatrics', 'pediatrics', 'paediatrician', 'pediatrician', 'child specialist', 'child doctor',
      'children doctor', 'kids doctor', 'baby doctor', 'పీడియాట్రిక్స్', 'పిల్లల డాక్టర్', 'బాలల వైద్య',
      'बच्चों के डॉक्टर', 'बाल रोग', 'पीडियाट्रिक्स']],
    [2, ['child', 'children', 'kid', 'kids', 'baby', 'babies', 'infant', 'newborn', 'toddler', 'vaccination',
      'vaccine', 'immunization', 'bachcha', 'bacha', 'bachche', 'bacche', 'bachon', 'pillalu', 'pilla', 'pillala',
      'chinnari', 'పిల్లలు', 'పిల్లల', 'పిల్లవాడు', 'పాప', 'టీకా', 'बच्चा', 'बच्चे', 'बच्चों', 'शिशु', 'टीका']]
  ],
  'general-medicine': [
    [3, ['general medicine', 'general physician', 'physician', 'family doctor', 'general doctor',
      'జనరల్ మెడిసిన్', 'जनरल मेडिसिन', 'जनरल फिजिशियन']],
    [2, ['fever', 'jwaram', 'jvaram', 'bukhar', 'cough', 'flu', 'stomach', 'vomiting', 'vomit', 'diarrhoea',
      'diarrhea', 'loose motion', 'sugar', 'diabetes', 'diabetic', 'bp', 'blood pressure', 'thyroid', 'weakness',
      'body pain', 'infection', 'allergy', 'gastric', 'acidity', 'fatigue', 'జ్వరం', 'దగ్గు', 'జలుబు',
      'కడుపు నొప్పి', 'వాంతులు', 'షుగర్', 'బీపీ', 'बुखार', 'खांसी', 'खाँसी', 'सर्दी', 'पेट दर्द', 'उल्टी', 'दस्त',
      'शुगर', 'बीपी', 'कमजोरी']],
    [1, ['cold', 'rash', 'tiredness', 'pet dard', 'pet noppi']]
  ],
  'blood-lab': [
    [3, ['blood test', 'blood tests', 'blood sample', 'blood lab', 'blood work', 'blood report', 'pathology',
      'laboratory', 'lab test', 'urine test', 'sugar test', 'రక్త పరీక్ష', 'బ్లడ్ టెస్ట్', 'ब्लड टेस्ट', 'खून की जांच',
      'रक्त जांच', 'khoon ki janch', 'rakta pariksha']],
    [2, ['cbc', 'lab', 'sample', 'రక్త', 'रक्त', 'खून']],
    [1, ['blood', 'test', 'tests', 'report', 'reports', 'rakta', 'raktam', 'khoon', 'khun']]
  ],
  ultrasound: [
    [3, ['sonography', 'sonogram', 'సోనోగ్రఫీ', 'सोनोग्राफी']]
  ],
  pharmacy: [
    [3, ['pharmacy', 'chemist', 'medical shop', 'medicine shop', 'medicine counter', 'drugstore', 'drug store',
      'మందుల షాపు', 'మెడికల్ షాపు', 'దవాఖానా మందులు', 'दवाई की दुकान', 'दवा की दुकान', 'मेडिकल स्टोर', 'मेडिकल शॉप',
      'medicine', 'medicines', 'tablet', 'tablets', 'prescription', 'dava', 'davai', 'dawai', 'mandulu', 'mandu',
      'mandula', 'మందులు', 'మందు', 'టాబ్లెట్', 'दवा', 'दवाई', 'दवाइयां', 'गोली']]
  ],
  registration: [
    [3, ['registration', 'register', 'new patient', 'patient registration', 'opd card', 'opd ticket',
      'రిజిస్ట్రేషన్', 'रजिस्ट्रेशन', 'पंजीकरण']],
    [3, ['appointment', 'appointments', 'అపాయింట్మెంట్', 'अपॉइंटमेंट']],
    [2, ['booking', 'token', 'टोकन']]
  ],
  'general-enquiry': [
    [3, ['help desk', 'helpdesk', 'information desk', 'information', 'enquiry', 'inquiry', 'ఎంక్వైరీ', 'पूछताछ']]
  ],
  // Visiting an admitted patient: genuinely either ward, so both get equal evidence (-> clarification).
  'general-ward': [[3, ['admitted', 'admit', 'admission', 'inpatient', 'inpatients', 'అడ్మిట్', 'చేర్చారు', 'भर्ती', 'एडमिट']]],
  'private-ward': [[3, ['admitted', 'admit', 'admission', 'inpatient', 'inpatients', 'అడ్మిట్', 'చేర్చారు', 'भर्ती', 'एडमिट']]]
};

/** Two-part evidence: a body part AND a pain word (in any order, with other words between). */
const COMBOS = {
  neurology: [
    [
      2,
      ['head', 'sir', 'sar', 'thala', 'tala', 'తల', 'सिर', 'सर'],
      ['pain', 'ache', 'dard', 'noppi', 'hurts', 'hurting', 'నొప్పి', 'दर्द']
    ]
  ]
};

/** The speaker is asking for directions / a department. */
const WAYFINDING_CUES = [
  'where', 'which', 'how', 'reach', 'go', 'going', 'visit', 'find', 'take', 'department', 'clinic', 'consult',
  'doctor', 'ekkada', 'ekkadiki', 'vellali', 'velli', 'cheyali', 'kahan', 'kaha', 'kidhar', 'jana', 'jaana', 'jaun',
  'javu', 'jau', 'chahiye', 'chahie', 'dikhana', 'dikhani', 'milega',
  'ఎక్కడ', 'ఎక్కడికి', 'వెళ్ళాలి', 'వెళ్లాలి', 'విభాగం', 'डॉक्टर', 'కహाँ', 'कहाँ', 'कहां', 'किधर', 'जाना', 'विभाग',
  'दिखाना', 'चाहिए', 'मिलेगा', 'డాక్టర్',
  // speech recognition often drops the chandrabindu: "कहा जा" for "कहाँ जाऊं"
  'कहा', 'जाऊं', 'जाऊँ', 'जाएं', 'जाए', 'ఎక్కడకు', 'వెళ్ళాలా', 'వెళ్లాలా'
];

/** The speaker is describing a problem / need (stronger evidence than just asking for a place). */
const PROBLEM_CUES = [
  'problem', 'problems', 'issue', 'issues', 'pain', 'hurt', 'hurts', 'hurting', 'paining', 'trouble', 'treatment',
  'checkup', 'consultation', 'suffering', 'symptoms', 'related', 'need',
  // symptoms are themselves a description of a problem
  'fever', 'jwaram', 'jvaram', 'bukhar', 'cough', 'vomiting', 'vomit', 'headache', 'migraine', 'dizzy', 'dizziness',
  'బుఖార్', 'जुकाम', 'बुखार', 'खांसी', 'खाँसी', 'उल्टी', 'జ్వరం', 'దగ్గు', 'వాంతులు', 'దగ్గు',
  'fracture', 'fractured', 'sprain', 'swelling', 'infection', 'diarrhoea', 'diarrhea',
  'हुआ', 'हुई', 'हो गया', 'हो गई', 'हो गयी', 'అయింది', 'అయ్యింది', 'వచ్చింది',
  'hua', 'hui', 'ayyindi', 'ayindi', 'takleef', 'dard', 'noppi', 'samasya', 'sambandh', 'sambandhit',
  'సమస్య', 'నొప్పి', 'తకలీఫ్', 'समस्या', 'तकलीफ', 'दर्द', 'संबंधित', 'సంబంధించిన',
  // Devanagari ASR transliterations of English problem words ("हार्ट रिलेटेड इश्यूस")
  'इश्यू', 'रिलेटेड', 'प्रॉब्लम', 'प्रोब्लम', 'चेकअप',
  // Telugu: checkup / examination wording ("హార్ట్ చెకప్", "గుండె పరీక్ష") only counts together with a specialty cue
  'చెకప్', 'చెక్ అప్', 'పరీక్ష'
];

const NEGATIONS = new Set([
  'no', 'not', 'without', 'dont', 'never', 'nahi', 'nahin', 'nhi', 'kaadu', 'kadu', 'ledu', 'ledhu', 'mat',
  'లేదు', 'కాదు', 'नहीं', 'मत'
]);

/** Natural emergency wording that is not covered by the exact trigger list. */
const NATURAL_EMERGENCY_PHRASES = [
  'heart pain', 'gunde noppi', 'gundelo noppi', 'chaati noppi', 'chati noppi', 'seene mein dard', 'seene me dard',
  'sine me dard', 'dil mein dard', 'dil me dard', 'saans nahi', 'sans nahi', 'saans phool', 'unable to breathe',
  'breathless', 'గుండె నొప్పి', 'గుండెలో నొప్పి', 'గుండెపోటు', 'ఊపిరి ఆడటం లేదు', 'दिल में दर्द', 'दिल का दौरा',
  'हार्ट अटैक', 'सांस फूल'
];

function buildCue(phrase) {
  const n = norm(phrase);
  if (isAscii(n)) {
    return { ascii: true, tokens: n.split(' ').map(roman) };
  }
  return { ascii: false, text: n };
}

function prepare(table) {
  const out = {};
  for (const [id, groups] of Object.entries(table)) {
    out[id] = groups.map(([weight, phrases]) => ({
      weight,
      cues: phrases.map((p) => ({ phrase: p, ...buildCue(p) }))
    }));
  }
  return out;
}

const PREPARED = prepare(INTENTS);
const PREPARED_COMBOS = Object.fromEntries(
  Object.entries(COMBOS).map(([id, list]) => [
    id,
    list.map(([weight, a, b]) => ({
      weight,
      a: a.map((p) => ({ phrase: p, ...buildCue(p) })),
      b: b.map((p) => ({ phrase: p, ...buildCue(p) }))
    }))
  ])
);
const PREPARED_WAYFINDING = WAYFINDING_CUES.map((p) => buildCue(p));
const PREPARED_PROBLEM = PROBLEM_CUES.map((p) => buildCue(p));
const PREPARED_EMERGENCY = NATURAL_EMERGENCY_PHRASES.map((p) => buildCue(p));

function analyze(normalizedQuery) {
  const rawTokens = normalizedQuery.split(' ').filter(Boolean);
  return { text: normalizedQuery, rawTokens, romanTokens: rawTokens.map((t) => (isAscii(t) ? roman(t) : t)) };
}

/** Returns the token index where the cue matches, or -1. */
function findCue(cue, analyzed) {
  if (!cue.ascii) {
    // Telugu/Devanagari: agglutinative forms, so a substring match (3+ chars) is used.
    if (cue.text.length < 2) return -1;
    const at = analyzed.text.indexOf(cue.text);
    if (at === -1) return -1;
    return analyzed.text.slice(0, at).split(' ').filter(Boolean).length;
  }
  const { romanTokens } = analyzed;
  const n = cue.tokens.length;
  for (let i = 0; i + n <= romanTokens.length; i += 1) {
    let ok = true;
    for (let j = 0; j < n; j += 1) {
      if (!latinTokenMatches(romanTokens[i + j], cue.tokens[j])) {
        ok = false;
        break;
      }
    }
    if (ok) return i;
  }
  return -1;
}

function cueSpan(cue) {
  return cue.ascii ? cue.tokens.length : cue.text.split(' ').length;
}

const NEGATION_BOUNDARIES = new Set([
  'but', 'however', 'although', 'lekin', 'magar', 'par', 'kani', 'kaani', 'కానీ', 'లేకపోతే', 'लेकिन', 'मगर', 'परंतु'
]);
const NEGATION_FORWARD_SCOPE = 6; // "I do NOT have a fracture or any heart problem"
const NEGATION_BACKWARD_SCOPE = 3; // Hindi/Telugu: "heart problem NAHI hai", "gunde problem LEDU"

function isNegated(index, cueLength, analyzed) {
  const tokens = analyzed.rawTokens;
  const cueEnd = index + cueLength;
  for (let n = 0; n < tokens.length; n += 1) {
    if (!NEGATIONS.has(tokens[n])) continue;
    // negation before the cue: stays in force until a contrast word ("but", "lekin", ...)
    if (n < index && index - n <= NEGATION_FORWARD_SCOPE) {
      const between = tokens.slice(n + 1, index);
      if (!between.some((t) => NEGATION_BOUNDARIES.has(t))) return true;
    }
    // negation right after the cue
    if (n >= cueEnd && n - cueEnd < NEGATION_BACKWARD_SCOPE) return true;
  }
  return false;
}

const hasCue = (cues, analyzed) => cues.some((cue) => findCue(cue, analyzed) !== -1);

/** Natural emergency wording ("gunde noppi", "seene mein dard") -> existing Emergency policy. */
export function hasNaturalEmergencyPhrase(normalizedQuery) {
  const analyzed = analyze(normalizedQuery);
  return PREPARED_EMERGENCY.some((cue) => {
    const at = findCue(cue, analyzed);
    return at !== -1 && !isNegated(at, cue.ascii ? cue.tokens.length : 1, analyzed);
  });
}

/**
 * Score every intent destination for a (normalized) query.
 * @returns {{ id: string, score: number, cues: string[] }[]} sorted best-first
 */
export function scoreIntents(normalizedQuery) {
  const analyzed = analyze(normalizedQuery);
  const scored = [];
  for (const [id, groups] of Object.entries(PREPARED)) {
    const found = [];
    for (const { weight, cues } of groups) {
      for (const cue of cues) {
        const at = findCue(cue, analyzed);
        if (at === -1) continue;
        const span = cueSpan(cue);
        if (isNegated(at, span, analyzed)) continue;
        found.push({ weight, phrase: cue.phrase, start: at, end: at + span });
      }
    }
    for (const combo of PREPARED_COMBOS[id] || []) {
      const hitA = combo.a.map((cue) => ({ cue, at: findCue(cue, analyzed) })).find((m) => m.at !== -1);
      const hitB = combo.b.map((cue) => ({ cue, at: findCue(cue, analyzed) })).find((m) => m.at !== -1);
      if (hitA && hitB && !isNegated(hitA.at, 1, analyzed) && !isNegated(hitB.at, 1, analyzed)) {
        found.push({
          weight: combo.weight,
          phrase: `${hitA.cue.phrase}+${hitB.cue.phrase}`,
          start: Math.min(hitA.at, hitB.at),
          end: Math.min(hitA.at, hitB.at) // no span: combos never hide the single cues they build on
        });
      }
    }

    // Strongest evidence first; a word (or its spelling variants / inflections) counts once.
    found.sort((x, y) => y.weight - x.weight);
    const taken = [];
    let score = 0;
    const matched = [];
    for (const hit of found) {
      const overlaps = hit.end > hit.start && taken.some((t) => hit.start < t.end && t.start < hit.end);
      if (overlaps) continue;
      if (hit.end > hit.start) taken.push(hit);
      score += hit.weight;
      matched.push(hit.phrase);
    }
    if (score > 0) {
      scored.push({ id, score: Math.min(score, MAX_SCORE_PER_DESTINATION), cues: matched });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored;
}

/** Idioms where "heart" is figurative; deliberately narrow (never matches plain "heart pain" etc.). */
const FIGURATIVE_HEART =
  /\b(broken heart|heart ?broken|heartbreak\w*|broke(n)? (my|his|her|your|our|their) heart|heart (is|was|has been|got|gets) (broken|broke)|my heart broke)\b/;

/** True for idioms like "broken heart" / "heartbroken" that must never be treated as a cardiology request. */
export const isFigurativeHeart = (text) => FIGURATIVE_HEART.test(norm(text));

/**
 * Understand a natural-language request.
 * @param {string} normalizedQuery already normalized (lowercase, punctuation stripped)
 * @returns {null | { destinationId: string, reason: string[] } | { candidates: string[], reason: string[] }}
 */
export function resolveNaturalIntent(normalizedQuery) {
  const query = norm(normalizedQuery);
  if (!query) return null;
  // Figurative uses of "heart" ("I have a broken heart", "you broke my heart") are not medical requests.
  if (FIGURATIVE_HEART.test(query)) return null;

  const scored = scoreIntents(query);
  if (scored.length === 0 || scored[0].score < MIN_INTENT_SCORE) return null;

  // Long sentences need more than a lone keyword: either the speaker describes a problem/need,
  // or the evidence is strong (>= 3) and they are asking for a place. So "where is the heart
  // hospital parking" or "my friend is a heart surgeon" do not trigger navigation.
  if (query.split(' ').length > SHORT_QUERY_TOKENS) {
    const analyzed = analyze(query);
    const describesProblem = hasCue(PREPARED_PROBLEM, analyzed);
    const asksForPlace = hasCue(PREPARED_WAYFINDING, analyzed);
    const strongEvidence = scored[0].score >= 3 || scored[0].cues.length >= 2;
    if (!describesProblem && !(strongEvidence && asksForPlace)) {
      return null;
    }
  }

  const best = scored[0];
  const runnerUp = scored[1];
  if (!runnerUp || best.score - runnerUp.score >= 1) {
    return { destinationId: best.id, reason: best.cues };
  }

  const tied = scored.filter((entry) => entry.score === best.score).slice(0, MAX_CANDIDATES);
  return { candidates: tied.map((entry) => entry.id), reason: tied.flatMap((entry) => entry.cues) };
}
