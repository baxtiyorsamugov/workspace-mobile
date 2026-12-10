import { registerRootComponent } from 'expo';
import { createElement } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { initialWindowMetrics, SafeAreaProvider } from 'react-native-safe-area-context';
import App from './src/App';
import { WorkspaceAppearance } from './src/WorkspaceAppearance';

function Root() {
  return createElement(GestureHandlerRootView, { style: { flex: 1 } },
    createElement(SafeAreaProvider, { initialMetrics: initialWindowMetrics },
      createElement(WorkspaceAppearance, null, createElement(App))));
}

registerRootComponent(Root);
