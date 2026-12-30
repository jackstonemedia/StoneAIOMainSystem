/**
 * Stone AIO shared design system (Outline Step 2).
 * Every page plugs content into PageFrame and builds UI only from these
 * components. Lint rejects raw button/input/select/table tags and
 * hard-coded colors outside this folder (scoped; see eslint.config.js).
 */
export { Button, type ButtonProps, type ButtonSize, type ButtonVariant } from './Button';
export { Menu, type MenuGroup, type MenuItem } from './Menu';
export { Tabs, type FrameTab } from './Tabs';
export { PageFrame } from './PageFrame';
export { DataTable, type TableColumn } from './DataTable';
export { Field, TextField, TextAreaField, SelectField, SearchInput, Checkbox, Radio, HiddenFileInput } from './fields';
export { SidePanel, Modal, ConfirmDialog, EmptyState, StatCard, Tag, BoardCard } from './panels';
export { Spinner, LoadingState, SkeletonRows, ToastProvider, useToast } from './feedback';
export {
  Avatar, Badge, Dropdown, Pagination, SegmentedControl, Status, Switch, Tooltip,
  initialsFor, type DropdownItem, type SegmentedOption, type Tone,
} from './primitives';
