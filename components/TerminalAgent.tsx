import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { ENDPOINTS } from '../config';
import { describeToolCall, runAgentTurn } from '../lib/agentLoop';
import type { ApiMessage } from '../lib/anthropic';
import { loadCapabilities, renderCustomTools, renderSkills } from '../lib/capabilities';
import { mono, sans, theme } from '../lib/theme';
import { executeTool, toolsForApi } from '../lib/tools';
import {
  EMPTY_CAPABILITIES,
  newKey,
  type AgentSession,
  type AgentSpec,
  type Capabilities,
  type SidecarHealth,
  type TerminalLine,
} from '../lib/types';

/** Tell the agent what machine it is actually standing on. */
function environmentBrief(agent: AgentSpec, health: SidecarHealth | null): string {
  const shell = health
    ? health.platform === 'win32'
      ? `Windows shell (${health.shell})`
      : health.shell
    : 'the system shell';
  const runtimes = health?.runtimes?.length ? health.runtimes.join(', ') : 'node';
  return `

## Your environment

Your tools execute for real on the user's machine.
- Operating system: ${health?.platform ?? 'unknown'}
- Shell for \`run_command\`: ${shell}
- Script runtimes available for \`write_tool\`: ${runtimes}
- Your working directory: ${agent.workspace}

This directory is yours alone — no other agent shares it. Relative paths resolve against it, and \`run_command\` runs there by default. Prefer relative paths and keep your work inside it unless the user names somewhere else.`;
}

function openingLines(agent: AgentSpec): TerminalLine[] {
  return [
    { key: newKey(), kind: 'system', text: `● ${agent.name} — ${agent.description}` },
    { key: newKey(), kind: 'system', text: `  tools: ${agent.tools.join(', ') || 'none'}` },
    { key: newKey(), kind: 'system', text: `  cwd:   ${agent.workspace}` },
    { key: newKey(), kind: 'output', text: agent.greeting },
  ];
}

