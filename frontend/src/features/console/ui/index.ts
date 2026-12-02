/** The console's own controls (design handoff v0.3). `components/ui` stays the student app's. */
export { Avatar, AvatarStack, AVATAR_TONE, initialsOf, toneOf, type AvatarSize, type AvatarTone } from "./Avatar";
export { Badge, DemoBadge, type BadgeTone } from "./Badge";
export { BulkBar, bulkButtonClass } from "./BulkBar";
export { Button, buttonClass, type ButtonProps, type ButtonSize, type ButtonState, type ButtonVariant } from "./Button";
export { Checkbox } from "./Checkbox";
export { ChipCount, FilterChip, chipClass } from "./Chip";
export { RadioGroup, Segmented, Switch, type RadioOption, type SegmentOption } from "./Choice";
export { Combobox, filterOptions, highlight } from "./Combobox";
export {
  DateField,
  PeriodPicker,
  TimeField,
  addDaysIso,
  addMonthsIso,
  calendarDays,
  clampIso,
  formatDay,
  normalizeTime,
  periodRange,
  tashkentToday,
  type Period,
  type PeriodKind,
} from "./DateField";
export { HeaderCard, StatTile, Timeline, type GlanceFact, type TimelineEvent, type Tone } from "./DataDisplay";
export { ConfirmDialog, Dialog } from "./Dialog";
export { Field, MoneyInput, TextArea, TextInput, caretAfterDigits, groupDigits, inputShell, useFieldControl, type TextInputProps } from "./Field";
export { follow } from "./follow";
export { Kbd, Shortcut, isMacLike, useModKey } from "./Kbd";
export { FilterRow, TotalLine } from "./ListBars";
export { Menu, type MenuItem } from "./Menu";
export { Pagination, pageWindow } from "./Pagination";
export {
  CourseTag,
  balanceVerdict,
  courseColor,
  courseLevelOf,
  courseName,
  signedAmount,
  verdictText,
  type CourseLevel,
  type Verdict,
} from "./ruled";
export { EXIT_MS, prefersReducedMotion, usePresence } from "./presence";
export { SearchField } from "./SearchField";
export { OptionRow, Select, nextEnabled, typeAhead, type ListOption } from "./Select";
export { Sheet } from "./Sheet";
export { EmptyRow, EmptyState, ErrorState, LoadingState } from "./States";
export { TabPanel, Tabs, useTabParam, type TabItem } from "./Tabs";
export { Tooltip } from "./Tooltip";
export { ConsoleLangProvider, useConsoleLang, type ConsoleLang } from "./lang";
export {
  UZ_MONTHS,
  UZ_WEEKDAYS,
  UZ_WEEKDAYS_SHORT,
  uzCount,
  uzDate,
  uzDateShort,
  uzMoney,
  uzMonth,
  uzNumber,
  uzWeekday,
} from "./uz";
