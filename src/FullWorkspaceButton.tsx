import { Pressable, StyleSheet, Text } from 'react-native';
import { colors } from './theme';

export default function FullWorkspaceButton({ disabled, onPress }: {
  disabled: boolean;
  onPress: () => void;
}) {
  return <Pressable accessibilityRole="button" accessibilityHint="Открывает полную версию раздела внутри приложения"
    accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.button, (pressed || disabled) && styles.dimmed]}>
    <Text style={styles.label}>Все действия</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  button: { flexShrink: 1, minHeight: 44, justifyContent: 'center', paddingHorizontal: 7 },
  label: { color: colors.link, fontWeight: '700', fontSize: 14 },
  dimmed: { opacity: 0.5 },
});
