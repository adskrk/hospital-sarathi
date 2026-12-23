/**
 * Visit session: a small deterministic state machine that remembers the user's plan
 * (ordered stops) for ONE hospital visit. No LLM; pure functions, immutable updates.
 *
 * Safety rules:
 *  - emergency / restricted destinations are never put into a plan (their own policies apply);
 *  - a session expires after VISIT_TTL_MS so stale context cannot steer a later visit;
 *  - nothing here decides routes - every stop is an id resolved by the existing navigation engine.
 */
import { resolveNavigation } from './navigationEngine.js';

export const VISIT_TTL_MS = 4 * 60 * 60 * 1000;
export const MAX_PLAN_STOPS = 6;

// ---------- multi-stop parsing ----------

// Connectors that mean "X, then Y" (order preserved). Deliberately NOT plain "and"/"after"/"before".
const CONNECTORS = [
  'and then', 'after that', 'followed by', 'then', 'next',
  'ఆ తర్వాత', 'తర్వాత', 'అనంతరం', 'తరువాత',
  'और फिर', 'उसके बाद', 'इसके बाद', 'बाद में', 'फिर'
];
const CONNECTOR_RE = new RegExp(
  `\\s*(?:^|\\s)(?:${CONNECTORS.map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?=\\s|$)\\s*`,
  'giu'
);

export function splitStops(query) {
  const text = String(query || '').trim();
  if (!text) return [];
  return text
    .split(CONNECTOR_RE)
    .map((part) => part.replace(/^[\s,.;:!?]+|[\s,.;:!?]+$/g, ''))
    .filter(Boolean);
}

/**
 * Try to read a query as an ordered multi-stop plan.
 * @returns {null | { status: 'plan', stops: Array<{id,name}> } | { status: 'blocked', reason, segment }}
 *   null  -> not a multi-stop request (use the normal single-destination flow)
 */
export function parseVisitPlan(query, { language = 'en', startingLocationId } = {}) {
  const segments = splitStops(query);
  if (segments.length < 2) return null;
  if (segments.length > MAX_PLAN_STOPS) return { status: 'blocked', reason: 'too-many', segment: null };

  const stops = [];
  for (const segment of segments) {
    const result = resolveNavigation(segment, { language, startingLocationId });
    // Emergencies and restricted areas keep their own handling; never fold them into a plan.
    if (result.status === 'emergency' || result.isUrgentEmergency) {
      return { status: 'blocked', reason: 'emergency', segment };
    }
    if (result.status === 'restricted') {
      return { status: 'blocked', reason: 'restricted', segment };
    }
    if (result.status !== 'found' || !result.destination?.id) {
      // Unclear segment: let the normal flow ask instead of guessing a plan.
      return { status: 'blocked', reason: 'unclear', segment };
    }
    const { id, name } = result.destination;
    if (stops[stops.length - 1]?.id !== id) stops.push({ id, name });
  }
  return stops.length >= 2 ? { status: 'plan', stops } : null;
}

// ---------- session state ----------

/** @returns {object} a new session; stops[0] is current */
export function createSession(stops, now = Date.now()) {
  const list = stops.map((s, i) => ({
    id: s.id,
    name: s.name,
    status: i === 0 ? 'current' : 'pending'
  }));
  return { stops: list, createdAt: now, updatedAt: now, lastDestinationId: null };
}

export const isExpired = (session, now = Date.now()) =>
  !session || now - session.updatedAt > VISIT_TTL_MS;

export const currentStop = (session) => session?.stops.find((s) => s.status === 'current') || null;
export const nextStop = (session) => session?.stops.find((s) => s.status === 'pending') || null;
export const isComplete = (session) => !!session && !currentStop(session) && !nextStop(session);

function move(session, finishedStatus, now) {
  const cur = currentStop(session);
  if (!cur) return session;
  let promoted = false;
  const stops = session.stops.map((s) => {
    if (s === cur) return { ...s, status: finishedStatus };
    if (!promoted && s.status === 'pending') {
      promoted = true;
      return { ...s, status: 'current' };
    }
    return s;
  });
  return { ...session, stops, updatedAt: now, lastDestinationId: cur.id };
}

