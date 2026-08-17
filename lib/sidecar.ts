import { SIDECAR_URL } from '../config';

/**
 * Thin HTTP client for the local sidecar. Every filesystem touch, shell
 * command and agent-library read/write in the app goes through here.
 */
export async function request<T = any>(
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${SIDECAR_URL}${path}`, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new Error(
      `Cannot reach the local sidecar at ${SIDECAR_URL}. Start it with \`npm run sidecar\` and try again.`
    );
  }
  const data = await res.json().catch(() => ({ error: `Sidecar returned ${res.status}` }));
  if (!res.ok) throw new Error((data as any)?.error || `Sidecar returned ${res.status}`);
  return data as T;
}

export const get = <T = any>(p: string) => request<T>('GET', p);
export const post = <T = any>(p: string, b?: unknown) => request<T>('POST', p, b);
