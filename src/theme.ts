import { DynamicColorIOS } from 'react-native';

export const themedColor = (light: string, dark: string) => DynamicColorIOS({ light, dark });

export const colors = {
  navy: themedColor('#293A55', '#E4EBF7'),
  turquoise: themedColor('#0091A8', '#58CDDC'),
  link: themedColor('#006779', '#81DEEA'),
  ink: themedColor('#203149', '#ECF2F8'),
  muted: themedColor('#52647B', '#AABBCB'),
  canvas: themedColor('#F3F7F7', '#111C27'),
  surface: themedColor('#FFFFFF', '#1C2A36'),
  line: themedColor('#D5E1E1', '#344653'),
  selected: themedColor('#E5F3F4', '#24424D'),
  error: themedColor('#A12624', '#FFACA9'),
} as const;

export const layout = {
  inset: 16,
  groupGap: 24,
  rowGap: 8,
  card: 20,
  control: 16,
  target: 44,
} as const;
