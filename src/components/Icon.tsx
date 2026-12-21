/**
 * The app's icon set: Lucide line icons (lucide.dev, ISC license), drawn with react-native-svg.
 * Icons are imported one by one so the bundle only carries the ones listed here.
 * Icons are decorative by default: the text or accessibilityLabel next to them carries the meaning.
 */
import type { ComponentType } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { View } from 'react-native';
import type { TransitVehicle } from '../core/types';
import ListOrdered from 'lucide-react-native/icons/list-ordered';
import Bookmark from 'lucide-react-native/icons/bookmark';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import CalendarDays from 'lucide-react-native/icons/calendar-days';
import Utensils from 'lucide-react-native/icons/utensils';
import Landmark from 'lucide-react-native/icons/landmark';
import Umbrella from 'lucide-react-native/icons/umbrella';
import ShoppingBag from 'lucide-react-native/icons/shopping-bag';
import Moon from 'lucide-react-native/icons/moon';
import Trees from 'lucide-react-native/icons/trees';
import Palette from 'lucide-react-native/icons/palette';
import Store from 'lucide-react-native/icons/store';
import Camera from 'lucide-react-native/icons/camera';
import Building2 from 'lucide-react-native/icons/building-2';
import Frame from 'lucide-react-native/icons/frame';
import X from 'lucide-react-native/icons/x';
import Heart from 'lucide-react-native/icons/heart';
import Star from 'lucide-react-native/icons/star';
import Undo2 from 'lucide-react-native/icons/undo-2';
import Search from 'lucide-react-native/icons/search';
import MapPin from 'lucide-react-native/icons/map-pin';
import Plane from 'lucide-react-native/icons/plane';
import ArrowRight from 'lucide-react-native/icons/arrow-right';
import ArrowLeft from 'lucide-react-native/icons/arrow-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import ChevronUp from 'lucide-react-native/icons/chevron-up';
import Clock from 'lucide-react-native/icons/clock';
import Wallet from 'lucide-react-native/icons/wallet';
import Footprints from 'lucide-react-native/icons/footprints';
import Sun from 'lucide-react-native/icons/sun';
import Sunset from 'lucide-react-native/icons/sunset';
import Hourglass from 'lucide-react-native/icons/hourglass';
import Share from 'lucide-react-native/icons/share';
import Info from 'lucide-react-native/icons/info';
import Check from 'lucide-react-native/icons/check';
import TriangleAlert from 'lucide-react-native/icons/triangle-alert';
import LocateFixed from 'lucide-react-native/icons/locate-fixed';
import Radio from 'lucide-react-native/icons/radio';
import SkipForward from 'lucide-react-native/icons/skip-forward';
import CalendarClock from 'lucide-react-native/icons/calendar-clock';
import CircleAlert from 'lucide-react-native/icons/circle-alert';
import ShieldCheck from 'lucide-react-native/icons/shield-check';
import ShieldAlert from 'lucide-react-native/icons/shield-alert';
import Shield from 'lucide-react-native/icons/shield';
import ShieldQuestion from 'lucide-react-native/icons/shield-question';
import House from 'lucide-react-native/icons/house';
import RotateCcw from 'lucide-react-native/icons/rotate-ccw';
import ExternalLink from 'lucide-react-native/icons/external-link';
import CloudRain from 'lucide-react-native/icons/cloud-rain';
import Plus from 'lucide-react-native/icons/plus';
import Minus from 'lucide-react-native/icons/minus';
import Trash2 from 'lucide-react-native/icons/trash-2';
import Pencil from 'lucide-react-native/icons/pencil';
import Calendar from 'lucide-react-native/icons/calendar';
import Ticket from 'lucide-react-native/icons/ticket';
import Map from 'lucide-react-native/icons/map';
import Navigation from 'lucide-react-native/icons/navigation';
import Download from 'lucide-react-native/icons/download';
import Link from 'lucide-react-native/icons/link';
import Sparkles from 'lucide-react-native/icons/sparkles';
import Coffee from 'lucide-react-native/icons/coffee';
import Bus from 'lucide-react-native/icons/bus';
import NotebookPen from 'lucide-react-native/icons/notebook-pen';
import ListChecks from 'lucide-react-native/icons/list-checks';
import Compass from 'lucide-react-native/icons/compass';
import ArrowUp from 'lucide-react-native/icons/arrow-up';
import ArrowDown from 'lucide-react-native/icons/arrow-down';
import Repeat from 'lucide-react-native/icons/repeat';
import Image from 'lucide-react-native/icons/image';
import ArrowLeftRight from 'lucide-react-native/icons/arrow-left-right';
import TramFront from 'lucide-react-native/icons/tram-front';
import TrainFront from 'lucide-react-native/icons/train-front';
import TrainFrontTunnel from 'lucide-react-native/icons/train-front-tunnel';
import Ship from 'lucide-react-native/icons/ship';
import CarTaxiFront from 'lucide-react-native/icons/car-taxi-front';

