import React, { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { mono, sans, theme } from '../lib/theme';

/** Asks for the new agent's name. That name becomes its folder on disk. */
export default function NameDialog({
  visible,
  onCancel,
  onSubmit,
}: {
  visible: boolean;
  onCancel: () => void;
  onSubmit: (name: string) => void;
}) {
  const [name, setName] = useState('');
  const inputRef = useRef<TextInput>(null);

  useEffect(() => {
    if (visible) {
      setName('');
      // Autofocus has to wait for the modal to actually mount.
      const t = setTimeout(() => inputRef.current?.focus(), 60);
      return () => clearTimeout(t);
    }
  }, [visible]);

  const submit = () => {
    const trimmed = name.trim();
    if (trimmed) onSubmit(trimmed);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={styles.backdrop} onPress={onCancel}>
        <Pressable style={styles.card} onPress={(e) => e.stopPropagation()}>
          <Text style={styles.title}>New agent</Text>
          <Text style={styles.hint}>
            Name it, then describe what it should do in the chat panel.
          </Text>
          <TextInput
            ref={inputRef}
            style={styles.input}
            value={name}
            onChangeText={setName}
            placeholder="e.g. HTML Design Agent"
            placeholderTextColor={theme.textFaint}
            onSubmitEditing={submit}
            returnKeyType="done"
          />
          <View style={styles.row}>
            <Pressable style={styles.cancel} onPress={onCancel}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              style={[styles.create, !name.trim() && styles.disabled]}
              onPress={submit}
              disabled={!name.trim()}
            >
              <Text style={styles.createText}>Create</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    width: 420,
    maxWidth: '90%',
    backgroundColor: theme.panel,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.borderBright,
    padding: 22,
    gap: 12,
  },
  title: { color: theme.text, fontFamily: sans, fontSize: 17, fontWeight: '600' },
  hint: { color: theme.textDim, fontFamily: sans, fontSize: 13, lineHeight: 19 },
  input: {
    backgroundColor: theme.bg,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
    color: theme.text,
    fontFamily: sans,
    fontSize: 14,
    outlineWidth: 0,
  },
  row: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 4 },
  cancel: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 7 },
  cancelText: { color: theme.textDim, fontFamily: sans, fontSize: 13 },
  create: {
    backgroundColor: theme.accent,
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 7,
  },
  createText: { color: theme.bg, fontFamily: sans, fontSize: 13, fontWeight: '600' },
  disabled: { opacity: 0.35 },
});
