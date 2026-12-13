import { normalizeText } from './navigationEngine.js';

/**
 * Helpers for separating the assistant's own (echoed) speech from what the user says.
 *
 * Browser speech recognition is continuous and accumulates every segment of a session. When
 * the microphone is open while TTS plays, the recording contains the assistant's voice first and
 * the user's interruption after it. Telugu/Hindi recognition also spells the echoed words
 * differently from the text that was sent to TTS, so exact substring checks are not enough.
 *
 * Everything here is deliberately conservative: the result only decides what is IGNORED as echo,
 * never which hospital destination is chosen.
 */

export const MIN_ECHO_TOKENS = 3;
const ECHO_COVERAGE = 0.85;

export function tokenizeNormalized(text) {
  const norm = normalizeText(text);
  return norm ? norm.split(' ').filter(Boolean) : [];
}

/** Equal, or inflection-style prefix of each other (length >= 3, similar length). */
export function tokensMatch(a, b) {
  if (a === b) return true;
  const shorter = a.length <= b.length ? a : b;
  const longer = a.length <= b.length ? b : a;
  if (shorter.length < 3) return false;
  return longer.startsWith(shorter) && shorter.length / longer.length >= 0.75;
}

function buildMatcher(activeText) {
  const activeTokens = tokenizeNormalized(activeText);
  return (token) => activeTokens.some((candidate) => tokensMatch(token, candidate));
}

/**
 * Number of leading tokens that look like the assistant's own speech: at least MIN_ECHO_TOKENS
 * long, ending on matched tokens, with >= 85% of tokens matching the spoken text.
 */
export function echoPrefixLength(tokens, activeText) {
  if (!Array.isArray(tokens) || tokens.length < MIN_ECHO_TOKENS || !activeText) return 0;
  const isActiveToken = buildMatcher(activeText);
  const flags = tokens.map(isActiveToken);
  for (let n = tokens.length; n >= MIN_ECHO_TOKENS; n -= 1) {
    // The echo must END on matched words (two in a row when long enough) so that common
    // words like "is"/"the" at the start of the user's own sentence are not swallowed.
    if (!flags[n - 1] || (n >= 4 && !flags[n - 2])) continue;
    const matched = flags.slice(0, n).filter(Boolean).length;
    if (matched >= Math.ceil(n * ECHO_COVERAGE)) return n;
  }
  return 0;
}

/** True when the whole transcript is (fuzzily) the assistant's own speech. */
export function isFuzzyEcho(transcript, activeText) {
  const tokens = tokenizeNormalized(transcript);
  return echoPrefixLength(tokens, activeText) === tokens.length && tokens.length >= MIN_ECHO_TOKENS;
}

/**
 * Remove a leading echo of the assistant's speech. Returns the remaining (normalized) user
 * speech; '' when the entire transcript was echo. Transcripts without a clear echo prefix are
 * returned untouched so ordinary (English) queries are never altered.
 */
export function stripEchoPrefix(transcript, activeText) {
  if (!transcript || !activeText) return transcript;
  const tokens = tokenizeNormalized(transcript);
  const n = echoPrefixLength(tokens, activeText);
  if (n === 0) return transcript;
  return tokens.slice(n).join(' ');
}

/** True when every token of the fragment appears in what the assistant is saying. */
export function allTokensInActive(fragment, activeText) {
  const tokens = tokenizeNormalized(fragment);
  if (tokens.length === 0 || !activeText) return false;
  const isActiveToken = buildMatcher(activeText);
  return tokens.every(isActiveToken);
}
