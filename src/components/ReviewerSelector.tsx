import React, { useMemo } from 'react';
import { getStaffFullName, StaffMember } from '../types';
import {
  buildStaffLookup,
  filterReviewerCandidates,
  isActiveStaff,
  isEligibleReviewer,
  isRecreationDepartment,
} from '../utils/staffList';

interface ReviewerSelectorProps {
  label?: string;
  staff: StaffMember[];
  /** Optional staff ID (used by AdhocMaintenance which links reviewerStaffId + reviewer) */
  staffId?: string;
  /** Reviewer display name */
  value: string;
  /** Called with resolved staffId (empty string if cleared/unmatched) and display name */
  onChange: (next: { staffId: string; name: string }) => void;
  compact?: boolean;
  className?: string;
}

export const ReviewerSelector: React.FC<ReviewerSelectorProps> = ({
  label = '確認者',
  staff,
  staffId = '',
  value,
  onChange,
  compact = false,
  className = '',
}) => {
  const lookup = useMemo(() => buildStaffLookup(staff), [staff]);

  const matchedCurrent = useMemo(() => {
    if (staffId) {
      const byId = lookup(staffId);
      if (byId) return byId;
    }
    if (value.trim()) {
      return lookup(value.trim());
    }
    return undefined;
  }, [lookup, staffId, value]);

  const candidates = useMemo(
    () => filterReviewerCandidates(staff, matchedCurrent?.id || staffId, value),
    [staff, matchedCurrent?.id, staffId, value]
  );

  const eligibleCount = useMemo(
    () => staff.filter((s) => isEligibleReviewer(s)).length,
    [staff]
  );

  const trimmedCustom = !matchedCurrent && value.trim() ? value.trim() : '';
  const selectValue = matchedCurrent
    ? `staff:${matchedCurrent.id}`
    : trimmedCustom
      ? `custom:${trimmedCustom}`
      : '';

  const handleSelectChange = (raw: string) => {
    if (!raw) {
      onChange({ staffId: '', name: '' });
      return;
    }
    if (raw.startsWith('staff:')) {
      const id = raw.slice('staff:'.length);
      const member = staff.find((s) => s.id === id);
      onChange({
        staffId: member?.id || '',
        name: member ? getStaffFullName(member) : '',
      });
      return;
    }
    if (raw.startsWith('custom:')) {
      onChange({ staffId: '', name: raw.slice('custom:'.length) });
    }
  };

  return (
    <div className={className}>
      <label
        className={`block font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1 ${
          compact ? 'text-[11px]' : 'text-xs'
        }`}
      >
        {label}
        <span className="ml-1.5 text-[10px] font-normal text-[#8E95A0]">
          （在籍・レクリエーション課・管理者/正社員）
        </span>
      </label>

      <select
        value={selectValue}
        onChange={(e) => handleSelectChange(e.target.value)}
        className={`w-full rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B] dark:focus:border-[#5B96C2] ${
          compact ? 'h-9 px-2.5 text-xs' : 'h-10 px-3 text-sm'
        }`}
      >
        <option value="">-- 確認者を選択 --</option>
        {candidates.map((member) => {
          const fullName = getStaffFullName(member) || '名称未設定';
          const rolePart = member.role ? `（${member.role}）` : '';
          const outsideTag = !isEligibleReviewer(member)
            ? !isActiveStaff(member)
              ? ` [${member.employmentStatus}]`
              : !isRecreationDepartment(member)
                ? ` [${member.department || '他部署'}]`
                : ' [対象外]'
            : '';
          return (
            <option key={member.id} value={`staff:${member.id}`}>
              {fullName}
              {rolePart}
              {outsideTag}
            </option>
          );
        })}
        {trimmedCustom && (
          <option value={`custom:${trimmedCustom}`}>{trimmedCustom}（登録外）</option>
        )}
      </select>

      {eligibleCount === 0 && (
        <p className="mt-1 text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
          在籍中のレクリエーション課（区分: 管理者または正社員）のスタッフが未登録です。
        </p>
      )}
    </div>
  );
};