export default function TerminalAgent({
  agent,
  initial,
  health,
  onPreview,
  onPersist,
}: {
  agent: AgentSpec | null;
  initial: AgentSession['terminal'];
  health: SidecarHealth | null;
  onPreview: (p: { url: string; title: string }) => void;
  onPersist: (terminal: AgentSession['terminal']) => void;
}) {
  const [lines, setLines] = useState<TerminalLine[]>(
    () => initial?.lines ?? (agent?.built ? openingLines(agent) : [])
  );
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [caps, setCaps] = useState<Capabilities>(EMPTY_CAPABILITIES);
  const historyRef = useRef<ApiMessage[]>(initial?.history ?? []);
  const linesRef = useRef<TerminalLine[]>(lines);
  const scrollRef = useRef<ScrollView>(null);
  const inputRef = useRef<TextInput>(null);

  // Show what this agent has taught itself, and keep it current.
  useEffect(() => {
    if (!agent?.built) return;
    let alive = true;
    loadCapabilities(agent.id).then((c) => alive && setCaps(c));
    return () => {
      alive = false;
    };
  }, [agent?.id, agent?.built]);

  const commit = useCallback((updater: (prev: TerminalLine[]) => TerminalLine[]) => {
    setLines((prev) => {
      const next = updater(prev);
      linesRef.current = next;
      return next;
    });
  }, []);

  const addLine = useCallback(
    (line: TerminalLine) => commit((prev) => [...prev, line]),
    [commit]
  );

  const send = useCallback(async () => {
    const text = input.trim();
    if (!text || busy || !agent?.built) return;

    setInput('');
    setBusy(true);
    addLine({ key: newKey(), kind: 'input', text });
    historyRef.current = [...historyRef.current, { role: 'user', content: text }];

    try {
      // Read skills and self-defined tools fresh, so anything the agent wrote
      // on its previous turn is available on this one.
      const current = await loadCapabilities(agent.id);
      setCaps(current);

      const produced = await runAgentTurn({
        model: ENDPOINTS[agent.endpoint].model,
        system:
          agent.system_prompt +
          environmentBrief(agent, health) +
          renderSkills(current.skills) +
          renderCustomTools(current.tools),
        messages: historyRef.current,
        tools: toolsForApi(agent.tools, current.tools),
        handleTool: (name, toolInput) =>
          executeTool(name, toolInput, {
            agentId: agent.id,
            onPreview,
            onCapabilitiesChanged: () => {
              loadCapabilities(agent.id).then(setCaps);
            },
          }),
        onEvent: (event) => {
          switch (event.type) {
            case 'text':
              addLine({ key: newKey(), kind: 'output', text: event.text.trim() });
              break;
            case 'tool_start':
              addLine({
                key: newKey(),
                kind: 'tool',
                toolId: event.id,
                name: event.name,
                detail: describeToolCall(event.name, event.input),
                status: 'running',
              });
              break;
            case 'tool_end':
              commit((prev) =>
                prev.map((l) =>
                  l.kind === 'tool' && l.toolId === event.id
                    ? { ...l, status: event.ok ? 'ok' : 'error' }
                    : l
                )
              );
              if (!event.ok) addLine({ key: newKey(), kind: 'error', text: event.summary });
              break;
            case 'error':
              addLine({ key: newKey(), kind: 'error', text: event.message });
              break;
          }
        },
      });
      historyRef.current = [...historyRef.current, ...produced];
    } catch (err: any) {
      addLine({ key: newKey(), kind: 'error', text: err?.message ?? String(err) });
    } finally {
      setBusy(false);
      onPersist({ history: historyRef.current, lines: linesRef.current });
      loadCapabilities(agent.id).then(setCaps);
      inputRef.current?.focus();
    }
  }, [input, busy, agent, health, addLine, commit, onPreview, onPersist]);

  if (!agent) {
    return (
      <View style={[styles.root, styles.empty]}>
        <Text style={styles.emptyTitle}>no agent loaded</Text>
      </View>
    );
  }

  if (!agent.built) {
    return (
      <View style={[styles.root, styles.empty]}>
        <Text style={styles.emptyTitle}>{agent.name.toLowerCase()} — not built yet</Text>
        <Text style={styles.emptyBody}>
          Describe what this agent should do in the chat panel.{'\n'}It will boot into this
          terminal.
        </Text>
        <Text style={styles.emptyPath}>agents/{agent.id}</Text>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <View style={styles.dots}>
          <View style={[styles.dot, { backgroundColor: theme.red }]} />
          <View style={[styles.dot, { backgroundColor: theme.yellow }]} />
          <View style={[styles.dot, { backgroundColor: theme.green }]} />
        </View>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {agent.name}
        </Text>
        {(caps.skills.length > 0 || caps.tools.length > 0) && (
          <Text style={styles.headerCaps}>
            {caps.skills.length ? `${caps.skills.length} skill${caps.skills.length > 1 ? 's' : ''}` : ''}
            {caps.skills.length && caps.tools.length ? ' · ' : ''}
            {caps.tools.length ? `${caps.tools.length} own tool${caps.tools.length > 1 ? 's' : ''}` : ''}
          </Text>
        )}
        <Text style={styles.headerModel}>{ENDPOINTS[agent.endpoint].label}</Text>
      </View>

      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
      >
        {lines.map((line) => {
          if (line.kind === 'tool') {
            const glyph = line.status === 'running' ? '◌' : line.status === 'ok' ? '✓' : '✗';
            const color =
              line.status === 'running'
                ? theme.textDim
                : line.status === 'ok'
                ? theme.cyan
                : theme.red;
            return (
              <Text key={line.key} style={[styles.toolLine, { color }]} selectable>
                {glyph} {line.name}
                {line.detail ? <Text style={styles.toolDetail}>{`  ${line.detail}`}</Text> : null}
              </Text>
            );
          }
          switch (line.kind) {
            case 'system':
              return (
                <Text key={line.key} style={styles.system} selectable>
                  {line.text}
                </Text>
              );
            case 'input':
              return (
                <Text key={line.key} style={styles.inputLine} selectable>
                  <Text style={styles.prompt}>{'> '}</Text>
                  {line.text}
                </Text>
              );
            case 'output':
              return (
                <Text key={line.key} style={styles.output} selectable>
                  {line.text}
                </Text>
              );
            case 'error':
              return (
                <Text key={line.key} style={styles.errorLine} selectable>
                  ✗ {line.text}
                </Text>
              );
          }
        })}
        {busy && <Text style={styles.busy}>◌ working…</Text>}
      </ScrollView>

      <View style={styles.composer}>
        <Text style={styles.prompt}>{'>'}</Text>
        <TextInput
          ref={inputRef}
          style={styles.input}
          value={input}
          onChangeText={setInput}
          placeholder={busy ? 'agent is working…' : 'talk to the agent'}
          placeholderTextColor={theme.textFaint}
          editable={!busy}
          onSubmitEditing={send}
          returnKeyType="send"
          blurOnSubmit={false}
        />
        <Pressable
          style={[styles.runBtn, (busy || !input.trim()) && styles.runBtnOff]}
          onPress={send}
          disabled={busy || !input.trim()}
        >
          <Text style={styles.runBtnText}>Run</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.bg },
  empty: { alignItems: 'center', justifyContent: 'center', gap: 8, padding: 20 },
  emptyTitle: { color: theme.textDim, fontFamily: mono, fontSize: 13, letterSpacing: 1.2 },
  emptyBody: {
    color: theme.textFaint,
    fontFamily: sans,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 20,
  },
  emptyPath: { color: theme.textFaint, fontFamily: mono, fontSize: 11, marginTop: 4 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    backgroundColor: theme.panelAlt,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 10, height: 10, borderRadius: 5, opacity: 0.85 },
  headerTitle: { flex: 1, color: theme.text, fontFamily: mono, fontSize: 12 },
  headerCaps: { color: theme.green, fontFamily: mono, fontSize: 10.5 },
  headerModel: { color: theme.magenta, fontFamily: mono, fontSize: 11 },
  scroll: { flex: 1 },
  scrollContent: { padding: 14, gap: 4 },
  system: { color: theme.green, fontFamily: mono, fontSize: 12.5, lineHeight: 19 },
  prompt: { color: theme.green, fontFamily: mono, fontSize: 13 },
  inputLine: { color: theme.text, fontFamily: mono, fontSize: 13, lineHeight: 20, marginTop: 6 },
  output: { color: theme.text, fontFamily: mono, fontSize: 13, lineHeight: 20 },
  toolLine: { fontFamily: mono, fontSize: 12.5, lineHeight: 19 },
  toolDetail: { color: theme.textDim },
  errorLine: { color: theme.red, fontFamily: mono, fontSize: 12.5, lineHeight: 19 },
  busy: { color: theme.textDim, fontFamily: mono, fontSize: 12.5, marginTop: 4 },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: theme.border,
    backgroundColor: theme.panel,
  },
  input: {
    flex: 1,
    color: theme.text,
    fontFamily: mono,
    fontSize: 13,
    paddingVertical: 6,
    outlineWidth: 0,
  },
  runBtn: {
    borderWidth: 1,
    borderColor: theme.borderBright,
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  runBtnOff: { opacity: 0.35 },
  runBtnText: { color: theme.textDim, fontFamily: mono, fontSize: 12 },
});
