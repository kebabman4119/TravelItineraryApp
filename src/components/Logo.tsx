/**
 * The brand mark: a map pin on a terracotta tile. Same drawing as the app icon
 * (assets/brand/logo.svg), so the header, favicon and home-screen icon match.
 */
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { View } from 'react-native';

import { Text } from './Text';
import { colors, fonts } from './theme';

/** The app's name as people see it. One place to change it. */
export const APP_NAME = 'Wayside';

export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32" accessibilityElementsHidden importantForAccessibility="no">
      <Rect width={32} height={32} rx={9} fill={colors.primary} />
      <Circle cx={23.5} cy={9} r={3.2} fill={colors.sun} />
      <Path d="M16 7c-4.4 0-8 3.4-8 7.7 0 5.6 8 11.3 8 11.3s8-5.7 8-11.3C24 10.4 20.4 7 16 7z" fill="#FFFFFF" />
      <Circle cx={16} cy={14.6} r={3.2} fill={colors.primary} />
    </Svg>
  );
}

/** Logo and name, for the home screen header. */
export function Wordmark() {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }} accessibilityRole="header" accessibilityLabel={APP_NAME}>
      <LogoMark />
      <Text style={{ fontFamily: fonts.display, fontSize: 22, color: colors.text, marginLeft: 8, letterSpacing: -0.3 }}>{APP_NAME}</Text>
    </View>
  );
}
