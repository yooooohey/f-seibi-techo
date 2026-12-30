import React from 'react';
import { User, UserCheck, UserSearch, X } from 'lucide-react';
import { StaffMember } from '../types';
import { parseCommaTokens, resolveMultiStaffLabel } from '../utils/staffList';

export type StaffChipVariant = 'assignee' | 'reviewer' | 'discoverer' | 'manager' | 'neutral';

interface StaffChipsProps {
  staff?: StaffMember[];
  staffId?: string;
  names?: string;
  /** Optional pre-split list of display names */
  items?: string[];
  variant?: StaffChipVariant;
  size?: 'xs' | 'sm';
  /** Optional short role prefix rendered before the chips */
  rolePrefix?: string;
  /** Optional remove callback (used in form selectors) */
  onRemove?: (name: string) => void;
  /** Fallback node when no names are present */
  empty?: React.ReactNode;
  className?: string;
}

const VARIANT_CLASSES: Record<StaffChipVariant, string> = {
  assignee:
    'bg-[#EEF3F7] dark:bg-[#1E2C38] border-[#C9D9E6] dark:border-[#30475C] text-[#224763] dark:text-[#98C3E5]',
  reviewer:
    'bg-[#EDF5F0] dark:bg-[#1B2C23] border-[#C5DFD0] dark:border-[#2E4D3C] text-[#22583D] dark:text-[#7AC69C]',
  discoverer:
    'bg-[#F7F2E7] dark:bg-[#2F271A] border-[#E3D5B9] dark:border-[#4D3E25] text-[#7D5314] dark:text-[#DFB46B]',
  manager:
    'bg-[#F1F1ED] dark:bg-[#24272C] border-[#D8D8D1] dark:border-[#363B44] text-[#2D3138] dark:text-[#DDE1E6]',
  neutral:
    'bg-[#F1F1ED] dark:bg-[#24272C] border-[#D8D8D1] dark:border-[#363B44] text-[#3F444C] dark:text-[#CDD2DA]',
};

const ICON_BY_VARIANT: Record<StaffChipVariant, React.FC<{ className?: string }>> = {
  assignee: User,
  reviewer: UserCheck,
  discoverer: UserSearch,
  manager: User,
  neutral: User,
};

export function splitResolvedStaffNames(
  staff?: StaffMember[],
  staffId?: string,
  names?: string
): string[] {
  const resolved =
    staff && staff.length > 0
      ? resolveMultiStaffLabel(staff, staffId, names)
      : (names || staffId || '').trim();
  return parseCommaTokens(resolved);
}

export const StaffChips: React.FC<StaffChipsProps> = ({
  staff,
  staffId,
  names,
  items,
  variant = 'assignee',
  size = 'sm',
  rolePrefix,
  onRemove,
  empty = null,
  className = '',
}) => {
  const list = items ?? splitResolvedStaffNames(staff, staffId, names);
  if (list.length === 0) {
    return <>{empty}</>;
  }

  const Icon = ICON_BY_VARIANT[variant];
  const colorClass = VARIANT_CLASSES[variant];
  const sizeClass =
    size === 'xs'
      ? 'h-[20px] px-1.5 text-[10px] gap-1'
      : 'h-[22px] px-2 text-[11px] gap-1';
  const iconClass = size === 'xs' ? 'w-2.5 h-2.5 shrink-0 opacity-80' : 'w-3 h-3 shrink-0 opacity-80';

  return (
    <span className={`inline-flex flex-wrap items-center gap-1 ${className}`}>
      {rolePrefix && (
        <span className="text-[10px] text-[#7C818A] dark:text-[#8E95A0] mr-0.5 shrink-0">
          {rolePrefix}
        </span>
      )}
      {list.map((name) => (
        <span
          key={name}
          title={name}
          className={`inline-flex items-center rounded border font-medium leading-none whitespace-nowrap max-w-[160px] ${sizeClass} ${colorClass}`}
        >
          <Icon className={iconClass} />
          <span className="truncate">{name}</span>
          {onRemove && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRemove(name);
              }}
              aria-label={`${name}を解除`}
              className="ml-0.5 -mr-0.5 p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          )}
        </span>
      ))}
    </span>
  );
};
