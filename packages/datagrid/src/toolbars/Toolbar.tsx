import type { ReactNode } from 'react';

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ');

export interface ToolbarProps {
  /** Accessible name, read by screen readers. */
  label: string;
  /** Identifies the toolbar in the DOM (`data-toolbar`), for styling and tests. */
  id?: string;
  className?: string;
  children?: ReactNode;
}

/** One row of the grid's head section. Use it to build toolbars that match the built-in ones. */
export function Toolbar({ label, id, className, children }: ToolbarProps) {
  return (
    <div role="toolbar" aria-label={label} data-toolbar={id} className={cx('wt-dg-toolbar', className)}>
      {children}
    </div>
  );
}

/** Keeps related controls together; groups are spaced apart from each other. */
export function ToolbarGroup({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className="wt-dg-group" role={label ? 'group' : undefined} aria-label={label}>
      {children}
    </div>
  );
}

export function ToolbarSeparator() {
  return <div className="wt-dg-separator" role="separator" aria-orientation="vertical" />;
}

/** Pushes everything after it to the end of the toolbar. */
export function ToolbarSpacer() {
  return <div className="wt-dg-spacer" />;
}

export interface ToolbarButtonProps {
  label: string;
  icon?: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  /** For toggle buttons: the pressed state. Leave undefined for ordinary buttons. */
  pressed?: boolean;
  /** Show the label next to the icon. Icon-only buttons still expose the label as a tooltip. */
  showLabel?: boolean;
  /** Tooltip; defaults to the label. */
  title?: string;
  /** `primary` marks the one action the toolbar is waiting for, such as Save. */
  variant?: 'primary';
}

export function ToolbarButton({
  label,
  icon,
  onClick,
  disabled,
  pressed,
  showLabel = true,
  title,
  variant,
}: ToolbarButtonProps) {
  return (
    <button
      type="button"
      className={cx('wt-dg-button', pressed && 'is-pressed', !showLabel && 'is-icon', variant && `is-${variant}`)}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
      aria-label={showLabel ? undefined : label}
      title={title ?? label}
    >
      {icon}
      {showLabel && <span>{label}</span>}
    </button>
  );
}

export { cx };