/** The user reached the current stop ("done"/"next"): mark it done, make the next stop current. */
export const completeCurrent = (session, now = Date.now()) => move(session, 'done', now);
/** The user skips the current stop. */
export const skipCurrent = (session, now = Date.now()) => move(session, 'skipped', now);

/** Add a stop at the end (e.g. a "What did the doctor say next?" chip). Duplicates of pending stops are ignored. */
export function addStop(session, stop, now = Date.now()) {
  if (!session) return createSession([stop], now);
  if (session.stops.some((s) => s.id === stop.id && (s.status === 'pending' || s.status === 'current'))) {
    return { ...session, updatedAt: now };
  }
  const hasCurrent = !!currentStop(session);
  return {
    ...session,
    stops: [...session.stops, { id: stop.id, name: stop.name, status: hasCurrent ? 'pending' : 'current' }],
    updatedAt: now
  };
}

// ---------- voice commands ----------

const COMMANDS = {
  next: ['next', 'next stop', 'done', 'i am done', 'im done', 'finished', 'i have finished', 'reached', 'i reached',
    'i have reached', 'what next', 'what is next', 'whats next',
    'తర్వాత ఏమిటి', 'పూర్తయింది', 'అయిపోయింది', 'చేరుకున్నాను', 'తదుపరి',
    'अगला', 'अगला स्टॉप', 'हो गया', 'पूरा हो गया', 'पहुँच गया', 'पहुंच गया', 'आगे क्या'],
  skip: ['skip', 'skip this', 'skip this stop', 'వదిలేయండి', 'స్కిప్', 'छोड़ दो', 'स्किप', 'छोड़ें'],
  repeat: ['repeat', 'repeat that', 'say again', 'again', 'మళ్లీ చెప్పండి', 'మళ్ళీ చెప్పు', 'दोबारा बोलो', 'फिर से बोलो', 'दोहराओ'],
  where: ['where am i', 'my plan', 'show my plan', 'what is my plan', 'నా ప్లాన్', 'నేను ఎక్కడ ఉన్నాను', 'मैं कहाँ हूँ', 'मेरा प्लान'],
  cancel: ['cancel plan', 'cancel my plan', 'start over', 'clear plan', 'ప్లాన్ రద్దు', 'మళ్లీ మొదలు', 'प्लान रद्द', 'फिर से शुरू']
};

const norm = (s) =>
  String(s || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[.,!?;:'"“”‘’()\-_/\\।॥]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Exact-phrase session command (whole utterance only, so "next to the pharmacy" is never a command).
 * @returns {null | 'next' | 'skip' | 'repeat' | 'where' | 'cancel'}
 */
export function parseVisitCommand(text) {
  const t = norm(text);
  if (!t) return null;
  for (const [command, phrases] of Object.entries(COMMANDS)) {
    if (phrases.some((p) => norm(p) === t)) return command;
  }
  return null;
}

// ---------- spoken summaries (short, voice-first) ----------

export function describeSession(session, language = 'en') {
  const cur = currentStop(session);
  const next = nextStop(session);
  if (!session || (!cur && !next)) {
    return { en: 'Your visit plan is complete.', te: 'మీ సందర్శన ప్రణాళిక పూర్తయింది.', hi: 'आपकी विज़िट योजना पूरी हो गई है।' }[language] ||
      'Your visit plan is complete.';
  }
  const done = session.stops.filter((s) => s.status === 'done').length;
  const total = session.stops.length;
  if (language === 'te') {
    return `ఇప్పుడు ${cur?.name || next?.name}. ${done}/${total} పూర్తయ్యాయి.${cur && next ? ` తర్వాత ${next.name}.` : ''}`;
  }
  if (language === 'hi') {
    return `अभी ${cur?.name || next?.name}। ${done}/${total} पूरे हुए।${cur && next ? ` इसके बाद ${next.name}।` : ''}`;
  }
  return `Now: ${cur?.name || next?.name}. ${done} of ${total} done.${cur && next ? ` Next: ${next.name}.` : ''}`;
}
