import React, { useMemo } from 'react';
import { getStaffFullName, StaffMember } from '../types';
import {
  filterAssigneeCandidates,
  isActiveStaff,
  isEligibleAssignee,
  isRecreationDepartment,
  parseCommaTokens,
} from '../utils/staffList';
import { StaffChips } from './StaffChips';

interface MultiStaffSelectorProps {
  label?: string;
  staff: StaffMember[];
  selectedStaffIds: string[];
  customText: string;
  onChangeStaffIds: (ids: string[]) => void;
  onChangeCustomText: (text: string) => void;
  placeholder?: string;
  compact?: boolean;
}

export const MultiStaffSelector: React.FC<MultiStaffSelectorProps> = ({
  label = '担当',
  staff,
  selectedStaffIds,
  customText,
  onChangeStaffIds,
  onChangeCustomText,
  placeholder = 'マスタ外の担当者（複数時はカンマ区切り・任意）',
  compact = false,
}) => {
  const selectedSet = useMemo(() => new Set(selectedStaffIds), [selectedStaffIds]);

  const visibleStaff = useMemo(
    () => filterAssigneeCandidates(staff, selectedSet),
    [staff, selectedSet]
  );

  const selectedNames = useMemo(() => {
    const byId = new Map<string, StaffMember>();
    staff.forEach((s) => byId.set(s.id, s));
    const names: string[] = [];
    selectedStaffIds.forEach((id) => {
      const m = byId.get(id);
      const full = m ? getStaffFullName(m) : '';
      if (full) names.push(full);
    });
    parseCommaTokens(customText).forEach((t) => {
      if (!names.includes(t)) names.push(t);
    });
    return names;
  }, [staff, selectedStaffIds, customText]);

  const toggleStaff = (staffId: string) => {
    if (selectedSet.has(staffId)) {
      onChangeStaffIds(selectedStaffIds.filter((id) => id !== staffId));
    } else {
      onChangeStaffIds([...selectedStaffIds, staffId]);
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]">
          {label}
          <span className="ml-1.5 text-[10px] font-normal text-[#8E95A0]">
            （在籍・レクリエーション課／複数選択可）
          </span>
        </label>
        {(selectedStaffIds.length > 0 || customText.trim()) && (
          <button
            type="button"
            onClick={() => {
              onChangeStaffIds([]);
              onChangeCustomText('');
            }}
            className="text-[11px] text-[#7C818A] hover:text-[#C43E3E] dark:hover:text-[#E06C6C] hover:underline whitespace-nowrap"
          >
            クリア
          </button>
        )}
      </div>

      {visibleStaff.length > 0 ? (
        <div
          className={`rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] p-2 overflow-y-auto ${
            compact ? 'max-h-32' : 'max-h-40'
          }`}
        >
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1">
            {visibleStaff.map((member) => {
              const checked = selectedSet.has(member.id);
              const fullName = getStaffFullName(member) || '名称未設定';
              const outsideTag = !isEligibleAssignee(member)
                ? !isActiveStaff(member)
                  ? ` (${member.employmentStatus})`
                  : !isRecreationDepartment(member)
                    ? ` (${member.department || '他部署'})`
                    : ''
                : '';
              return (
                <label
                  key={member.id}
                  className={`flex items-start gap-1.5 px-2 py-1.5 rounded-md cursor-pointer transition-colors ${
                    checked
                      ? 'bg-white dark:bg-[#1C1E22] text-[#1C1E21] dark:text-[#ECEEF0]'
                      : 'hover:bg-white/70 dark:hover:bg-[#1C1E22]/60 text-[#5A5E66] dark:text-[#A6ACB5]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleStaff(member.id)}
                    className="mt-0.5 h-3.5 w-3.5 rounded accent-[#2D5A7B] shrink-0"
                  />
                  <span className="min-w-0 leading-tight">
                    <span className="block text-xs font-medium truncate">
                      {fullName}
                      {outsideTag}
                    </span>
                    {member.responsibility && (
                      <span className="block text-[10px] text-[#7C818A] dark:text-[#8E95A0] truncate">
                        {member.responsibility}
                      </span>
                    )}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-dashed border-[#D4D4CE] dark:border-[#363B44] px-3 py-2 text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
          在籍中の「レクリエーション課」スタッフが登録されていません（スタッフ一覧で所属を設定すると選択できます）。
        </div>
      )}

      <input
        type="text"
        value={customText}
        onChange={(e) => onChangeCustomText(e.target.value)}
        placeholder={placeholder}
        className="w-full h-9 px-2.5 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B] dark:focus:border-[#5B96C2]"
      />

      {selectedNames.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
            選択中 ({selectedNames.length}名):
          </span>
          <StaffChips
            items={selectedNames}
            variant="assignee"
            size="xs"
            onRemove={(targetName) => {
              const matched = staff.find(
                (s) =>
                  selectedSet.has(s.id) &&
                  (getStaffFullName(s) || '').trim() === targetName.trim()
              );
              if (matched) {
                onChangeStaffIds(selectedStaffIds.filter((id) => id !== matched.id));
              } else {
                const nextCustom = parseCommaTokens(customText).filter(
                  (t) => t.trim() !== targetName.trim()
                );
                onChangeCustomText(nextCustom.join(', '));
              }
            }}
          />
        </div>
      )}
    </div>
  );
};
