import { registerRootComponent } from 'expo';
import { createElement } from 'react';
import { initialWindowMetrics, SafeAreaProvider } from 'react-native-safe-area-context';
import App from './src/App';

function Root() {
  return createElement(SafeAreaProvider, { initialMetrics: initialWindowMetrics }, createElement(App));
}

registerRootComponent(Root);
