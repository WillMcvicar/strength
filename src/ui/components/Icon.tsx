// Icon (DESIGN §2.3 `lucide-react-native`): the app's line icons, drawn rather than typed, so they
// look the same on every phone. Always decorative: the control or text beside one carries the
// name (§7.17). Each is imported by path, so the bundle holds only these.
import ArrowDown from 'lucide-react-native/icons/arrow-down';
import ArrowLeftRight from 'lucide-react-native/icons/arrow-left-right';
import ArrowUp from 'lucide-react-native/icons/arrow-up';
import CalendarDays from 'lucide-react-native/icons/calendar-days';
import Check from 'lucide-react-native/icons/check';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import ClipboardList from 'lucide-react-native/icons/clipboard-list';
import Delete from 'lucide-react-native/icons/delete';
import Dumbbell from 'lucide-react-native/icons/dumbbell';
import Ellipsis from 'lucide-react-native/icons/ellipsis';
import Flag from 'lucide-react-native/icons/flag';
import Clock from 'lucide-react-native/icons/clock';
import Info from 'lucide-react-native/icons/info';
import LibraryBig from 'lucide-react-native/icons/library-big';
import Lock from 'lucide-react-native/icons/lock';
import Menu from 'lucide-react-native/icons/menu';
import Minus from 'lucide-react-native/icons/minus';
import Pencil from 'lucide-react-native/icons/pencil';
import Plus from 'lucide-react-native/icons/plus';
import Settings from 'lucide-react-native/icons/settings';
import Star from 'lucide-react-native/icons/star';
import TrendingUp from 'lucide-react-native/icons/trending-up';
import X from 'lucide-react-native/icons/x';
import { View } from 'react-native';

const ICONS = {
  back: ChevronLeft,
  calendar: CalendarDays,
  check: Check,
  close: X,
  delete: Delete,
  down: ArrowDown,
  dumbbell: Dumbbell,
  edit: Pencil,
  flag: Flag,
  forward: ChevronRight,
  history: Clock,
  info: Info,
  library: LibraryBig,
  lock: Lock,
  menu: Menu,
  minus: Minus,
  more: Ellipsis,
  plan: ClipboardList,
  plus: Plus,
  progress: TrendingUp,
  settings: Settings,
  star: Star,
  swap: ArrowLeftRight,
  up: ArrowUp,
} as const;

export type IconName = keyof typeof ICONS;

export interface IconProps {
  name: IconName;
  color: string;
  size?: number;
  strokeWidth?: number;
}

export function Icon({ name, color, size = 22, strokeWidth = 2 }: IconProps) {
  const Glyph = ICONS[name];
  return (
    <View testID={`icon-${name}`} importantForAccessibility="no-hide-descendants" aria-hidden>
      <Glyph color={color} size={size} strokeWidth={strokeWidth} />
    </View>
  );
}
