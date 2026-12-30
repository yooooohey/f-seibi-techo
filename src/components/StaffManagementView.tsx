import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Edit3,
  EyeOff,
  GripVertical,
  KeyRound,
  Mail,
  MessageCircle,
  Plus,
  QrCode,
  Search,
  Shield,
  User,
  Users,
  X,
} from 'lucide-react';
import QRCodeLib from 'qrcode';
import { useLongPressReorder } from '../hooks/useLongPressReorder';
import {
  getStaffFullName,
  StaffEmploymentStatus,
  StaffMember,
} from '../types';
import { parseCommaTokens } from '../utils/staffList';
import { useResolvedMediaUrl } from '../utils/statusStyles';
import { InteractiveTable, InteractiveTableColumn } from './InteractiveTable';

interface StaffManagementViewProps {
  staff: StaffMember[];
  canViewHidden?: boolean;
  canManageAllStaff?: boolean;
  canEditMember?: (staff: StaffMember) => boolean;
  isOwnMember?: (staff: StaffMember) => boolean;
  onAddStaff: () => void;
  onEditStaff: (staff: StaffMember) => void;
  onReorderStaff?: (fromId: string, toId: string) => void;
}

type StatusFilter = 'ALL' | StaffEmploymentStatus;

const STATUS_STYLE: Record<StaffEmploymentStatus, { dot: string; text: string }> = {
  在籍: {
    dot: 'bg-[#2B6B4B] dark:bg-[#5FB085]',
    text: 'text-[#2B6B4B] dark:text-[#5FB085]',
  },
  休職: {
    dot: 'bg-[#B76E1D] dark:bg-[#E09B4B]',
    text: 'text-[#B76E1D] dark:text-[#E09B4B]',
  },
  退職: {
    dot: 'bg-[#7C818A] dark:bg-[#8E95A0]',
    text: 'text-[#7C818A] dark:text-[#8E95A0]',
  },
};

const StaffAvatar: React.FC<{ staff: StaffMember; size?: 'sm' | 'md' }> = ({
  staff,
  size = 'sm',
}) => {
  const url = useResolvedMediaUrl(staff.photoMediaId, staff.photoUrl);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [url]);

  const dim = size === 'md' ? 'w-12 h-12 rounded-lg' : 'w-9 h-9 rounded-lg';

  if (!url || failed) {
    return (
      <div
        className={`${dim} aspect-square shrink-0 bg-[#EAEAE6] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#2D3138] flex items-center justify-center text-[#7C818A]`}
      >
        <User className={size === 'md' ? 'w-5 h-5' : 'w-4 h-4'} />
      </div>
    );
  }

  return (
    <img
      src={url}
      alt={getStaffFullName(staff)}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${dim} aspect-square shrink-0 object-cover bg-[#EAEAE6] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#2D3138]`}
    />
  );
};

