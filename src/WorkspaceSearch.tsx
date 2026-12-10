import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EdgeBackModal } from './EdgeBack';
import { colors } from './theme';
import type { Workspace } from './workspace';
import { searchText, searchWorkspaceNavigation, type WorkspaceNavigationGroup, type WorkspaceNavigationItem } from './workspaceSections';

export type SearchTarget = { kind: 'section'; item: WorkspaceNavigationItem } | { kind: 'task' | 'chat'; id: string };
type Result = { key: string; title: string; detail: string; icon: SFSymbol; target: SearchTarget };

export default function WorkspaceSearch({ visible, workspace, groups, onClose, onDismiss, onSelect }: {
  visible: boolean; workspace: Workspace | null; groups: readonly WorkspaceNavigationGroup[];
  onClose: () => void; onDismiss: () => void; onSelect: (target: SearchTarget) => void;
}) {
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const normalized = searchText(query);
  const filtered = searchWorkspaceNavigation(groups, normalized);
  const results: Result[] = filtered.flatMap(group => group.items.map(item => ({
    key: item.key, title: item.title, detail: group.title, icon: item.icon, target: { kind: 'section', item },
  })));

  if (normalized) {
    for (const task of workspace?.tasks ?? []) {
      if ([task.title, task.project].some(value => searchText(value).includes(normalized))) results.push({
        key: 'task:' + task.id, title: task.title, detail: task.project ? 'Задача · ' + task.project : 'Задача',
        icon: 'checklist', target: { kind: 'task', id: task.id },
      });
    }
    for (const chat of workspace?.messenger?.chats ?? []) {
      if (searchText(chat.title).includes(normalized)) results.push({
        key: 'chat:' + chat.id, title: chat.title, detail: 'Чат',
        icon: 'bubble.left', target: { kind: 'chat', id: chat.id },
      });
    }
  }

  return <EdgeBackModal visible={visible} animationType="slide" presentationStyle="pageSheet"
    onRequestClose={onClose} onDismiss={() => { setQuery(''); onDismiss(); }}>
    <View accessibilityViewIsModal style={styles.page}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>Поиск в Workspace</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Закрыть поиск" onPress={onClose} style={styles.close}>
          <SymbolView name="xmark" size={17} tintColor={colors.ink} accessible={false} />
        </Pressable>
      </View>
      <TextInput accessibilityLabel="Поиск в Workspace" placeholder="Раздел, задача или чат" placeholderTextColor={colors.muted}
        autoCorrect={false} autoFocus clearButtonMode="while-editing" returnKeyType="search"
        value={query} onChangeText={setQuery} style={styles.input} />
      <FlatList contentContainerStyle={[styles.results, { paddingBottom: insets.bottom + 20 }]}
        data={results} keyExtractor={item => item.key} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        ListEmptyComponent={<Text style={styles.detail}>По этому запросу ничего не найдено.</Text>}
        renderItem={({ item }) => <Pressable accessibilityRole="button" accessibilityLabel={item.title} accessibilityHint={item.detail}
          onPress={() => onSelect(item.target)}
          style={({ pressed }) => [styles.result, pressed && styles.pressed]}>
          <SymbolView name={item.icon} size={19} tintColor={colors.link} accessible={false} />
          <View style={styles.copy}><Text style={styles.label}>{item.title}</Text><Text style={styles.detail}>{item.detail}</Text></View>
        </Pressable>} />
    </View>
  </EdgeBackModal>;
}

const styles = StyleSheet.create({
  page: { backgroundColor: colors.canvas, flex: 1, paddingHorizontal: 16 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  title: { flex: 1, color: colors.ink, fontSize: 22, fontWeight: '800' },
  close: { height: 44, width: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: colors.surface },
  input: { borderRadius: 14, backgroundColor: colors.surface, color: colors.ink, minHeight: 48, padding: 10, fontSize: 16 },
  results: { paddingVertical: 10, gap: 6 },
  result: { minHeight: 52, padding: 10, gap: 10, flexDirection: 'row', alignItems: 'center', borderRadius: 12, backgroundColor: colors.surface },
  pressed: { backgroundColor: colors.selected },
  copy: { flex: 1, gap: 2 },
  label: { fontSize: 15, color: colors.ink, fontWeight: '700' },
  detail: { fontSize: 13, color: colors.muted },
});
