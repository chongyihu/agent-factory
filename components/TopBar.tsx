import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { mono, sans, theme } from '../lib/theme';
import type { AgentSpec } from '../lib/types';

function timeAgo(ts: number): string {
  const mins = Math.floor((Date.now() - ts) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export default function TopBar({
  agents,
  current,
  onNew,
  onSelect,
  onDelete,
}: {
  agents: AgentSpec[];
  current: AgentSpec | null;
  onNew: () => void;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <View style={styles.bar}>
      <Text style={styles.brand}>AGENT FACTORY</Text>

      <Pressable style={styles.newBtn} onPress={onNew}>
        <Text style={styles.newBtnText}>＋ New</Text>
      </Pressable>

      <Pressable style={styles.agentsBtn} onPress={() => setMenuOpen(true)}>
        <Text style={styles.agentsBtnText}>
          Agents{agents.length ? ` (${agents.length})` : ''} ▾
        </Text>
      </Pressable>

      <View style={styles.spacer} />

      {current && (
        <View style={styles.currentWrap}>
          <View
            style={[styles.builtDot, { backgroundColor: current.built ? theme.green : theme.yellow }]}
          />
          <Text style={styles.currentName} numberOfLines={1}>
            {current.name}
          </Text>
          <Text style={styles.currentPath} numberOfLines={1}>
            agents/{current.id}
          </Text>
        </View>
      )}

      <Modal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setMenuOpen(false)}>
          <Pressable style={styles.menu} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.menuTitle}>Your agents</Text>
            {!agents.length && (
              <Text style={styles.menuEmpty}>
                No agents yet. Click ＋ New to make your first one.
              </Text>
            )}
            <ScrollView style={styles.menuScroll}>
              {agents.map((a) => {
                const active = a.id === current?.id;
                return (
                  <View key={a.id} style={[styles.item, active && styles.itemActive]}>
                    <Pressable
                      style={styles.itemMain}
                      onPress={() => {
                        setMenuOpen(false);
                        if (!active) onSelect(a.id);
                      }}
                    >
                      <View style={styles.itemHead}>
                        <View
                          style={[
                            styles.builtDot,
                            { backgroundColor: a.built ? theme.green : theme.yellow },
                          ]}
                        />
                        <Text style={[styles.itemName, active && styles.itemNameActive]} numberOfLines={1}>
                          {a.name}
                        </Text>
                        <Text style={styles.itemMeta}>{timeAgo(a.createdAt)}</Text>
                      </View>
                      <Text style={styles.itemDesc} numberOfLines={2}>
                        {a.built ? a.description : 'Not built yet — describe it in the chat panel.'}
                      </Text>
                      <Text style={styles.itemPath} numberOfLines={1}>
                        agents/{a.id}
                        {a.built && a.tools.length ? `  ·  ${a.tools.length} tools` : ''}
                      </Text>
                    </Pressable>
                    <Pressable style={styles.del} onPress={() => onDelete(a.id)}>
                      <Text style={styles.delText}>✕</Text>
                    </Pressable>
                  </View>
                );
              })}
            </ScrollView>
            <Pressable
              style={styles.menuNew}
              onPress={() => {
                setMenuOpen(false);
                onNew();
              }}
            >
              <Text style={styles.menuNewText}>＋ New agent</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 9,
    backgroundColor: theme.panelAlt,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  brand: { color: theme.accent, fontFamily: mono, fontSize: 12, letterSpacing: 2.5, marginRight: 6 },
  newBtn: {
    backgroundColor: theme.accent,
    borderRadius: 6,
    paddingHorizontal: 13,
    paddingVertical: 6,
  },
  newBtnText: { color: theme.bg, fontFamily: sans, fontSize: 13, fontWeight: '600' },
  agentsBtn: {
    borderWidth: 1,
    borderColor: theme.borderBright,
    borderRadius: 6,
    paddingHorizontal: 13,
    paddingVertical: 6,
  },
  agentsBtnText: { color: theme.text, fontFamily: sans, fontSize: 13 },
  spacer: { flex: 1 },
  currentWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '45%' },
  builtDot: { width: 7, height: 7, borderRadius: 4 },
  currentName: { color: theme.text, fontFamily: sans, fontSize: 13, flexShrink: 1 },
  currentPath: { color: theme.textFaint, fontFamily: mono, fontSize: 11, flexShrink: 1 },

  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', paddingTop: 46, paddingLeft: 140 },
  menu: {
    width: 400,
    maxHeight: 460,
    backgroundColor: theme.panel,
    borderWidth: 1,
    borderColor: theme.borderBright,
    borderRadius: 10,
    padding: 10,
    gap: 6,
  },
  menuTitle: {
    color: theme.textDim,
    fontFamily: mono,
    fontSize: 11,
    letterSpacing: 1.6,
    paddingHorizontal: 6,
    paddingTop: 2,
  },
  menuEmpty: {
    color: theme.textFaint,
    fontFamily: sans,
    fontSize: 13,
    padding: 12,
    lineHeight: 19,
  },
  menuScroll: { maxHeight: 340 },
  item: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: 7,
    marginBottom: 4,
  },
  itemActive: { backgroundColor: theme.panelAlt },
  itemMain: { flex: 1, padding: 9, gap: 3 },
  itemHead: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  itemName: { color: theme.text, fontFamily: sans, fontSize: 13.5, flexShrink: 1 },
  itemNameActive: { color: theme.accent, fontWeight: '600' },
  itemMeta: { color: theme.textFaint, fontFamily: mono, fontSize: 10.5, marginLeft: 'auto' },
  itemDesc: { color: theme.textDim, fontFamily: sans, fontSize: 12, lineHeight: 17 },
  itemPath: { color: theme.textFaint, fontFamily: mono, fontSize: 10.5 },
  del: { padding: 9 },
  delText: { color: theme.textFaint, fontFamily: mono, fontSize: 12 },
  menuNew: {
    borderTopWidth: 1,
    borderTopColor: theme.border,
    paddingTop: 9,
    paddingBottom: 3,
    paddingHorizontal: 9,
  },
  menuNewText: { color: theme.accent, fontFamily: sans, fontSize: 13 },
});
