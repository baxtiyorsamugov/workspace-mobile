import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import {
  Image, Keyboard, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EdgeBackModal } from './EdgeBack';
import type { Profile } from './auth';
import { colors } from './theme';
import {
  searchWorkspaceNavigation, type WorkspaceDestination, type WorkspaceNavigationGroup, type WorkspaceNavigationItem,
} from './workspaceSections';

type Props = {
  visible: boolean;
  groups: readonly WorkspaceNavigationGroup[];
  activeKey: WorkspaceDestination['key'] | undefined;
  profile: Profile;
  initials: string;
  unread: number;
  signingOut: boolean;
  signOutDisabled: boolean;
  signOutError: string;
  onOpen: (item: WorkspaceNavigationItem) => void;
  onClose: () => void;
  onDismiss: () => void;
  onSignOut: () => void;
};

export default function WorkspaceSidebar({
  visible, groups, activeKey, profile, initials, unread, signingOut, signOutDisabled, signOutError,
  onOpen, onClose, onDismiss, onSignOut,
}: Props) {
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const filtered = searchWorkspaceNavigation(groups, query);

  function dismiss() {
    Keyboard.dismiss();
    onClose();
  }

  return <EdgeBackModal visible={visible} transparent animationType="fade" onRequestClose={dismiss} onDismiss={() => {
    setQuery('');
    onDismiss();
  }}>
    <KeyboardAvoidingView behavior="padding" style={styles.overlay}>
      <Pressable accessible={false} onPress={dismiss} style={StyleSheet.absoluteFill} />
      <View accessibilityViewIsModal style={[styles.panel, {
        marginTop: insets.top + 4, marginBottom: insets.bottom + 4, marginLeft: Math.max(8, insets.left),
      }]}>
        <View style={styles.header}>
          <Image source={require('./assets/yuksalish-logo-white.png')} accessible accessibilityLabel="Yuksalish Workspace"
            resizeMode="contain" style={styles.logo} />
          <Pressable accessibilityRole="button" accessibilityLabel="Закрыть меню" onPress={dismiss}
            style={({ pressed }) => [styles.close, pressed && styles.closePressed]}>
            <SymbolView name="xmark" size={16} weight="semibold" tintColor={colors.surface} accessible={false} />
          </Pressable>
        </View>
        <View style={styles.search}>
          <SymbolView name="magnifyingglass" size={17} tintColor={colors.muted} accessible={false} />
          <TextInput accessibilityLabel="Поиск разделов" placeholder="Найти раздел" placeholderTextColor={colors.muted}
            value={query} onChangeText={setQuery} autoCorrect={false} returnKeyType="search"
            clearButtonMode="while-editing" style={styles.searchInput} />
        </View>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.sections}
          keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          {filtered.map(group => <View key={group.title} style={styles.group}>
            <Text accessibilityRole="header" style={styles.groupTitle}>{group.title}</Text>
            {group.items.map(item => {
              const selected = activeKey === item.key;
              const badge = item.kind === 'notifications' ? unread : 0;
              return <Pressable key={item.key} accessibilityRole="button" accessibilityState={{ selected }}
                accessibilityLabel={badge ? item.title + ', непрочитанных: ' + badge : item.title}
                onPress={() => { Keyboard.dismiss(); onOpen(item); }}
                style={({ pressed }) => [styles.row, selected && styles.selectedRow, pressed && styles.pressed]}>
                <View style={[styles.icon, selected && styles.selectedIcon]}>
                  <SymbolView name={item.icon} size={18} tintColor={selected ? colors.link : colors.muted} accessible={false} />
                </View>
                <Text style={[styles.rowTitle, selected && styles.selectedTitle]}>{item.title}</Text>
                {badge > 0 && <Text accessible={false} style={styles.badge}>{badge > 99 ? '99+' : badge}</Text>}
                {selected && <SymbolView name="checkmark" size={16} weight="semibold" tintColor={colors.link} accessible={false} />}
              </Pressable>;
            })}
          </View>)}
          {!filtered.length && <Text style={styles.groupTitle} accessibilityLiveRegion="polite">
            {query.trim() ? 'Разделы не найдены.' : 'Доступные разделы появятся после загрузки.'}
          </Text>}
        </ScrollView>
        <View style={styles.footer}>
          {!!signOutError && <Text accessibilityRole="alert" style={styles.error}>{signOutError}</Text>}
          <View style={styles.profile}>
            <View style={styles.avatar} accessible={false}><Text style={styles.initials}>{initials}</Text></View>
            <View style={styles.identity}>
              <Text numberOfLines={2} style={styles.name}>{profile.name}</Text>
              <Text numberOfLines={1} style={styles.username}>{profile.username}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={signingOut ? 'Выход…' : 'Выйти'}
              accessibilityState={{ disabled: signOutDisabled, busy: signingOut }}
              disabled={signOutDisabled} onPress={onSignOut}
              style={({ pressed }) => [styles.signOut, pressed && styles.pressed, signOutDisabled && styles.disabled]}>
              <SymbolView name="rectangle.portrait.and.arrow.right" size={19} tintColor={colors.link} accessible={false} />
            </Pressable>
          </View>
        </View>
      </View>
    </KeyboardAvoidingView>
  </EdgeBackModal>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(14, 31, 48, 0.48)' },
  panel: {
    flex: 1, width: '88%', maxWidth: 388, backgroundColor: colors.surface, borderRadius: 24, overflow: 'hidden',
  },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    paddingHorizontal: 16, paddingVertical: 10, backgroundColor: '#173B4B',
  },
  logo: { width: 144, height: 43, flexShrink: 1 },
  close: {
    width: 44, height: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#2B4D5C',
  },
  closePressed: { backgroundColor: '#3F6070' },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 46, marginHorizontal: 14, marginTop: 12,
    paddingHorizontal: 11, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line,
    backgroundColor: colors.canvas, borderRadius: 13,
  },
  searchInput: { flex: 1, minHeight: 44, color: colors.ink, fontSize: 16, paddingVertical: 7 },
  scroll: { flex: 1, marginTop: 5 },
  sections: { paddingHorizontal: 10, paddingBottom: 12, gap: 12 },
  group: { gap: 3 },
  groupTitle: { color: colors.muted, fontSize: 13, fontWeight: '700', marginHorizontal: 10, marginTop: 8, marginBottom: 3 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46, borderRadius: 12,
    paddingHorizontal: 10, paddingVertical: 6,
  },
  selectedRow: { backgroundColor: colors.selected },
  pressed: { backgroundColor: '#D8EDF0' },
  icon: { width: 27, alignItems: 'center', justifyContent: 'center' },
  selectedIcon: { backgroundColor: '#D2EBEE', borderRadius: 8, minHeight: 29 },
  rowTitle: { flex: 1, color: colors.ink, fontSize: 16, fontWeight: '500' },
  selectedTitle: { color: colors.link, fontWeight: '700' },
  badge: {
    color: colors.link, backgroundColor: colors.selected, borderRadius: 11, paddingHorizontal: 6, paddingVertical: 2,
    minWidth: 22, textAlign: 'center', fontSize: 12, fontWeight: '700',
  },
  footer: {
    backgroundColor: colors.canvas, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line,
    paddingHorizontal: 14, paddingVertical: 9,
  },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#D2EBEE' },
  initials: { color: colors.link, fontSize: 14, fontWeight: '800' },
  identity: { flex: 1, gap: 2 },
  name: { color: colors.ink, fontSize: 14, fontWeight: '700' },
  username: { color: colors.muted, fontSize: 12 },
  signOut: {
    width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface,
  },
  disabled: { opacity: 0.55 },
  error: { color: colors.error, fontSize: 13, marginBottom: 8 },
});
