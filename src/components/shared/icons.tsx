/**
 * Stone AIO icon set — Phosphor (@phosphor-icons/react), clean-room.
 *
 * Foundation for the Macro-audit shell (Jack, 2026-12-31): shell / nav /
 * shared components use Phosphor only. Page lanes adopt the same set via
 * this module instead of importing lucide-react:
 *
 *   import { PhIcon, MagnifyingGlass } from '../shared/icons';
 *   <PhIcon icon={MagnifyingGlass} />            // regular weight, 20px
 *   <PhIcon icon={House} active />               // filled (active nav)
 *   <PhIcon icon={Star} weight="fill" size={16} />
 *
 * Or render a Phosphor icon directly with the house defaults:
 *   <House size={20} weight={active ? 'fill' : 'regular'} aria-hidden />
 *
 * House rules: regular weight at rest, `fill` weight for the active /
 * selected item only (never a different colour to show state), 20px in
 * the 56px rail, 16–18px in rows/menus, currentColor always.
 *
 * LUCIDE_TO_PHOSPHOR maps the lucide names pages still use to their
 * Phosphor equivalents so a lane can swap imports mechanically:
 *   Search -> MagnifyingGlass, Settings -> GearSix, Zap -> Lightning…
 * `iconForLucide('Search')` returns the component (undefined if unmapped).
 */
import type { ComponentType } from 'react';
import {
  Archive,
  ArrowBendUpLeft,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowSquareOut,
  ArrowUp,
  Bell,
  BellRinging,
  Buildings,
  CalendarBlank,
  CalendarCheck,
  CaretDown,
  CaretLeft,
  CaretRight,
  CaretUpDown,
  ChartBar,
  ChatCircle,
  ChatTeardropText,
  Check,
  CheckCircle,
  CheckSquare,
  CircleNotch,
  Clock,
  ClockCounterClockwise,
  Command,
  Copy,
  CreditCard,
  DotsThree,
  DotsThreeVertical,
  DownloadSimple,
  EnvelopeOpen,
  EnvelopeSimple,
  Eye,
  FileText,
  Folder,
  FolderSimple,
  Funnel,
  FunnelSimple,
  Gear,
  GearSix,
  GitMerge,
  Globe,
  Graph,
  Hash,
  House,
  Info,
  Key,
  Keyboard,
  Lightning,
  Link,
  List,
  ListBullets,
  Lock,
  MagnifyingGlass,
  Megaphone,
  Microphone,
  NotePencil,
  PaintBucket,
  Paperclip,
  PaperPlaneTilt,
  PencilSimple,
  Phone,
  Play,
  Plug,
  Plus,
  Question,
  Receipt,
  Robot,
  ShareNetwork,
  ShieldCheck,
  SidebarSimple,
  SignOut,
  SlidersHorizontal,
  Smiley,
  Sparkle,
  SquaresFour,
  Stack,
  Star,
  Table,
  Tag,
  Target,
  Trash,
  UploadSimple,
  Users,
  UserPlus,
  VideoCamera,
  Warning,
  WarningCircle,
  X,
  XCircle,
  type Icon,
  type IconWeight,
} from '@phosphor-icons/react';

export type { Icon, IconWeight };
/** A Phosphor icon component (the type nav/menu items should carry). */
export type StoneIcon = Icon;

export {
  Archive,
  ArrowBendUpLeft,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowSquareOut,
  ArrowUp,
  Bell,
  BellRinging,
  Buildings,
  CalendarBlank,
  CalendarCheck,
  CaretDown,
  CaretLeft,
  CaretRight,
  CaretUpDown,
  ChartBar,
  ChatCircle,
  ChatTeardropText,
  Check,
  CheckCircle,
  CheckSquare,
  CircleNotch,
  Clock,
  ClockCounterClockwise,
  Command,
  Copy,
  CreditCard,
  DotsThree,
  DotsThreeVertical,
  DownloadSimple,
  EnvelopeOpen,
  EnvelopeSimple,
  Eye,
  FileText,
  Folder,
  FolderSimple,
  Funnel,
  FunnelSimple,
  Gear,
  GearSix,
  GitMerge,
  Globe,
  Graph,
  Hash,
  House,
  Info,
  Key,
  Keyboard,
  Lightning,
  Link,
  List,
  ListBullets,
  Lock,
  MagnifyingGlass,
  Megaphone,
  Microphone,
  NotePencil,
  PaintBucket,
  Paperclip,
  PaperPlaneTilt,
  PencilSimple,
  Phone,
  Play,
  Plug,
  Plus,
  Question,
  Receipt,
  Robot,
  ShareNetwork,
  ShieldCheck,
  SidebarSimple,
  SignOut,
  SlidersHorizontal,
  Smiley,
  Sparkle,
  SquaresFour,
  Stack,
  Star,
  Table,
  Tag,
  Target,
  Trash,
  UploadSimple,
  Users,
  UserPlus,
  VideoCamera,
  Warning,
  WarningCircle,
  X,
  XCircle,
};

