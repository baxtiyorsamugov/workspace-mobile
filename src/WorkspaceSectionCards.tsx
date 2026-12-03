import { SymbolView, type SFSymbol } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from './theme';

type SectionCard = { key: string; title: string; description: string; icon: SFSymbol };

export default function WorkspaceSectionCards<T extends SectionCard>({ sections, disabled, onOpen }: {
  sections: readonly T[]; disabled: boolean; onOpen: (section: T) => void;
}) {
  return (
    <View style={styles.panel}>
      {sections.map((module) => (
        <Pressable key={module.key} accessibilityRole="button" accessibilityLabel={module.title}
          accessibilityHint={module.description} accessibilityState={{ disabled }}
          disabled={disabled} onPress={() => onOpen(module)}
          style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
          <View style={styles.icon}>
            <SymbolView name={module.icon} size={21} tintColor={colors.link} accessible={false} />
          </View>
          <View style={styles.labels}>
            <Text style={styles.title}>{module.title}</Text>
            <Text style={styles.description}>{module.description}</Text>
          </View>
          <SymbolView name="chevron.right" size={15} tintColor={colors.link} accessible={false} />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: 8 },
  card: {
    flexDirection: 'row', alignItems: 'center', minHeight: 68, gap: 12,
    borderRadius: 14, borderWidth: 1, borderColor: colors.line,
    backgroundColor: colors.surface, paddingHorizontal: 12, paddingVertical: 10,
  },
  pressed: { backgroundColor: colors.selected },
  icon: {
    width: 42, height: 42, borderRadius: 11, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.selected,
  },
  labels: { flex: 1, gap: 4 },
  title: { color: colors.ink, fontSize: 16, fontWeight: '700' },
  description: { color: colors.muted, fontSize: 13 },
});
