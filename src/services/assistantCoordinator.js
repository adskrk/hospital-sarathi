import { getDestinationById, resolveNavigation } from './navigationEngine.js';
import { speakResponse, stopSpeaking } from './speechSynthesis.js';

/**
 * Build a safe, localized spoken summary from a navigation result.
 * Never includes visitor route steps for restricted destinations.
 */
export function buildSpokenText(navResult) {
  if (!navResult) return '';

  if (navResult.status === 'restricted') {
    return navResult.notice || navResult.message || '';
  }

  if (
    navResult.status === 'clarification_needed' ||
    navResult.status === 'unknown' ||
    navResult.status === 'empty'
  ) {
    return navResult.message || '';
  }

  const parts = [];
  if (navResult.isUrgentEmergency && navResult.notice) {
    parts.push(navResult.notice);
  } else if (navResult.destination?.name) {
    parts.push(`${navResult.destination.name}, ${navResult.destination.floorName}.`);
  }

  if (navResult.status === 'staff_assisted' && navResult.notice) {
    parts.push(navResult.notice);
  }

  if (Array.isArray(navResult.steps) && navResult.steps.length > 0) {
    parts.push(navResult.steps.join(' '));
  }

  return parts.join(' ').trim();
}

/**
 * Process a typed or spoken query through the deterministic navigation engine
 * and speak the response via SpeechSynthesis.
 */
export async function processNavigationQuery(
  {
    query,
    language = 'en',
    startingLocationId = 'main-reception',
    source = 'text',
    onSpeechStart,
    onSpeechEnd,
    onSpeechError
  } = {},
  win = globalThis
) {
  const result = resolveNavigation(query, { language, startingLocationId });
  const spokenText = buildSpokenText(result);

  let speechOutcome = { spoken: false, reason: 'empty-text' };
  if (spokenText) {
    speechOutcome = await speakResponse(
      {
        text: spokenText,
        language,
        onStart: onSpeechStart,
        onEnd: onSpeechEnd,
        onError: onSpeechError
      },
      win
    );
  } else {
    stopSpeaking(win);
  }

  return {
    query,
    source,
    language,
    result,
    spokenText,
    speechOutcome
  };
}

/**
 * Resolve a clarification choice directly by destination ID and speak the response.
 */
export async function processClarificationSelection(
  {
    destinationId,
    language = 'en',
    startingLocationId = 'main-reception',
    onSpeechStart,
    onSpeechEnd,
    onSpeechError
  } = {},
  win = globalThis
) {
  const result = getDestinationById(destinationId, language, startingLocationId);
  if (!result) return null;

  const spokenText = buildSpokenText(result);
  let speechOutcome = { spoken: false, reason: 'empty-text' };
  if (spokenText) {
    speechOutcome = await speakResponse(
      {
        text: spokenText,
        language,
        onStart: onSpeechStart,
        onEnd: onSpeechEnd,
        onError: onSpeechError
      },
      win
    );
  }

  return {
    query: result.destination?.name || destinationId,
    source: 'clarification',
    language,
    result,
    spokenText,
    speechOutcome
  };
}
