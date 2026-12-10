import { DynamicColorIOS } from 'react-native';

export const themedColor = (light: string, dark: string) => DynamicColorIOS({ light, dark });

export const colors = {
  navy: themedColor('#293A55', '#E4EBF7'),
  turquoise: themedColor('#0091A8', '#58CDDC'),
  link: themedColor('#006779', '#81DEEA'),
  ink: themedColor('#203149', '#ECF2F8'),
  muted: themedColor('#52647B', '#AABBCB'),
  canvas: themedColor('#F2F6F6', '#111C27'),
  surface: themedColor('#FFFFFF', '#1C2A36'),
  line: themedColor('#CDDADD', '#344653'),
  selected: themedColor('#E5F3F4', '#24424D'),
  error: themedColor('#A12624', '#FFACA9'),
} as const;
