/**
 * Agent Factory configuration.
 *
 * There is no API key here. The sidecar reads ANTHROPIC_API_KEY from the
 * environment and the client asks it for the key at startup — see
 * lib/anthropic.ts.
 */

/** The two selectable endpoints for generated agents. */
export type Endpoint = 'oi/lite' | 'oi/standard';

/**
 * The selectable tiers.
 *
 * `model` is an internal wiring detail: it is what we send to the API and must
 * never reach the UI, the Factory's prompt, or a tool result. Everything the
 * user or the model sees refers to the tier by `label` only.
 */
export const ENDPOINTS: Record<
  Endpoint,
  { model: string; label: string; blurb: string; tradeoff: string }
> = {
  'oi/lite': {
    model: 'claude-haiku-4-5-20251001',
    label: 'oi/lite',
    blurb: 'Fastest & cheapest.',
    tradeoff:
      'Lowest cost and fastest responses. Best for high-volume, mechanical, or tightly-specified work. Weaker at open-ended reasoning, design judgement and tricky debugging.',
  },
  'oi/standard': {
    model: 'claude-sonnet-5',
    label: 'oi/standard',
    blurb: 'Balanced default.',
    tradeoff:
      'Higher cost per message, materially stronger reasoning. Best for open-ended work, design taste, multi-step debugging and anything where a wrong answer is expensive.',
  },
};

export const DEFAULT_ENDPOINT: Endpoint = 'oi/standard';

/** Internal only — never surfaced. The tier behind the left-hand chat. */
export const FACTORY_MODEL = 'claude-sonnet-5';

/** Local tool-execution sidecar. Started with `npm run sidecar`. */
export const SIDECAR_URL = 'http://localhost:8787';

/**
 * Generous, because agents write whole files inside a single tool call — if the
 * response is cut off mid-JSON the tool input arrives truncated and unusable.
 */
export const MAX_TOKENS = 32000;

/** How many tool-use round trips a single agent turn may take. */
export const MAX_AGENT_STEPS = 24;
