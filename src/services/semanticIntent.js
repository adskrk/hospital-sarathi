import { resolveSemanticDecision } from './navigationEngine.js';

/**
 * Optional semantic fallback (prototype). It is consulted ONLY after every deterministic layer
 * (emergency/restricted policy, exact aliases, weighted cues) returned "unknown". The sidecar can
 * only answer with ids from its curated knowledge base; routes are still computed by the existing
 * graph engine. Any failure (offline, slow, sidecar down, unsupported environment) returns null
 * so behaviour is exactly what it was before.
 */
export const INTENT_CLASSIFY_ENDPOINT = '/api/intent/classify';
export const INTENT_TIMEOUT_MS = 1500;

export async function classifySemantic(text, language, { fetchImpl, timeoutMs = INTENT_TIMEOUT_MS } = {}) {
  const doFetch = fetchImpl || (typeof window !== 'undefined' ? window.fetch?.bind(window) : null);
  if (!doFetch || !text || !text.trim()) return null;

  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const response = await doFetch(INTENT_CLASSIFY_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: text.slice(0, 400), language }),
      signal: controller?.signal
    });
    if (!response?.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Used as `semanticFallback` by processNavigationQuery. */
export async function resolveSemantic(query, language, startingLocationId, options) {
  const decision = await classifySemantic(query, language, options);
  return resolveSemanticDecision(decision, { language, startingLocationId });
}
