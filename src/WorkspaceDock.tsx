import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedEffect, useWorkspaceTheme } from './WorkspaceAppearance';
import { colors, themedColor } from './theme';

type Tab = { title: string; compactTitle?: string; icon: SFSymbol; selected?: boolean; disabled?: boolean; open: () => void };

export default function WorkspaceDock({ home, homeSelected, messengerSelected, messengerEnabled, onHome, onSearch, onMessenger, onProfile }: {
  home: 'teamOverview' | 'home' | undefined; homeSelected: boolean; messengerSelected: boolean; messengerEnabled: boolean;
  onHome: () => void; onSearch: () => void; onMessenger: () => void; onProfile: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 350 || fontScale >= 1.35;
  const reduced = useReducedEffect('transparency');
  const { scheme } = useWorkspaceTheme();
  const glass = !reduced && isGlassEffectAPIAvailable() && isLiquidGlassAvailable();
  const tabs: Tab[] = [
    { title: home === 'teamOverview' ? 'Обзор команды' : 'Главная', icon: home === 'teamOverview' ? 'person.2' : 'house',
      compactTitle: home === 'teamOverview' ? 'Команда' : undefined, selected: homeSelected, disabled: !home, open: onHome },
    { title: 'Поиск', icon: 'magnifyingglass', open: onSearch },
    { title: 'Мессенджер', compactTitle: 'Чаты', icon: 'bubble.left.and.bubble.right',
      selected: messengerSelected, disabled: !messengerEnabled, open: onMessenger },
    { title: 'Профиль', icon: 'person.crop.circle', open: onProfile },
  ];

  return <View style={[styles.footer, { paddingBottom: insets.bottom + 5, paddingLeft: insets.left + 12, paddingRight: insets.right + 12 }]}>
    <View style={styles.dock}>
      {glass ? <GlassView pointerEvents="none" glassEffectStyle="regular" colorScheme={scheme}
        style={[StyleSheet.absoluteFill, styles.glass]} /> : <View style={[StyleSheet.absoluteFill, styles.fallback]} />}
      {tabs.map(tab => <Pressable key={tab.title} accessibilityRole="tab" accessibilityLabel={tab.title}
        accessibilityState={{ selected: tab.selected, disabled: tab.disabled }} disabled={tab.disabled}
        onPress={tab.open}
        style={({ pressed }) => [styles.button, tab.selected && styles.selected, pressed && styles.pressed, tab.disabled && styles.disabled]}>
        <SymbolView name={tab.icon} size={21} tintColor={tab.selected ? colors.link : colors.navy} accessible={false} />
        <Text numberOfLines={compact ? 1 : 2} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={2}
          style={[styles.label, tab.selected && styles.selectedLabel]}>{compact ? tab.compactTitle ?? tab.title : tab.title}</Text>
      </Pressable>)}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  footer: { paddingTop: 5, backgroundColor: colors.canvas, alignItems: 'center' },
  dock: {
    flexDirection: 'row', width: '100%', maxWidth: 520, alignItems: 'stretch',
    borderRadius: 32, padding: 4, columnGap: 4, minHeight: 62,
    shadowColor: '#10243B', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.16, shadowRadius: 12,
  },
  glass: { borderRadius: 32 },
  fallback: { borderRadius: 32, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  button: { flex: 1, minHeight: 49, alignItems: 'center', justifyContent: 'center', paddingVertical: 4, paddingHorizontal: 2, gap: 3, borderRadius: 27 },
  selected: { backgroundColor: themedColor('rgba(17, 113, 130, 0.14)', 'rgba(100, 216, 231, 0.16)') },
  selectedLabel: { color: colors.link, fontWeight: '800' },
  pressed: { opacity: 0.7 },
  label: { color: colors.navy, textAlign: 'center', fontSize: 10, fontWeight: '700' },
  disabled: { opacity: 0.42 },
});
