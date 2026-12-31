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

/**
 * Lucide-name aliases (rollout 2026-12-31): every in-app page outside
 * the AI Agent / Calendar / Conversations / Inbox areas imports its
 * icons from here under the names it already used, so the whole app
 * renders Phosphor glyphs with no JSX churn. New code should import
 * the Phosphor name directly. `strokeWidth` etc. pass through to the
 * underlying SVG harmlessly.
 */
import {
  ArrowCounterClockwise as PhArrowCounterClockwise,
  ArrowDownRight as PhArrowDownRight,
  ArrowUpRight as PhArrowUpRight,
  ArrowsClockwise as PhArrowsClockwise,
  ArrowsDownUp as PhArrowsDownUp,
  BellSlash as PhBellSlash,
  Bookmark as PhBookmark,
  BracketsCurly as PhBracketsCurly,
  Brain as PhBrain,
  CalendarDots as PhCalendarDots,
  CalendarPlus as PhCalendarPlus,
  CaretUp as PhCaretUp,
  ChatsCircle as PhChatsCircle,
  Circle as PhCircle,
  ClipboardText as PhClipboardText,
  CloudArrowUp as PhCloudArrowUp,
  Code as PhCode,
  Columns as PhColumns,
  Crown as PhCrown,
  Cube as PhCube,
  CurrencyCircleDollar as PhCurrencyCircleDollar,
  CurrencyDollar as PhCurrencyDollar,
  Cursor as PhCursor,
  CursorClick as PhCursorClick,
  Database as PhDatabase,
  DeviceMobile as PhDeviceMobile,
  DotsSixVertical as PhDotsSixVertical,
  EyeSlash as PhEyeSlash,
  Flame as PhFlame,
  FloppyDisk as PhFloppyDisk,
  FlowArrow as PhFlowArrow,
  FolderOpen as PhFolderOpen,
  GitBranch as PhGitBranch,
  GitDiff as PhGitDiff,
  GithubLogo as PhGithubLogo,
  Image as PhImage,
  LinkBreak as PhLinkBreak,
  ListChecks as PhListChecks,
  ListNumbers as PhListNumbers,
  MagicWand as PhMagicWand,
  MapPin as PhMapPin,
  Minus as PhMinus,
  Monitor as PhMonitor,
  MonitorPlay as PhMonitorPlay,
  Note as PhNote,
  Palette as PhPalette,
  Pause as PhPause,
  PauseCircle as PhPauseCircle,
  PencilLine as PhPencilLine,
  PlayCircle as PhPlayCircle,
  PlugsConnected as PhPlugsConnected,
  Pulse as PhPulse,
  QrCode as PhQrCode,
  Quotes as PhQuotes,
  Repeat as PhRepeat,
  Rocket as PhRocket,
  ShieldWarning as PhShieldWarning,
  SplitHorizontal as PhSplitHorizontal,
  Square as PhSquare,
  Terminal as PhTerminal,
  TestTube as PhTestTube,
  TextB as PhTextB,
  TextHOne as PhTextHOne,
  TextHThree as PhTextHThree,
  TextHTwo as PhTextHTwo,
  TextItalic as PhTextItalic,
  TextStrikethrough as PhTextStrikethrough,
  ThumbsUp as PhThumbsUp,
  Timer as PhTimer,
  Tray as PhTray,
  TrendDown as PhTrendDown,
  TrendUp as PhTrendUp,
  Trophy as PhTrophy,
  User as PhUser,
  UserCheck as PhUserCheck,
  UserMinus as PhUserMinus,
  Wallet as PhWallet,
  Wrench as PhWrench,
} from '@phosphor-icons/react';
export const Activity = PhPulse;
export const AlertCircle = WarningCircle;
export const AlertTriangle = Warning;
export const ArrowDownRight = PhArrowDownRight;
export const ArrowUpDown = PhArrowsDownUp;
export const ArrowUpRight = PhArrowUpRight;
export const BarChart2 = ChartBar;
export const BarChart3 = ChartBar;
export const BellOff = PhBellSlash;
export const BellRing = BellRinging;
export const Bold = PhTextB;
export const Bookmark = PhBookmark;
export const Bot = Robot;
export const Box = PhCube;
export const Braces = PhBracketsCurly;
export const Brain = PhBrain;
export const Briefcase = FolderSimple;
export const Building = Buildings;
export const Building2 = Buildings;
export const Calendar = CalendarBlank;
export const CalendarClock = CalendarCheck;
export const CalendarDays = PhCalendarDots;
export const CalendarPlus = PhCalendarPlus;
export const CheckCircle2 = CheckCircle;
export const ChevronDown = CaretDown;
export const ChevronLeft = CaretLeft;
export const ChevronRight = CaretRight;
export const ChevronUp = PhCaretUp;
export const ChevronsUpDown = CaretUpDown;
export const Circle = PhCircle;
export const CircleDollarSign = PhCurrencyCircleDollar;
export const ClipboardList = PhClipboardText;
export const Code = PhCode;
export const Columns = PhColumns;
export const Crown = PhCrown;
export const Database = PhDatabase;
export const DollarSign = PhCurrencyDollar;
export const Download = DownloadSimple;
export const Edit2 = PencilSimple;
export const Edit3 = PhPencilLine;
export const ExternalLink = ArrowSquareOut;
export const EyeOff = PhEyeSlash;
export const Filter = Funnel;
export const Flame = PhFlame;
export const FolderOpen = PhFolderOpen;
export const GitBranch = PhGitBranch;
export const GitCompare = PhGitDiff;
export const Github = PhGithubLogo;
export const GripVertical = PhDotsSixVertical;
export const Heading1 = PhTextHOne;
export const Heading2 = PhTextHTwo;
export const Heading3 = PhTextHThree;
export const HelpCircle = Question;
export const History = ClockCounterClockwise;
export const Image = PhImage;
export const Inbox = PhTray;
export const Italic = PhTextItalic;
export const KeyRound = Key;
export const Layers = Stack;
export const LayoutGrid = SquaresFour;
export const ListChecks = PhListChecks;
export const ListOrdered = PhListNumbers;
export const Loader2 = CircleNotch;
export const LogOut = SignOut;
export const Mail = EnvelopeSimple;
export const MapPin = PhMapPin;
export const Menu = List;
export const MessageSquare = ChatCircle;
export const MessagesSquare = PhChatsCircle;
export const Mic = Microphone;
export const Minus = PhMinus;
export const Monitor = PhMonitor;
export const MonitorPlay = PhMonitorPlay;
export const MoreHorizontal = DotsThree;
export const MoreVertical = DotsThreeVertical;
export const MousePointer = PhCursor;
export const MousePointerClick = PhCursorClick;
export const Palette = PhPalette;
export const Pause = PhPause;
export const PauseCircle = PhPauseCircle;
export const Pencil = PencilSimple;
export const PlayCircle = PhPlayCircle;
export const QrCode = PhQrCode;
export const Quote = PhQuotes;
export const RefreshCw = PhArrowsClockwise;
export const Repeat = PhRepeat;
export const Rocket = PhRocket;
export const RotateCcw = PhArrowCounterClockwise;
export const Save = PhFloppyDisk;
export const Search = MagnifyingGlass;
export const Send = PaperPlaneTilt;
export const Settings = GearSix;
export const Settings2 = GearSix;
export const Share2 = ShareNetwork;
export const Shield = ShieldCheck;
export const ShieldAlert = PhShieldWarning;
export const Sliders = SlidersHorizontal;
export const Smartphone = PhDeviceMobile;
export const Smile = Smiley;
export const Sparkles = Sparkle;
export const Split = PhSplitHorizontal;
export const Square = PhSquare;
export const StickyNote = PhNote;
export const Strikethrough = PhTextStrikethrough;
export const Table2 = Table;
export const Terminal = PhTerminal;
export const TestTube2 = PhTestTube;
export const ThumbsUp = PhThumbsUp;
export const Timer = PhTimer;
export const Trash2 = Trash;
export const TrendingDown = PhTrendDown;
export const TrendingUp = PhTrendUp;
export const Trophy = PhTrophy;
export const Unlink = PhLinkBreak;
export const Unplug = Plug;
export const Upload = UploadSimple;
export const UploadCloud = PhCloudArrowUp;
export const User = PhUser;
export const UserCheck = PhUserCheck;
export const UserMinus = PhUserMinus;
export const Video = VideoCamera;
export const Wallet = PhWallet;
export const Wand2 = PhMagicWand;
export const Webhook = PhPlugsConnected;
export const Workflow = PhFlowArrow;
export const Wrench = PhWrench;
export const Zap = Lightning;
