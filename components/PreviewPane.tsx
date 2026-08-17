import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { mono, theme } from '../lib/theme';

export type Preview = { url: string; title: string };

/**
 * Live preview of whatever the agent last rendered.
 *
 * The sidecar serves previews over real HTTP from the workspace, so relative
 * assets resolve and "pop out" opens the same page in a normal browser tab.
 */
export default function PreviewPane({
  preview,
  onClose,
}: {
  preview: Preview;
  onClose: () => void;
}) {
  const [nonce, setNonce] = useState(0);

  const open = () => {
    if (typeof window !== 'undefined') window.open(preview.url, '_blank', 'noopener');
  };

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.title} numberOfLines={1}>
          ▸ {preview.title}
        </Text>
        <Pressable onPress={() => setNonce((n) => n + 1)} style={styles.btn}>
          <Text style={styles.btnText}>reload</Text>
        </Pressable>
        <Pressable onPress={open} style={styles.btn}>
          <Text style={styles.btnText}>pop out ↗</Text>
        </Pressable>
        <Pressable onPress={onClose} style={styles.btn}>
          <Text style={styles.btnText}>✕</Text>
        </Pressable>
      </View>
      <View style={styles.frameWrap}>
        {React.createElement('iframe', {
          key: `${preview.url}#${nonce}`,
          src: preview.url,
          style: { width: '100%', height: '100%', border: 'none', background: '#fff' },
          sandbox: 'allow-scripts allow-forms allow-popups allow-same-origin',
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.panel },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
    backgroundColor: theme.panelAlt,
  },
  title: { flex: 1, color: theme.cyan, fontFamily: mono, fontSize: 12 },
  btn: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  btnText: { color: theme.textDim, fontFamily: mono, fontSize: 11 },
  frameWrap: { flex: 1, backgroundColor: '#fff' },
});
