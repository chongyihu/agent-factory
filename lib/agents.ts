import { request } from './sidecar';
import { EMPTY_SESSION, type AgentSession, type AgentSpec } from './types';

/**
 * The agent library. Agents live as folders on disk under agents/<id>/, and
 * the sidecar is the only thing that touches them — this is the client view.
 */

export async function listAgents(): Promise<AgentSpec[]> {
  const { agents } = await request<{ agents: AgentSpec[] }>('GET', '/agents');
  return agents;
}

/** Create an empty, unbuilt agent folder. Agent Factory fills in the spec later. */
export async function createAgent(name: string): Promise<AgentSpec> {
  const { agent } = await request<{ agent: AgentSpec }>('POST', '/agents', { name });
  return agent;
}

export async function loadAgent(
  id: string
): Promise<{ agent: AgentSpec; session: AgentSession }> {
  const data = await request<{ agent: AgentSpec; session: Partial<AgentSession> }>(
    'GET',
    `/agents/${encodeURIComponent(id)}`
  );
  return { agent: data.agent, session: { ...EMPTY_SESSION, ...(data.session ?? {}) } };
}

export async function updateAgent(id: string, patch: Partial<AgentSpec>): Promise<AgentSpec> {
  const { agent } = await request<{ agent: AgentSpec }>(
    'PATCH',
    `/agents/${encodeURIComponent(id)}`,
    patch
  );
  return agent;
}

export async function saveSession(id: string, session: AgentSession): Promise<void> {
  await request('PUT', `/agents/${encodeURIComponent(id)}/session`, { session });
}

export async function deleteAgent(id: string): Promise<void> {
  await request('DELETE', `/agents/${encodeURIComponent(id)}`);
}
