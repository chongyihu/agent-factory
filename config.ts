/**
 * Agent Factory configuration.
 *
 * There is no API key here. The sidecar reads ANTHROPIC_API_KEY from the
 * environment and the client asks it for the key at startup — see
 * lib/anthropic.ts.
 */

/** The two selectable endpoints for generated agents. */
export type Endpoint = 'oi/lite' | 'oi/standard';

export const ENDPOINTS: Record<
  Endpoint,
  { model: string; label: string; blurb: string; tradeoff: string }
> = {
  'oi/lite': {
    model: 'claude-haiku-4-5-20251001',
    label: 'oi/lite',
    blurb: 'Fastest & cheapest. Haiku 4.5.',
    tradeoff:
      'Lowest cost and fastest responses. Best for high-volume, mechanical, or tightly-specified work. Weaker at open-ended reasoning, design judgement and tricky debugging.',
  },
  'oi/standard': {
    model: 'claude-sonnet-5',
    label: 'oi/standard',
    blurb: 'Balanced default. Sonnet 5.',
    tradeoff:
      'Higher cost per message, materially stronger reasoning. Best for open-ended work, design taste, multi-step debugging and anything where a wrong answer is expensive.',
  },
};

export const DEFAULT_ENDPOINT: Endpoint = 'oi/standard';

/** The model that powers Agent Factory itself (the left-hand chat). */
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
