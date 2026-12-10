import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Keyboard, KeyboardAvoidingView, Pressable, StyleSheet, useWindowDimensions } from 'react-native';
import { EdgeBackModal } from './EdgeBack';
import { useReducedEffect } from './WorkspaceAppearance';
import { colors } from './theme';

type Props = {
  side?: 'left' | 'right';
  visible: boolean;
  onClose: () => void;
  onDismiss?: () => void;
  children: (dismiss: (after?: () => void) => void) => ReactNode;
};

export function WorkspaceDrawer({ side = 'left', visible, onClose, onDismiss, children }: Props) {
  const { width } = useWindowDimensions();
  const drawerWidth = Math.min(width * 0.88, 388);
  const [progress] = useState(() => new Animated.Value(0));
  const closing = useRef(false);
  const reducedMotion = useReducedEffect('motion');
  const right = side === 'right';

  useEffect(() => () => { progress.stopAnimation(); }, [progress]);

  function animate(open: boolean, onDone?: () => void) {
    const toValue = open ? 1 : 0;
    if (reducedMotion) {
      progress.setValue(toValue);
      onDone?.();
      return;
    }
    Animated.timing(progress, {
      toValue, duration: open ? 245 : 190, easing: Easing.out(Easing.cubic), useNativeDriver: true,
    }).start(({ finished }) => { if (finished) onDone?.(); });
  }

  function dismiss(after: () => void = onClose) {
    if (closing.current) return;
    closing.current = true;
    Keyboard.dismiss();
    animate(false, after);
  }

  return <EdgeBackModal visible={visible} transparent animationType="none" onRequestClose={() => dismiss()}
    onShow={() => { closing.current = false; animate(true); }} onDismiss={onDismiss}>
    <KeyboardAvoidingView behavior="padding" style={styles.overlay}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.scrim, { opacity: progress }]} />
      <Pressable accessible={false} onPress={() => dismiss()} style={StyleSheet.absoluteFill} />
      <Animated.View accessibilityViewIsModal style={[styles.panel, {
        alignSelf: right ? 'flex-end' : 'flex-start', width: drawerWidth,
        shadowOffset: { width: right ? -6 : 6, height: 0 },
        transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [right ? drawerWidth : -drawerWidth, 0] }) }],
      }]}>
        {children(dismiss)}
      </Animated.View>
    </KeyboardAvoidingView>
  </EdgeBackModal>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1 },
  scrim: { backgroundColor: 'rgba(14, 31, 48, 0.58)' },
  panel: { flex: 1, backgroundColor: colors.surface, shadowColor: '#142533', shadowOpacity: 0.18, shadowRadius: 16 },
});