/**
 * One icon, house defaults. `active` switches to the filled weight —
 * that filled glyph (plus the selected background) is how the active
 * nav item reads; colour stays currentColor in both states.
 */
export function PhIcon({
  icon: IconComponent,
  active = false,
  size = 20,
  weight,
  className,
}: {
  icon: StoneIcon;
  active?: boolean;
  size?: number;
  weight?: IconWeight;
  className?: string;
}) {
  return (
    <IconComponent
      size={size}
      weight={weight ?? (active ? 'fill' : 'regular')}
      className={className}
      aria-hidden
    />
  );
}

/** Lucide name -> Phosphor component, for mechanical page-lane swaps. */
export const LUCIDE_TO_PHOSPHOR: Record<string, StoneIcon> = {
  AlignEndVertical: ChartBar,
  AppWindow: SquaresFour,
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BarChart3: ChartBar,
  Bell,
  Bot: Robot,
  Briefcase: FolderSimple,
  Building2: Buildings,
  Calendar: CalendarBlank,
  Check,
  CheckCircle,
  CheckCircle2: CheckCircle,
  CheckSquare,
  ChevronDown: CaretDown,
  ChevronLeft: CaretLeft,
  ChevronRight: CaretRight,
  ChevronsUpDown: CaretUpDown,
  Clock,
  Command,
  Copy,
  CreditCard,
  Download: DownloadSimple,
  Edit: PencilSimple,
  Eye,
  FileText,
  Filter: Funnel,
  Folder,
  GitMerge,
  Globe,
  Hash,
  History: ClockCounterClockwise,
  Home: House,
  Info,
  Key,
  Keyboard,
  LayoutDashboard: House,
  LayoutList: ListBullets,
  LifeBuoy: Question,
  Link2: Link,
  List,
  ListFilter: FunnelSimple,
  Loader2: CircleNotch,
  Lock,
  LogOut: SignOut,
  Mail: EnvelopeSimple,
  MailOpen: EnvelopeOpen,
  Megaphone,
  Menu: List,
  MessageSquare: ChatCircle,
  MessageSquareText: ChatTeardropText,
  Mic: Microphone,
  MoreHorizontal: DotsThree,
  MoreVertical: DotsThreeVertical,
  Network: Graph,
  Package: Archive,
  PaintBucket,
  PanelLeftClose: SidebarSimple,
  PanelLeftOpen: SidebarSimple,
  Paperclip,
  Pencil: PencilSimple,
  Phone,
  Play,
  Plus,
  Receipt,
  Reply: ArrowBendUpLeft,
  Search: MagnifyingGlass,
  Send: PaperPlaneTilt,
  Settings: GearSix,
  Share2: ShareNetwork,
  Shield: ShieldCheck,
  SlidersHorizontal,
  Smile: Smiley,
  Sparkles: Sparkle,
  Star,
  Table2: Table,
  Tag,
  Target,
  Trash2: Trash,
  Upload: UploadSimple,
  Users,
  Video: VideoCamera,
  AlertCircle: WarningCircle,
  AlertTriangle: Warning,
  BellRing: BellRinging,
  CalendarCheck2: CalendarCheck,
  UserPlus,
  X,
  XCircle,
  Zap: Lightning,
};

export function iconForLucide(name: string): StoneIcon | undefined {
  return LUCIDE_TO_PHOSPHOR[name];
}

/** ComponentType alias for code that stored lucide's LucideIcon type. */
export type StoneIconComponent = ComponentType<{
  size?: number;
  weight?: IconWeight;
  className?: string;
  'aria-hidden'?: boolean;
}>;