import { colors } from './theme';

type LucideProps = { size?: number; color?: string; strokeWidth?: number; fill?: string };

const ICONS = {
  'utensils': Utensils,
  'landmark': Landmark,
  'umbrella': Umbrella,
  'shopping-bag': ShoppingBag,
  'moon': Moon,
  'trees': Trees,
  'palette': Palette,
  'store': Store,
  'camera': Camera,
  'building-2': Building2,
  'frame': Frame,
  'x': X,
  'heart': Heart,
  'star': Star,
  'undo-2': Undo2,
  'search': Search,
  'map-pin': MapPin,
  'plane': Plane,
  'arrow-right': ArrowRight,
  'arrow-left': ArrowLeft,
  'chevron-right': ChevronRight,
  'chevron-down': ChevronDown,
  'chevron-up': ChevronUp,
  'clock': Clock,
  'wallet': Wallet,
  'footprints': Footprints,
  'sun': Sun,
  'sunset': Sunset,
  'hourglass': Hourglass,
  'share': Share,
  'info': Info,
  'check': Check,
  'triangle-alert': TriangleAlert,
  'circle-alert': CircleAlert,
  'shield-check': ShieldCheck,
  'shield-alert': ShieldAlert,
  'shield': Shield,
  'shield-question': ShieldQuestion,
  'house': House,
  'rotate-ccw': RotateCcw,
  'external-link': ExternalLink,
  'cloud-rain': CloudRain,
  'plus': Plus,
  'minus': Minus,
  'trash-2': Trash2,
  'pencil': Pencil,
  'calendar': Calendar,
  'ticket': Ticket,
  'map': Map,
  'navigation': Navigation,
  'download': Download,
  'link': Link,
  'sparkles': Sparkles,
  'coffee': Coffee,
  'bus': Bus,
  'notebook-pen': NotebookPen,
  'list-checks': ListChecks,
  'compass': Compass,
  'arrow-up': ArrowUp,
  'arrow-down': ArrowDown,
  'repeat': Repeat,
  'image': Image,
  'arrow-left-right': ArrowLeftRight,
  'tram-front': TramFront,
  'train-front': TrainFront,
  'train-front-tunnel': TrainFrontTunnel,
  'ship': Ship,
  'car-taxi-front': CarTaxiFront,
  'locate-fixed': LocateFixed,
  'radio': Radio,
  'skip-forward': SkipForward,
  'calendar-clock': CalendarClock,
  'list-ordered': ListOrdered,
  'bookmark': Bookmark,
  'chevron-left': ChevronLeft,
  'calendar-days': CalendarDays,
} satisfies Record<string, ComponentType<LucideProps>>;

export type IconName = keyof typeof ICONS;

/** Line icon for each kind of ride (the core's emoji stay in shared text). */
export const VEHICLE_ICON: Record<TransitVehicle, IconName> = {
  subway: 'train-front-tunnel',
  light_rail: 'tram-front',
  train: 'train-front',
  monorail: 'train-front',
  tram: 'tram-front',
  bus: 'bus',
  trolleybus: 'bus',
  ferry: 'ship',
};


export function Icon({
  name,
  size = 20,
  color = colors.text,
  strokeWidth = 2,
  fill,
  style,
}: {
  name: IconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
  /** Fill the shape too (a solid heart or star). */
  fill?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const C = ICONS[name] as ComponentType<LucideProps>;
  return (
    <View style={style} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none">
      <C size={size} color={color} strokeWidth={strokeWidth} fill={fill ?? 'none'} />
    </View>
  );
}
