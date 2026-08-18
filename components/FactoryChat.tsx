import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { ENDPOINTS, FACTORY_MODEL, type Endpoint } from '../config';
import { runAgentTurn } from '../lib/agentLoop';
import type { ApiMessage } from '../lib/anthropic';
import { CREATE_AGENT_TOOL, FACTORY_TOOLS, factorySystemPrompt } from '../lib/factoryPrompt';
import { mono, sans, theme } from '../lib/theme';
import { ALL_TOOL_NAMES, executeTool, type ToolName } from '../lib/tools';
import { newKey, type AgentSpec, type AgentSession, type Bubble } from '../lib/types';

/** What Agent Factory produces. The name is not its to choose. */
export type BuildRequest = {
  description: string;
  system_prompt: string;
  greeting: string;
  tools: ToolName[];
};

function welcomeFor(agent: AgentSpec): Bubble {
  return {
    key: newKey(),
    role: 'assistant',
    text: `“${agent.name}” is an empty canvas. Tell me what it should do and I'll build it.\n\nIt gets its own folder at agents/${agent.id}, and whatever it makes lives there. It can write files, run shell commands, fetch the web, and render live HTML previews — I'll grant whichever of those the job needs.`,
  };
}

export default function FactoryChat({
  agent,
  initial,
  onBuild,
  onSetEndpoint,
  onPersist,
  onNew,
}: {
  agent: AgentSpec | null;
  initial: AgentSession['factory'];
  onBuild: (build: BuildRequest) => Promise<void>;
  onSetEndpoint: (endpoint: Endpoint) => Promise<void>;
  onPersist: (factory: AgentSession['factory']) => void;
  onNew: () => void;
}) {
  const [bubbles, setBubbles] = useState<Bubble[]>(
    () => initial?.bubbles ?? (agent ? [welcomeFor(agent)] : [])
  );
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const historyRef = useRef<ApiMessage[]>(initial?.history ?? []);
  const bubblesRef = useRef<Bubble[]>(bubbles);
  const scrollRef = useRef<ScrollView>(null);

  const push = useCallback((b: Bubble) => {
    setBubbles((prev) => {
      const next = [...prev, b];
      bubblesRef.current = next;
      return next;
    });
    requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
  }, []);

  const persist = useCallback(() => {
    onPersist({ history: historyRef.current, bubbles: bubblesRef.current });
  }, [onPersist]);

  const send = useCallback(async () => {
    const text = input.trim();
    if (!text || busy || !agent) return;

    setInput('');
    setBusy(true);
    push({ key: newKey(), role: 'user', text });
    historyRef.current = [...historyRef.current, { role: 'user', content: text }];

    try {
      const produced = await runAgentTurn({
        model: FACTORY_MODEL,
        system: factorySystemPrompt(agent),
        messages: historyRef.current,
        tools: [CREATE_AGENT_TOOL, ...FACTORY_TOOLS],
        onEvent: (event) => {
          if (event.type === 'text') {
            push({ key: newKey(), role: 'assistant', text: event.text.trim() });
          } else if (event.type === 'error') {
            push({ key: newKey(), role: 'event', text: event.message });
          }
        },
        handleTool: async (name, toolInput: any) => {
          // Tier changes must not go through create_agent: rebuilding would
          // reset the agent's terminal. This only touches `endpoint`.
          if (name === 'set_endpoint') {
            const next = toolInput.endpoint as Endpoint;
            if (!ENDPOINTS[next]) throw new Error(`Unknown endpoint: ${toolInput.endpoint}`);

            if (agent.endpoint === next) {
              return `"${agent.name}" is already on ${next}. Nothing changed — tell the user it is already on that tier.`;
            }

            const from = agent.endpoint;
            await onSetEndpoint(next);
            push({
              key: newKey(),
              role: 'event',
              text: `⇄  ${from} → ${next}${toolInput.reason ? ` — ${toolInput.reason}` : ''}`,
            });

            return `Switched "${agent.name}" from ${from} to ${next}. Its conversation, workspace, skills and tools are untouched, and the change applies to its next message. Confirm this to the user in one or two sentences and name the tradeoff — refer to the tier as ${next}, never by any underlying model name.`;
          }

          // Skills and tools the Factory writes go into the agent's folder, the
          // same place the agent would write its own.
          if (name === 'write_skill' || name === 'write_tool') {
            const result = await executeTool(name, toolInput, {
              agentId: agent.id,
              onPreview: () => {},
            });
            push({
              key: newKey(),
              role: 'event',
              text:
                name === 'write_skill'
                  ? `📄  skill: ${toolInput.name}`
                  : `🔧  tool: ${toolInput.name}`,
            });
            return result;
          }

          if (name !== 'create_agent') throw new Error(`Unknown tool: ${name}`);

          const tools = (toolInput.tools ?? []).filter((t: string) =>
            ALL_TOOL_NAMES.includes(t as ToolName)
          ) as ToolName[];

          await onBuild({
            description: toolInput.description,
            system_prompt: toolInput.system_prompt,
            greeting: toolInput.greeting,
            tools,
          });

          push({
            key: newKey(),
            role: 'event',
            text: `⚙  Built “${agent.name}” — ${tools.length ? tools.join(', ') : 'no tools'}`,
          });

          return `Agent "${agent.name}" is now live in the terminal pane with tools: ${
            tools.join(', ') || 'none'
          }. Tell the user it is ready and suggest a good first command.`;
        },
      });

      historyRef.current = [...historyRef.current, ...produced];
    } catch (err: any) {
      push({ key: newKey(), role: 'event', text: `Error: ${err?.message ?? String(err)}` });
    } finally {
      setBusy(false);
      persist();
    }
  }, [input, busy, agent, push, onBuild, onSetEndpoint, persist]);

  if (!agent) {
    return (
      <View style={[styles.root, styles.blank]}>
        <Text style={styles.blankTitle}>no agent selected</Text>
        <Text style={styles.blankBody}>
          Every agent lives in its own folder with its own workspace.{'\n'}Start one to begin.
        </Text>
        <Pressable style={styles.blankBtn} onPress={onNew}>
          <Text style={styles.blankBtnText}>＋ New agent</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.title}>BUILD</Text>
        <Text style={styles.subtitle} numberOfLines={1}>
          {agent.name}
        </Text>
      </View>

      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
      >
        {bubbles.map((b) => {
          if (b.role === 'event') {
            return (
              <Text key={b.key} style={styles.event}>
                {b.text}
              </Text>
            );
          }
          const isUser = b.role === 'user';
          return (
            <View key={b.key} style={[styles.bubble, isUser ? styles.userBubble : styles.botBubble]}>
              <Text style={[styles.bubbleText, isUser && styles.userBubbleText]} selectable>
                {b.text}
              </Text>
            </View>
          );
        })}
        {busy && (
          <View style={styles.thinking}>
            <ActivityIndicator size="small" color={theme.accent} />
            <Text style={styles.thinkingText}>thinking…</Text>
          </View>
        )}
      </ScrollView>

      <View style={styles.composer}>
        <TextInput
          style={styles.input}
          value={input}
          onChangeText={setInput}
          placeholder={
            agent.built ? 'refine this agent…' : `describe what “${agent.name}” should do`
          }
          placeholderTextColor={theme.textFaint}
          multiline
          onKeyPress={(e: any) => {
            if (e.nativeEvent.key === 'Enter' && !e.nativeEvent.shiftKey) {
              e.preventDefault?.();
              send();
            }
          }}
        />
        <Pressable
          style={[styles.sendBtn, (busy || !input.trim()) && styles.sendBtnOff]}
          onPress={send}
          disabled={busy || !input.trim()}
        >
          <Text style={styles.sendBtnText}>Send</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.panel },
  blank: { alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
  blankTitle: { color: theme.textDim, fontFamily: mono, fontSize: 13, letterSpacing: 1.5 },
  blankBody: {
    color: theme.textFaint,
    fontFamily: sans,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 20,
  },
  blankBtn: {
    marginTop: 6,
    backgroundColor: theme.accent,
    borderRadius: 7,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  blankBtnText: { color: theme.bg, fontFamily: sans, fontSize: 13, fontWeight: '600' },
  header: {
    paddingHorizontal: 18,
    paddingTop: 13,
    paddingBottom: 11,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  title: { color: theme.accent, fontFamily: mono, fontSize: 11, letterSpacing: 2.5 },
  subtitle: { color: theme.textDim, fontFamily: sans, fontSize: 13, marginTop: 3 },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, gap: 10 },
  bubble: { borderRadius: 10, paddingVertical: 10, paddingHorizontal: 13, maxWidth: '92%' },
  userBubble: { backgroundColor: theme.accentDim, alignSelf: 'flex-end' },
  botBubble: { backgroundColor: theme.panelAlt, alignSelf: 'flex-start' },
  bubbleText: { color: theme.text, fontFamily: sans, fontSize: 14, lineHeight: 21 },
  userBubbleText: { color: '#FFEEDD' },
  event: {
    color: theme.green,
    fontFamily: mono,
    fontSize: 12,
    alignSelf: 'center',
    paddingVertical: 2,
  },
  thinking: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 4 },
  thinkingText: { color: theme.textFaint, fontFamily: mono, fontSize: 12 },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: theme.border,
  },
  input: {
    flex: 1,
    minHeight: 42,
    maxHeight: 140,
    backgroundColor: theme.bg,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.border,
    paddingHorizontal: 12,
    paddingVertical: 11,
    color: theme.text,
    fontFamily: sans,
    fontSize: 14,
    outlineWidth: 0,
  },
  sendBtn: {
    backgroundColor: theme.accent,
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  sendBtnOff: { opacity: 0.35 },
  sendBtnText: { color: theme.bg, fontFamily: sans, fontSize: 13, fontWeight: '600' },
});
