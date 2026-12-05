import type { ConfigContext } from 'expo/config';

export default ({ config }: ConfigContext) => ({
  ...config,
  plugins: [
    ...(config.plugins ?? []),
    ['expo-notifications', {
      mode: process.env.WORKSPACE_APNS_ENVIRONMENT === 'production' ? 'production' : 'development',
    }] as [string, { mode: 'development' | 'production' }],
  ],
});
