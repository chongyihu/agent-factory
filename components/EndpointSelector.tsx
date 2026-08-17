import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { DEFAULT_ENDPOINT, ENDPOINTS, type Endpoint } from '../config';
import { mono, sans, theme } from '../lib/theme';
import type { AgentSpec, SidecarHealth } from '../lib/types';

const ORDER: Endpoint[] = ['oi/lite', 'oi/standard'];

/** Picks the model tier for the selected agent. Stored per agent, on disk. */
export default function EndpointSelector({
  agent,
  onChange,
  health,
}: {
  agent: AgentSpec | null;
  onChange: (e: Endpoint) => void;
  health: SidecarHealth | null;
}) {
  const value = agent?.endpoint ?? DEFAULT_ENDPOINT;

  return (
    <View style={styles.root}>
      <View style={styles.topRow}>
        <Text style={styles.label}>ENDPOINT</Text>
        <View style={styles.status}>
          <View style={[styles.statusDot, { backgroundColor: health ? theme.green : theme.red }]} />
          <Text style={styles.statusText} numberOfLines={1}>
            {health ? `sidecar up · ${health.agentsDir}` : 'sidecar down — run `npm run sidecar`'}
          </Text>
        </View>
      </View>

      <View style={styles.options}>
        {ORDER.map((key) => {
          const selected = key === value;
          const info = ENDPOINTS[key];
          return (
            <Pressable
              key={key}
              onPress={() => agent && onChange(key)}
              disabled={!agent}
              style={[styles.option, selected && styles.optionOn, !agent && styles.optionOff]}
            >
              <View style={[styles.radio, selected && styles.radioOn]}>
                {selected && <View style={styles.radioInner} />}
              </View>
              <View style={styles.optionText}>
                <Text style={[styles.optionName, selected && styles.optionNameOn]}>
                  {info.label}
                </Text>
                <Text style={styles.optionBlurb}>{info.blurb}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.footnote}>
        {agent
          ? `“${agent.name}” runs on ${ENDPOINTS[value].label}. Saved with the agent; applies to its next message.`
          : 'Select an agent to choose its tier. Agent Factory itself always runs on oi/standard.'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    padding: 14,
    backgroundColor: theme.panel,
    borderTopWidth: 1,
    borderTopColor: theme.border,
    gap: 10,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  label: { color: theme.textDim, fontFamily: mono, fontSize: 11, letterSpacing: 2 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { color: theme.textFaint, fontFamily: mono, fontSize: 10.5, flexShrink: 1 },
  options: { flexDirection: 'row', gap: 10 },
  option: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: theme.bg,
  },
  optionOn: { borderColor: theme.accent, backgroundColor: theme.panelAlt },
  optionOff: { opacity: 0.45 },
  radio: {
    width: 15,
    height: 15,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: theme.textFaint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: { borderColor: theme.accent },
  radioInner: { width: 7, height: 7, borderRadius: 4, backgroundColor: theme.accent },
  optionText: { flex: 1 },
  optionName: { color: theme.textDim, fontFamily: mono, fontSize: 13 },
  optionNameOn: { color: theme.accent },
  optionBlurb: { color: theme.textFaint, fontFamily: sans, fontSize: 11, marginTop: 2 },
  footnote: { color: theme.textFaint, fontFamily: sans, fontSize: 11, lineHeight: 16 },
});
