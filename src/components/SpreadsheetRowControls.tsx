import { Link2, Pencil, Trash2, Unlink2 } from 'lucide-react';

export const SPREADSHEET_STATUS = { active: 'Ativo', inactive: 'Inativo' } as const;

export function SpreadsheetStatus({ active, label, accessibleLabel, disabled, onClick, opensDialog }: {
  active: boolean;
  label?: string;
  accessibleLabel?: string;
  disabled?: boolean;
  onClick?: () => void;
  opensDialog?: boolean;
}) {
  const text = label ?? (active ? SPREADSHEET_STATUS.active : SPREADSHEET_STATUS.inactive);
  const className = 'portal-action portal-sheet-status';
  if (!onClick) return <span className={className}>{text}</span>;
  return <button type="button" className={className} role={opensDialog ? undefined : 'switch'}
    aria-checked={opensDialog ? undefined : active} aria-haspopup={opensDialog ? 'dialog' : undefined}
    aria-label={accessibleLabel} disabled={disabled} onClick={onClick}>
    {text}
  </button>;
}

const actionIcons = { edit: Pencil, link: Link2, unlink: Unlink2, delete: Trash2 };

export function SpreadsheetRowAction({ action, label, disabled, onClick }: {
  action: keyof typeof actionIcons;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  const Icon = actionIcons[action];
  return <button type="button" className="portal-toolbar-icon-button" title={label} aria-label={label}
    disabled={disabled} onClick={onClick}>
    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
  </button>;
}
