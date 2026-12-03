import { createContext, useContext, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { Alert, Modal, StyleSheet, View, type ModalProps, type StyleProp, type ViewStyle } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import { finishesBackSwipe } from './swipeBack';

type BackAction = () => void;
const SectionBack = createContext<RefObject<BackAction | null> | null>(null);

export function useSectionBack(active: boolean, onBack: BackAction) {
  const handler = useContext(SectionBack);
  useLayoutEffect(() => {
    if (!active || !handler) return;
    handler.current = onBack;
    return () => {
      if (handler.current === onBack) handler.current = null;
    };
  }, [active, handler, onBack]);
}

function EdgeBackGesture({ children, onBack, style }: {
  children: ReactNode;
  onBack: BackAction;
  style?: StyleProp<ViewStyle>;
}) {
  const gesture = usePanGesture({
    hitSlop: { left: 0, width: 24 },
    minPointers: 1,
    maxPointers: 1,
    activeOffsetX: 16,
    failOffsetX: -12,
    failOffsetY: [-13, 13],
    runOnJS: true,
    onDeactivate: ({ canceled, translationX, translationY, velocityX }) => {
      if (!canceled && finishesBackSwipe(translationX, translationY, velocityX)) onBack();
    },
  });

  return <GestureDetector gesture={gesture}>
    <View collapsable={false} style={[styles.fill, style]}>{children}</View>
  </GestureDetector>;
}

export function WorkspaceBack({ children, onBack, style }: {
  children: ReactNode;
  onBack: BackAction;
  style?: StyleProp<ViewStyle>;
}) {
  const detailBack = useRef<BackAction | null>(null);

  return <SectionBack.Provider value={detailBack}>
    <EdgeBackGesture onBack={() => (detailBack.current ?? onBack)()} style={style}>
      {children}
    </EdgeBackGesture>
  </SectionBack.Provider>;
}

export function EdgeBackModal({ children, onRequestClose, onSwipeBack = onRequestClose, ...props }:
  ModalProps & { onRequestClose: BackAction; onSwipeBack?: BackAction }) {
  return <Modal {...props} onRequestClose={onRequestClose}>
    <GestureHandlerRootView style={styles.fill}>
      <EdgeBackGesture onBack={onSwipeBack}>{children}</EdgeBackGesture>
    </GestureHandlerRootView>
  </Modal>;
}

export function closeUnsavedForm(changed: boolean, close: BackAction) {
  if (!changed) {
    close();
    return;
  }
  Alert.alert('Закрыть без сохранения?', 'Введённые изменения будут потеряны.', [
    { text: 'Остаться', style: 'cancel' },
    { text: 'Закрыть', style: 'destructive', onPress: close },
  ]);
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
