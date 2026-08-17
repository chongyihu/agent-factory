import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SIDECAR_URL, type Endpoint } from './config';
import EndpointSelector from './components/EndpointSelector';
import FactoryChat, { type BuildRequest } from './components/FactoryChat';
import NameDialog from './components/NameDialog';
import PreviewPane, { type Preview } from './components/PreviewPane';
import TerminalAgent from './components/TerminalAgent';
import TopBar from './components/TopBar';
import * as library from './lib/agents';
import { mono, theme } from './lib/theme';
import { EMPTY_SESSION, type AgentSession, type AgentSpec, type SidecarHealth } from './lib/types';

const LAST_AGENT_KEY = 'agent-factory:last-agent';

const rememberLast = (id: string | null) => {
  try {
    if (id) globalThis.localStorage?.setItem(LAST_AGENT_KEY, id);
    else globalThis.localStorage?.removeItem(LAST_AGENT_KEY);
  } catch {
    /* storage unavailable — falling back to "first agent" is fine */
  }
};

const recallLast = (): string | null => {
  try {
    return globalThis.localStorage?.getItem(LAST_AGENT_KEY) ?? null;
  } catch {
    return null;
  }
};

export default function App() {
  const [agents, setAgents] = useState<AgentSpec[]>([]);
  const [current, setCurrent] = useState<AgentSpec | null>(null);
  const [session, setSession] = useState<AgentSession>(EMPTY_SESSION);
  /** Which agent `session` actually belongs to — guards against stale renders. */
  const [loadedId, setLoadedId] = useState<string | null>(null);

  const [preview, setPreview] = useState<Preview | null>(null);
  const [health, setHealth] = useState<SidecarHealth | null>(null);
  const [naming, setNaming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sessionRef = useRef<AgentSession>(EMPTY_SESSION);
  sessionRef.current = session;

  // Poll the sidecar so the status light reflects reality even if the user
  // starts or stops it after the app is already open.
  useEffect(() => {
    let alive = true;
    const check = async () => {
      try {
        const res = await fetch(`${SIDECAR_URL}/health`);
        if (alive) setHealth(await res.json());
      } catch {
        if (alive) setHealth(null);
      }
    };
    check();
    const timer = setInterval(check, 5000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const openAgent = useCallback(async (id: string) => {
    setLoadedId(null);
    setPreview(null);
    try {
      const { agent, session: loaded } = await library.loadAgent(id);
      setCurrent(agent);
      setSession(loaded);
      setLoadedId(agent.id);
      rememberLast(agent.id);
    } catch (err: any) {
      setError(err?.message ?? String(err));
    }
  }, []);

  const refresh = useCallback(async () => {
    const list = await library.listAgents();
    setAgents(list);
    return list;
  }, []);

  // Initial load: reopen whatever the user was last working on.
  useEffect(() => {
    if (!health) return;
    let done = false;
    (async () => {
      try {
        const list = await refresh();
        if (done || !list.length) return;
        const preferred = recallLast();
        const pick = list.find((a) => a.id === preferred) ?? list[0];
        await openAgent(pick.id);
      } catch (err: any) {
        setError(err?.message ?? String(err));
      }
    })();
    return () => {
      done = true;
    };
    // Runs once, as soon as the sidecar is reachable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!health]);

  const handleNew = useCallback(
    async (name: string) => {
      setNaming(false);
      try {
        const agent = await library.createAgent(name);
        await refresh();
        setCurrent(agent);
        setSession(EMPTY_SESSION);
        setLoadedId(agent.id);
        setPreview(null);
        rememberLast(agent.id);
      } catch (err: any) {
        setError(err?.message ?? String(err));
      }
    },
    [refresh]
  );

  const handleDelete = useCallback(
    async (id: string) => {
      const target = agents.find((a) => a.id === id);
      const ok =
        typeof window === 'undefined' ||
        window.confirm(
          `Delete “${target?.name ?? id}”?\n\nThis removes agents/${id} and everything in its workspace. This cannot be undone.`
        );
      if (!ok) return;

      try {
        await library.deleteAgent(id);
        const list = await refresh();
        if (current?.id === id) {
          if (list.length) {
            await openAgent(list[0].id);
          } else {
            setCurrent(null);
            setSession(EMPTY_SESSION);
            setLoadedId(null);
            setPreview(null);
            rememberLast(null);
          }
        }
      } catch (err: any) {
        setError(err?.message ?? String(err));
      }
    },
    [agents, current, refresh, openAgent]
  );

  /** Agent Factory finished designing the current agent. */
  const handleBuild = useCallback(
    async (build: BuildRequest) => {
      if (!current) throw new Error('No agent selected.');
      const updated = await library.updateAgent(current.id, {
        ...build,
        built: true,
        builtAt: Date.now(),
      });
      setCurrent(updated);
      // A rebuilt agent is a different agent: start its terminal fresh.
      const next: AgentSession = { ...sessionRef.current, terminal: null };
      setSession(next);
      await library.saveSession(updated.id, next);
      await refresh();
    },
    [current, refresh]
  );

  const persistSlice = useCallback(
    (patch: Partial<AgentSession>) => {
      if (!current) return;
      const next = { ...sessionRef.current, ...patch };
      sessionRef.current = next;
      setSession(next);
      library.saveSession(current.id, next).catch((err) => setError(err?.message ?? String(err)));
    },
    [current]
  );

  const handleEndpoint = useCallback(
    async (endpoint: Endpoint) => {
      if (!current) return;
      setCurrent({ ...current, endpoint }); // optimistic: the toggle should feel instant
      try {
        await library.updateAgent(current.id, { endpoint });
        await refresh();
      } catch (err: any) {
        setError(err?.message ?? String(err));
      }
    },
    [current, refresh]
  );

  const ready = current && loadedId === current.id;

  return (
    <View style={styles.root}>
      <StatusBar style="light" />

      <TopBar
        agents={agents}
        current={current}
        onNew={() => setNaming(true)}
        onSelect={openAgent}
        onDelete={handleDelete}
      />

      {!health && (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>
            Sidecar unreachable at {SIDECAR_URL} — start it with `npm run sidecar`. Agents cannot be
            loaded or run until it is up.
          </Text>
        </View>
      )}

      {health && !health.hasApiKey && (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>
            ANTHROPIC_API_KEY is not set. Put it in a .env file at the project root as
            `ANTHROPIC_API_KEY=sk-ant-...` (or export it), then restart the sidecar.
          </Text>
        </View>
      )}

      {error && (
        <View style={[styles.banner, styles.bannerError]}>
          <Text style={styles.bannerText} onPress={() => setError(null)}>
            {error}  (tap to dismiss)
          </Text>
        </View>
      )}

      <View style={styles.body}>
        <View style={styles.left}>
          {ready ? (
            <FactoryChat
              key={current.id}
              agent={current}
              initial={session.factory}
              onBuild={handleBuild}
              onSetEndpoint={handleEndpoint}
              onPersist={(factory) => persistSlice({ factory })}
              onNew={() => setNaming(true)}
            />
          ) : (
            <FactoryChat
              agent={null}
              initial={null}
              onBuild={async () => {}}
              onSetEndpoint={async () => {}}
              onPersist={() => {}}
              onNew={() => setNaming(true)}
            />
          )}
        </View>

        <View style={styles.right}>
          <View style={styles.terminal}>
            <TerminalAgent
              key={ready ? `${current.id}:${current.builtAt ?? 0}` : 'none'}
              agent={ready ? current : null}
              initial={ready ? session.terminal : null}
              health={health}
              onPreview={setPreview}
              onPersist={(terminal) => persistSlice({ terminal })}
            />
          </View>

          {preview && (
            <View style={styles.preview}>
              <PreviewPane preview={preview} onClose={() => setPreview(null)} />
            </View>
          )}

          <EndpointSelector agent={ready ? current : null} onChange={handleEndpoint} health={health} />
        </View>
      </View>

      <NameDialog visible={naming} onCancel={() => setNaming(false)} onSubmit={handleNew} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.bg },
  body: { flex: 1, flexDirection: 'row' },
  left: { width: 400, minWidth: 320, borderRightWidth: 1, borderRightColor: theme.border },
  right: { flex: 1 },
  terminal: { flex: 1, minHeight: 200 },
  preview: { flex: 1, minHeight: 200, borderTopWidth: 1, borderTopColor: theme.border },
  banner: { backgroundColor: '#3A2612', paddingHorizontal: 14, paddingVertical: 7 },
  bannerError: { backgroundColor: '#40200F' },
  bannerText: { color: theme.yellow, fontFamily: mono, fontSize: 11.5, lineHeight: 17 },
});