export const StaffManagementView: React.FC<StaffManagementViewProps> = ({
  staff,
  canViewHidden = false,
  canManageAllStaff = true,
  canEditMember,
  isOwnMember,
  onAddStaff,
  onEditStaff,
  onReorderStaff,
}) => {
  const isMemberEditable = (member: StaffMember): boolean =>
    canManageAllStaff || Boolean(canEditMember?.(member));
  const [searchQuery, setSearchQuery] = useState('');
  // 初期表示は「在籍中」を表示
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('在籍');
  const [showHidden, setShowHidden] = useState(false);
  const [qrModalStaff, setQrModalStaff] = useState<StaffMember | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!qrModalStaff) {
      setQrDataUrl(null);
      return;
    }
    const payload = qrModalStaff.qrCode?.trim() || qrModalStaff.employeeNumber?.trim() || '';
    if (!payload) {
      setQrDataUrl(null);
      return;
    }
    QRCodeLib.toDataURL(payload, {
      width: 240,
      margin: 2,
      color: { dark: '#1C1E21', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [qrModalStaff]);

  const includeHidden = canViewHidden && showHidden;
  const hiddenCount = useMemo(() => staff.filter((s) => s.hidden).length, [staff]);
  const visibleStaff = useMemo(
    () => staff.filter((s) => !s.hidden || includeHidden),
    [staff, includeHidden]
  );

  const counts = useMemo(() => {
    const nonHiddenStaff = staff.filter((s) => !s.hidden);
    let active = 0;
    let leave = 0;
    let retired = 0;
    nonHiddenStaff.forEach((s) => {
      if (s.employmentStatus === '在籍') active++;
      else if (s.employmentStatus === '休職') leave++;
      else retired++;
    });
    return { total: nonHiddenStaff.length, active, leave, retired };
  }, [staff]);

  const filteredStaff = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return visibleStaff.filter((s) => {
      if (statusFilter !== 'ALL' && s.employmentStatus !== statusFilter) return false;
      if (!q) return true;
      const fullName = getStaffFullName(s).toLowerCase();
      const fullKana = `${s.lastNameKana || ''} ${s.firstNameKana || ''}`.trim().toLowerCase();
      return (
        fullName.includes(q) ||
        `${s.lastName}${s.firstName}`.toLowerCase().includes(q) ||
        fullKana.includes(q) ||
        `${s.lastNameKana || ''}${s.firstNameKana || ''}`.toLowerCase().includes(q) ||
        (s.department || '').toLowerCase().includes(q) ||
        (s.employeeNumber || '').toLowerCase().includes(q) ||
        (s.role || '').toLowerCase().includes(q) ||
        (s.authority || '').toLowerCase().includes(q) ||
        (s.responsibility || '').toLowerCase().includes(q) ||
        (s.email || '').toLowerCase().includes(q) ||
        (s.lineId || '').toLowerCase().includes(q) ||
        (s.qrCode || '').toLowerCase().includes(q)
      );
    });
  }, [visibleStaff, statusFilter, searchQuery]);

  const staffReorder = useLongPressReorder({
    enabled: canManageAllStaff && Boolean(onReorderStaff) && filteredStaff.length > 1,
    onReorder: (fromId, toId) => onReorderStaff?.(fromId, toId),
  });

  const renderStaffKana = (member: StaffMember): string => {
    return [member.lastNameKana?.trim(), member.firstNameKana?.trim()].filter(Boolean).join(' ');
  };

  const renderResponsibilities = (responsibility: string) => {
    const items = parseCommaTokens(responsibility);
    if (items.length === 0) {
      return <span className="text-[#9CA0A8]">—</span>;
    }
    return (
      <div className="flex flex-wrap gap-1">
        {items.map((item) => (
          <span
            key={item}
            className="inline-block px-1.5 py-0.5 rounded border border-[#E0E0DB] dark:border-[#323740] bg-[#F4F4F2] dark:bg-[#24272C] text-[11px] text-[#1C1E21] dark:text-[#ECEEF0] leading-tight"
          >
            {item}
          </span>
        ))}
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 min-w-0 w-full overflow-hidden md:overflow-visible bg-[#F4F4F2] dark:bg-[#141517]">
      {/* Top Toolbar */}
      <div className="shrink-0 px-2.5 md:px-3.5 py-2 bg-[#FAFAF8] dark:bg-[#181A1E] border-b border-[#E0E0DB] dark:border-[#2D3138] flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Users className="w-4 h-4 text-[#2D5A7B] dark:text-[#70A6CE] shrink-0" />
            <h1 className="text-sm md:text-base font-bold text-[#1C1E21] dark:text-[#ECEEF0] truncate">
              スタッフ一覧
            </h1>
            <span className="text-xs text-[#7C818A] dark:text-[#8E95A0] tabular-nums whitespace-nowrap">
              在籍 {counts.active}名 / 計 {counts.total}名
            </span>
          </div>

          {canManageAllStaff && (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onAddStaff}
                className="h-8 px-3 rounded-lg bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE] text-white dark:text-[#141517] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>スタッフ追加</span>
              </button>
            </div>
          )}
        </div>

        {/* Filter & Search Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
          <div className="grid grid-cols-4 sm:inline-flex items-center p-0.5 rounded-lg bg-[#EAEAE6] dark:bg-[#24272C] w-full sm:w-auto max-w-full">
            {(
              [
                { id: '在籍', label: `在籍 (${counts.active})` },
                { id: 'ALL', label: `すべて (${counts.total})` },
                { id: '休職', label: `休職 (${counts.leave})` },
                { id: '退職', label: `退職 (${counts.retired})` },
              ] as { id: StatusFilter; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatusFilter(opt.id)}
                className={`h-7 px-1 sm:px-2.5 rounded-md text-[11px] font-medium whitespace-nowrap text-center truncate transition-colors ${
                  statusFilter === opt.id
                    ? 'bg-white dark:bg-[#1C1E22] text-[#1C1E21] dark:text-[#ECEEF0] shadow-xs'
                    : 'text-[#5A5E66] dark:text-[#A6ACB5] hover:text-[#1C1E21] dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="relative flex-1 max-w-sm">
            <Search className="w-3.5 h-3.5 text-[#7C818A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="氏名・よみがな・社員番号・所属・区分・権限・担当で検索..."
              className="w-full h-8 pl-8 pr-7 rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] bg-white dark:bg-[#141517] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:ring-2 focus:ring-[#2D5A7B]/40"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="検索をクリア"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#7C818A] hover:text-[#1C1E21] dark:hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {canViewHidden && hiddenCount > 0 && (
            <button
              type="button"
              onClick={() => setShowHidden((v) => !v)}
              className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto transition-colors ${
                showHidden
                  ? 'border-[#2D5A7B] dark:border-[#5B96C2] bg-[#EDF3F7] dark:bg-[#1E2B36] text-[#2D5A7B] dark:text-[#70A6CE]'
                  : 'border-[#E0E0DB] dark:border-[#2D3138] bg-white dark:bg-[#1C1E22] text-[#5A5E66] dark:text-[#A6ACB5]'
              }`}
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span>非表示 ({hiddenCount})</span>
            </button>
          )}
        </div>
      </div>

      {/* Main List */}
      <div className="flex-1 min-h-0 overflow-y-auto md:overflow-visible overflow-x-hidden overscroll-y-contain md:overscroll-auto p-2.5 md:p-3">
        {filteredStaff.length === 0 ? (
          <div className="max-w-md mx-auto mt-10 p-6 rounded-xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] text-center space-y-3">
            <Users className="w-8 h-8 text-[#7C818A] mx-auto" />
            <div className="text-sm font-semibold text-[#1C1E21] dark:text-[#ECEEF0]">
              {staff.length === 0
                ? 'スタッフがまだ登録されていません'
                : '条件に一致するスタッフがいません'}
            </div>
            {staff.length === 0 ? (
              canManageAllStaff ? (
                <button
                  type="button"
                  onClick={onAddStaff}
                  className="h-9 px-4 rounded-lg bg-[#2D5A7B] dark:bg-[#5B96C2] text-white dark:text-[#141517] text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>最初のスタッフを登録</span>
                </button>
              ) : null
            ) : statusFilter !== 'ALL' ? (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('ALL');
                  setSearchQuery('');
                }}
                className="h-8 px-3 rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] text-xs font-medium text-[#2D5A7B] dark:text-[#70A6CE] hover:bg-[#EAEAE6] dark:hover:bg-[#24272C]"
              >
                すべての在籍状況を表示
              </button>
            ) : null}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block bg-white dark:bg-[#1C1E22] rounded-xl border border-[#E0E0DB] dark:border-[#2D3138] overflow-hidden">
              <InteractiveTable<StaffMember>
                tableId="staff-list"
                rows={filteredStaff}
                getRowKey={(member) => member.id}
                trailingWidth={78}
                trailingAriaLabel="操作"
                headerRowClassName="border-b border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#181A1E] text-[11px] font-semibold text-[#5A5E66] dark:text-[#A6ACB5]"
                bodyClassName="divide-y divide-[#ECECE8] dark:divide-[#2B3038] text-xs"
                renderTrailingHeader={() => <span className="pr-1">操作</span>}
                columns={
                  [
                    {
                      id: 'name',
                      label: '写真 / 氏名（よみがな）',
                      ariaLabel: '氏名（よみがな）',
                      defaultWidth: 205,
                      minWidth: 140,
                      sortValue: (member) =>
                        renderStaffKana(member) || getStaffFullName(member) || '',
                      cellClassName: 'py-2.5 px-3',
                      renderCell: (member) => {
                        const fullName = getStaffFullName(member);
                        const fullKana = renderStaffKana(member);
                        const isSelf = !canManageAllStaff && Boolean(isOwnMember?.(member));
                        return (
                          <div className="flex items-center gap-2.5 min-w-0">
                            {canManageAllStaff && onReorderStaff && filteredStaff.length > 1 && (
                              <GripVertical className="w-3.5 h-3.5 text-[#A0A5AE] dark:text-[#555B66] shrink-0" />
                            )}
                            <StaffAvatar staff={member} size="sm" />
                            <div className="min-w-0">
                              {fullKana && (
                                <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0] truncate leading-tight">
                                  {fullKana}
                                </div>
                              )}
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="font-semibold text-[#1C1E21] dark:text-[#ECEEF0] truncate">
                                  {fullName || '名称未設定'}
                                </span>
                                {isSelf && (
                                  <span className="text-[10px] font-semibold text-[#2D5A7B] dark:text-[#70A6CE] shrink-0">
                                    自分
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      },
                    },
                    {
                      id: 'employeeNumber',
                      label: '社員番号',
                      ariaLabel: '社員番号',
                      defaultWidth: 102,
                      minWidth: 76,
                      sortValue: (member) => member.employeeNumber?.trim() || '',
                      cellClassName:
                        'py-2.5 px-3 font-mono tabular-nums text-[#1C1E21] dark:text-[#ECEEF0] whitespace-nowrap',
                      renderCell: (member) =>
                        member.employeeNumber?.trim() || (
                          <span className="text-[#9CA0A8] font-sans">—</span>
                        ),
                    },
                    {
                      id: 'employmentStatus',
                      label: '在籍状況',
                      ariaLabel: '在籍状況',
                      defaultWidth: 96,
                      minWidth: 76,
                      sortValue: (member) => member.employmentStatus,
                      cellClassName: 'py-2.5 px-3 whitespace-nowrap',
                      renderCell: (member) => {
                        const st = STATUS_STYLE[member.employmentStatus] || STATUS_STYLE.在籍;
                        return (
                          <span className={`inline-flex items-center gap-1.5 font-medium ${st.text}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />
                            <span>{member.employmentStatus}</span>
                          </span>
                        );
                      },
                    },
                    {
                      id: 'department',
                      label: (
                        <span className="inline-flex items-center gap-1">
                          <Building2 className="w-3 h-3 opacity-75 shrink-0" />
                          <span className="truncate">所属</span>
                        </span>
                      ),
                      ariaLabel: '所属',
                      defaultWidth: 118,
                      minWidth: 78,
                      sortValue: (member) => member.department?.trim() || '',
                      cellClassName: 'py-2.5 px-3 text-[#1C1E21] dark:text-[#ECEEF0]',
                      renderCell: (member) => (
                        <span className="truncate block">
                          {member.department?.trim() || <span className="text-[#9CA0A8]">—</span>}
                        </span>
                      ),
                    },
                    {
                      id: 'role',
                      label: '区分',
                      ariaLabel: '区分',
                      defaultWidth: 100,
                      minWidth: 72,
                      sortValue: (member) => member.role || '',
                      cellClassName: 'py-2.5 px-3 text-[#1C1E21] dark:text-[#ECEEF0]',
                      renderCell: (member) => (
                        <span className="truncate block">
                          {member.role || <span className="text-[#9CA0A8]">—</span>}
                        </span>
                      ),
                    },
                    {
                      id: 'authority',
                      label: (
                        <span className="inline-flex items-center gap-1">
                          <Shield className="w-3 h-3 opacity-75 shrink-0" />
                          <span className="truncate">権限</span>
                        </span>
                      ),
                      ariaLabel: '権限',
                      defaultWidth: 92,
                      minWidth: 72,
                      sortValue: (member) => member.authority || '',
                      cellClassName: 'py-2.5 px-3 whitespace-nowrap',
                      renderCell: (member) => {
                        if (!member.authority) {
                          return <span className="text-[#9CA0A8]">—</span>;
                        }
                        const colorClass =
                          member.authority === '開発者'
                            ? 'text-[#2D5A7B] dark:text-[#70A6CE] font-semibold'
                            : member.authority === '管理者'
                              ? 'text-[#2B6B4B] dark:text-[#5FB085] font-semibold'
                              : 'text-[#5A5E66] dark:text-[#A6ACB5] font-medium';
                        return <span className={colorClass}>{member.authority}</span>;
                      },
                    },
                    {
                      id: 'responsibility',
                      label: '担当',
                      ariaLabel: '担当',
                      defaultWidth: 175,
                      minWidth: 96,
                      sortValue: (member) => member.responsibility || '',
                      cellClassName: 'py-2.5 px-3',
                      renderCell: (member) => renderResponsibilities(member.responsibility),
                    },
                    {
                      id: 'login',
                      label: 'ログイン',
                      ariaLabel: 'ログイン',
                      defaultWidth: 96,
                      minWidth: 76,
                      sortValue: (member) => {
                        const hasPassword = Boolean(member.password?.trim());
                        return hasPassword && member.employeeNumber?.trim()
                          ? '設定済'
                          : hasPassword
                            ? '番号未設定'
                            : '未設定';
                      },
                      cellClassName: 'py-2.5 px-3 whitespace-nowrap',
                      renderCell: (member) => {
                        const hasPassword = Boolean(member.password?.trim());
                        return (
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                              hasPassword && member.employeeNumber?.trim()
                                ? 'text-[#2B6B4B] dark:text-[#5FB085]'
                                : 'text-[#7C818A] dark:text-[#8E95A0]'
                            }`}
                          >
                            <KeyRound className="w-3 h-3 shrink-0" />
                            <span>
                              {hasPassword && member.employeeNumber?.trim()
                                ? '設定済'
                                : hasPassword
                                  ? '番号未設定'
                                  : '未設定'}
                            </span>
                          </span>
                        );
                      },
                    },
                    {
                      id: 'contact',
                      label: '連絡先',
                      ariaLabel: '連絡先',
                      defaultWidth: 185,
                      minWidth: 100,
                      sortValue: (member) => member.email || member.lineId || '',
                      cellClassName: 'py-2.5 px-3 text-[#5A5E66] dark:text-[#A6ACB5]',
                      renderCell: (member) => (
                        <div className="space-y-0.5 min-w-0">
                          {member.email && (
                            <a
                              href={`mailto:${member.email}`}
                              onClick={(e) => e.stopPropagation()}
                              className="block truncate text-[#2D5A7B] dark:text-[#70A6CE] hover:underline"
                            >
                              {member.email}
                            </a>
                          )}
                          {member.lineId && (
                            <div className="text-[11px] font-mono truncate">
                              LINE: {member.lineId}
                            </div>
                          )}
                          {!member.email && !member.lineId && (
                            <span className="text-[#9CA0A8]">—</span>
                          )}
                        </div>
                      ),
                    },
                    {
                      id: 'qr',
                      label: 'QR',
                      ariaLabel: 'QR',
                      defaultWidth: 112,
                      minWidth: 76,
                      align: 'center',
                      sortValue: (member) => member.qrCode || member.employeeNumber || '',
                      cellClassName: 'py-2.5 px-2 whitespace-nowrap',
                      onCellClick: (e) => e.stopPropagation(),
                      renderCell: (member) =>
                        member.qrCode || member.employeeNumber ? (
                          <button
                            type="button"
                            onClick={() => setQrModalStaff(member)}
                            title={`QRコードを表示: ${member.qrCode || member.employeeNumber}`}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#24272C] hover:bg-[#EAEAE6] dark:hover:bg-[#2F343D] text-[11px] font-mono text-[#1C1E21] dark:text-[#ECEEF0] max-w-full"
                          >
                            <QrCode className="w-3.5 h-3.5 text-[#2D5A7B] dark:text-[#70A6CE] shrink-0" />
                            <span className="truncate">
                              {member.qrCode || member.employeeNumber}
                            </span>
                          </button>
                        ) : (
                          <span className="text-[#9CA0A8]">—</span>
                        ),
                    },
                  ] as InteractiveTableColumn<StaffMember>[]
                }
                getRowProps={(member, isSorted) => {
                  const editable = isMemberEditable(member);
                  const isDragging = !isSorted && staffReorder.draggingId === member.id;
                  const isDragOver =
                    !isSorted &&
                    staffReorder.dragOverId === member.id &&
                    staffReorder.draggingId !== member.id;
                  return {
                    ...(isSorted ? {} : staffReorder.getItemProps(member.id)),
                    style: isSorted ? undefined : staffReorder.getDragStyle(member.id),
                    onClick: editable
                      ? () => {
                          if (!isSorted && staffReorder.shouldSuppressClick()) return;
                          onEditStaff(member);
                        }
                      : undefined,
                    className: `${editable ? 'cursor-pointer' : 'cursor-default'} transition-colors select-none ${
                      !isSorted && staffReorder.isTouchDragging && isDragging
                        ? 'bg-[#EAEAE6] dark:bg-[#24272C] shadow-lg ring-2 ring-[#2D5A7B] dark:ring-[#5B96C2]'
                        : isDragOver
                          ? 'bg-[#2D5A7B]/10 dark:bg-[#5B96C2]/15 ring-1 ring-inset ring-[#2D5A7B] dark:ring-[#5B96C2]'
                          : editable
                            ? 'hover:bg-[#F9F9F6] dark:hover:bg-[#22252B]'
                            : ''
                    }`,
                  };
                }}
                renderTrailingCell={(member) =>
                  isMemberEditable(member) ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onEditStaff(member);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[#5A5E66] dark:text-[#A6ACB5] hover:bg-[#EAEAE6] dark:hover:bg-[#24272C] hover:text-[#1C1E21] dark:hover:text-[#ECEEF0]"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>編集</span>
                    </button>
                  ) : (
                    <span className="text-[#9CA0A8] text-xs px-2">—</span>
                  )
                }
              />
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden space-y-2.5">
              {filteredStaff.map((member) => {
                const st = STATUS_STYLE[member.employmentStatus] || STATUS_STYLE.在籍;
                const fullName = getStaffFullName(member);
                const fullKana = renderStaffKana(member);
                const hasPassword = Boolean(member.password?.trim());
                const editable = isMemberEditable(member);
                const isSelf = !canManageAllStaff && Boolean(isOwnMember?.(member));
                const isDragging = staffReorder.draggingId === member.id;
                const isDragOver =
                  staffReorder.dragOverId === member.id &&
                  staffReorder.draggingId !== member.id;
                return (
                  <div
                    key={member.id}
                    {...staffReorder.getItemProps(member.id)}
                    style={staffReorder.getDragStyle(member.id)}
                    onClick={
                      editable
                        ? () => {
                            if (staffReorder.shouldSuppressClick()) return;
                            onEditStaff(member);
                          }
                        : undefined
                    }
                    className={`p-3 rounded-xl border space-y-2.5 select-none transition-colors ${
                      staffReorder.isTouchDragging && isDragging
                        ? 'bg-[#EAEAE6] dark:bg-[#24272C] shadow-lg ring-2 ring-[#2D5A7B] dark:ring-[#5B96C2] border-[#2D5A7B] dark:border-[#5B96C2]'
                        : isDragOver
                          ? 'bg-[#2D5A7B]/10 dark:bg-[#5B96C2]/15 border-[#2D5A7B] dark:border-[#5B96C2] ring-1 ring-[#2D5A7B]'
                          : editable
                            ? 'bg-white dark:bg-[#1C1E22] border-[#E0E0DB] dark:border-[#2D3138] active:bg-[#F9F9F6] dark:active:bg-[#22252B] cursor-pointer'
                            : 'bg-white dark:bg-[#1C1E22] border-[#E0E0DB] dark:border-[#2D3138]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <StaffAvatar staff={member} size="md" />
                        <div className="min-w-0">
                          {fullKana && (
                            <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0] truncate leading-tight">
                              {fullKana}
                            </div>
                          )}
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-[#1C1E21] dark:text-[#ECEEF0] truncate">
                              {fullName || '名称未設定'}
                            </span>
                            {isSelf && (
                              <span className="text-[10px] font-semibold text-[#2D5A7B] dark:text-[#70A6CE]">
                                自分
                              </span>
                            )}
                            <span className={`inline-flex items-center gap-1 text-[11px] font-medium ${st.text}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />
                              <span>{member.employmentStatus}</span>
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 flex-wrap text-xs text-[#5A5E66] dark:text-[#A6ACB5]">
                            {member.employeeNumber && (
                              <span className="font-mono text-[11px] text-[#1C1E21] dark:text-[#ECEEF0]">
                                No.{member.employeeNumber}
                              </span>
                            )}
                            {member.department && (
                              <span className="inline-flex items-center gap-0.5">
                                <Building2 className="w-3 h-3 opacity-70" />
                                <span>{member.department}</span>
                              </span>
                            )}
                            {member.role && <span>{member.role}</span>}
                            {member.authority && (
                              <span
                                className={`inline-flex items-center gap-0.5 font-semibold ${
                                  member.authority === '開発者'
                                    ? 'text-[#2D5A7B] dark:text-[#70A6CE]'
                                    : member.authority === '管理者'
                                      ? 'text-[#2B6B4B] dark:text-[#5FB085]'
                                      : 'text-[#5A5E66] dark:text-[#A6ACB5]'
                                }`}
                              >
                                <Shield className="w-3 h-3 opacity-80" />
                                <span>{member.authority}</span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-1 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {(member.qrCode || member.employeeNumber) && (
                          <button
                            type="button"
                            onClick={() => setQrModalStaff(member)}
                            aria-label="QRコードを表示"
                            className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] text-[#2D5A7B] dark:text-[#70A6CE]"
                          >
                            <QrCode className="w-4 h-4" />
                          </button>
                        )}
                        {editable && (
                          <button
                            type="button"
                            onClick={() => onEditStaff(member)}
                            aria-label="スタッフを編集"
                            className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-[#5A5E66] dark:text-[#A6ACB5] hover:bg-[#EAEAE6] dark:hover:bg-[#24272C]"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {parseCommaTokens(member.responsibility).length > 0 && (
                      <div className="pt-1">{renderResponsibilities(member.responsibility)}</div>
                    )}

                    <div className="grid grid-cols-1 gap-1 pt-2 border-t border-[#ECECE8] dark:border-[#2B3038] text-xs text-[#5A5E66] dark:text-[#A6ACB5]">
                      <div className="flex items-center gap-1.5">
                        <KeyRound className="w-3.5 h-3.5 shrink-0 opacity-75" />
                        <span
                          className={
                            hasPassword && member.employeeNumber?.trim()
                              ? 'text-[#2B6B4B] dark:text-[#5FB085] font-medium'
                              : 'text-[#7C818A]'
                          }
                        >
                          ログイン:{' '}
                          {hasPassword && member.employeeNumber?.trim()
                            ? '設定済'
                            : hasPassword
                              ? '社員番号未設定'
                              : 'パスワード未設定'}
                        </span>
                      </div>
                      {member.email && (
                        <div className="flex items-center gap-1.5 truncate">
                          <Mail className="w-3.5 h-3.5 shrink-0 opacity-75" />
                          <span className="truncate">{member.email}</span>
                        </div>
                      )}
                      {member.lineId && (
                        <div className="flex items-center gap-1.5 truncate">
                          <MessageCircle className="w-3.5 h-3.5 shrink-0 opacity-75" />
                          <span className="font-mono truncate">{member.lineId}</span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* QR Code Viewer Modal */}
      {qrModalStaff && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          onClick={() => setQrModalStaff(null)}
        >
          <div
            className="w-full max-w-xs bg-white dark:bg-[#1C1E22] rounded-xl border border-[#E0E0DB] dark:border-[#2D3138] shadow-xl p-5 text-center space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#1C1E21] dark:text-[#ECEEF0]">
                <QrCode className="w-4 h-4 text-[#2D5A7B] dark:text-[#70A6CE]" />
                <span>スタッフQRコード</span>
              </div>
              <button
                type="button"
                onClick={() => setQrModalStaff(null)}
                aria-label="閉じる"
                className="w-7 h-7 flex items-center justify-center rounded-md text-[#5A5E66] dark:text-[#A6ACB5] hover:bg-[#EAEAE6] dark:hover:bg-[#24272C]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-0.5">
              {renderStaffKana(qrModalStaff) && (
                <div className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
                  {renderStaffKana(qrModalStaff)}
                </div>
              )}
              <div className="text-base font-bold text-[#1C1E21] dark:text-[#ECEEF0]">
                {getStaffFullName(qrModalStaff)}
              </div>
              <div className="text-xs text-[#5A5E66] dark:text-[#A6ACB5]">
                {[qrModalStaff.department, qrModalStaff.role, qrModalStaff.responsibility]
                  .filter(Boolean)
                  .join(' / ')}
              </div>
            </div>

            <div className="bg-white p-3 rounded-lg border border-[#E0E0DB] inline-flex items-center justify-center">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="QRコード"
                  className="w-48 h-48 object-contain"
                />
              ) : (
                <div className="w-48 h-48 flex items-center justify-center text-xs text-[#7C818A]">
                  生成中...
                </div>
              )}
            </div>

            <div className="font-mono text-xs text-[#5A5E66] dark:text-[#A6ACB5] break-all">
              {qrModalStaff.qrCode || qrModalStaff.employeeNumber}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
