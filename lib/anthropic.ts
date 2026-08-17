import Anthropic from '@anthropic-ai/sdk';
import { SIDECAR_URL } from '../config';

/**
 * Browser-side Anthropic client.
 *
 * The key is never compiled into this bundle. A browser has no `process.env`,
 * so the sidecar — a real Node process — reads ANTHROPIC_API_KEY from the
 * environment and hands it over at startup. That keeps the key out of the
 * source tree and lets you rotate it by restarting the sidecar.
 *
 * `dangerouslyAllowBrowser` plus the direct-browser-access header is what lets
 * a web bundle call the API at all. Both are required; without the header the
 * request is rejected by CORS preflight.
 */

/**
 * Escape hatch for running without the sidecar: Metro inlines
 * EXPO_PUBLIC_-prefixed variables at build time. Convenient, but it does bake
 * the key into the bundle, so the sidecar path is preferred.
 */
const inlineKey = process.env.EXPO_PUBLIC_ANTHROPIC_API_KEY;

let cached: Anthropic | null = null;
let inflight: Promise<Anthropic> | null = null;

async function keyFromSidecar(): Promise<string> {
  let res: Response;
  try {
    res = await fetch(`${SIDECAR_URL}/config`);
  } catch {
    throw new Error(
      `Cannot reach the sidecar at ${SIDECAR_URL} to read ANTHROPIC_API_KEY. Start it with \`npm run sidecar\`.`
    );
  }
  if (!res.ok) throw new Error(`Sidecar returned ${res.status} when asked for the API key.`);

  const { apiKey } = (await res.json()) as { apiKey?: string };
  if (!apiKey) {
    throw new Error(
      'No ANTHROPIC_API_KEY is set where the sidecar can see it. Put it in a .env file at the project root (or export it), then restart the sidecar.'
    );
  }
  return apiKey;
}

async function build(): Promise<Anthropic> {
  const apiKey = inlineKey || (await keyFromSidecar());
  return new Anthropic({
    apiKey,
    dangerouslyAllowBrowser: true,
    defaultHeaders: { 'anthropic-dangerous-direct-browser-access': 'true' },
  });
}

/**
 * The shared client, built on first use. Concurrent callers share one build,
 * and a failure is not cached — fix the key, and the next turn picks it up
 * without reloading the app.
 */
export async function getAnthropic(): Promise<Anthropic> {
  if (cached) return cached;
  if (!inflight) {
    inflight = build().then(
      (client) => {
        cached = client;
        inflight = null;
        return client;
      },
      (err) => {
        inflight = null;
        throw err;
      }
    );
  }
  return inflight;
}

export type Role = 'user' | 'assistant';

/** A message as the Anthropic API wants it. Content is blocks or plain text. */
export type ApiMessage = Anthropic.MessageParam;
