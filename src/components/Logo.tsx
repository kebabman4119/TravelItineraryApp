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
    // The hide-from-screen-readers props go on a View: react-native-svg passes
    // unknown props straight to the <svg> on web, and React warns about them.
    <View style={{ width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size} viewBox="0 0 32 32">
        <Rect width={32} height={32} rx={9} fill={colors.primary} />
        <Circle cx={23.5} cy={9} r={3.2} fill={colors.sun} />
        <Path d="M16 7c-4.4 0-8 3.4-8 7.7 0 5.6 8 11.3 8 11.3s8-5.7 8-11.3C24 10.4 20.4 7 16 7z" fill="#FFFFFF" />
        <Circle cx={16} cy={14.6} r={3.2} fill={colors.primary} />
      </Svg>
    </View>
  );
}

/** Logo and name, for the home screen header. */
export function Wordmark({ light }: { light?: boolean } = {}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }} accessibilityRole="header" accessibilityLabel={APP_NAME}>
      <LogoMark />
      <Text style={{ fontFamily: fonts.display, fontSize: 22, color: light ? '#fff' : colors.text, marginLeft: 8, letterSpacing: -0.3 }}>{APP_NAME}</Text>
    </View>
  );
}
