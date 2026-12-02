import { SymbolView } from 'expo-symbols';
import { useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import type { AiModule } from './aiModules';
import { colors } from './theme';

type Props = { origin: string; modules: readonly AiModule[]; disabled: boolean };

export default function AiModulesPanel({ origin, modules, disabled }: Props) {
  const opening = useRef(false);
  const [busy, setBusy] = useState<AiModule['key'] | null>(null);
  const [error, setError] = useState('');

  async function openModule(module: AiModule) {
    if (disabled || opening.current) return;
    opening.current = true;
    setBusy(module.key);
    setError('');
    try {
      await Linking.openURL(`${origin}/?mobileModule=${module.key}`);
    } catch {
      setError(`Не удалось открыть ${module.title}. Попробуйте ещё раз.`);
    } finally {
      opening.current = false;
      setBusy(null);
    }
  }

  return (
    <View style={styles.panel}>
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      {modules.map((module) => (
        <Pressable key={module.key} accessibilityRole="link" accessibilityLabel={module.title}
          accessibilityHint={`${module.description}. Открывается в браузере.`}
          accessibilityState={{ disabled: disabled || busy !== null, busy: busy === module.key }}
          disabled={disabled || busy !== null} onPress={() => void openModule(module)}
          style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
          <View style={styles.icon}>
            <SymbolView name={module.icon} size={21} tintColor={colors.link} accessible={false} />
          </View>
          <View style={styles.labels}>
            <Text style={styles.title}>{module.title}</Text>
            <Text style={styles.description}>{module.description}</Text>
          </View>
          <SymbolView name="arrow.up.right" size={15} tintColor={colors.link} accessible={false} />
        </Pressable>
      ))}
      <Text style={styles.help}>
        Модули открываются в браузере. Если откроется главная Workspace, выберите нужный пункт в меню «ИИ-модули».
      </Text>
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
  help: { color: colors.muted, fontSize: 13, marginHorizontal: 8, marginTop: 4 },
  error: { color: colors.error, fontSize: 14, marginHorizontal: 8 },
});
