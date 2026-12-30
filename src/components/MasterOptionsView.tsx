import React, { useMemo, useState } from 'react';
import {
  Check,
  Database,
  Download,
  Eye,
  EyeOff,
  GripVertical,
  Pencil,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { useLongPressReorder } from '../hooks/useLongPressReorder';
import {
  MASTER_OPTION_GROUPS,
  MasterOptionGroup,
  MasterOptionItem,
} from '../types';

interface MasterOptionsViewProps {
  masterOptions: MasterOptionItem[];
  sheetName: string;
  onSaveOption: (item: MasterOptionItem, isNew: boolean) => void;
  onDeleteOption: (id: string) => void;
  onReorderGroup: (group: MasterOptionGroup, orderedIds: string[]) => void;
  onImportMissing: (group?: MasterOptionGroup) => number;
}

const SECTION_GROUPS: Array<{
  sectionTitle: string;
  groups: MasterOptionGroup[];
}> = [
  { sectionTitle: 'スタッフ一覧', groups: ['staff_responsibility'] },
  { sectionTitle: '点検項目一覧', groups: ['inspection_timing', 'inspection_category'] },
  { sectionTitle: '施設一覧', groups: ['facility_category'] },
  { sectionTitle: '什器一覧', groups: ['fixture_category', 'fixture_location'] },
  { sectionTitle: '他一覧', groups: ['other_category', 'other_location'] },
];

export const MasterOptionsView: React.FC<MasterOptionsViewProps> = ({
  masterOptions,
  sheetName,
  onSaveOption,
  onDeleteOption,
  onReorderGroup,
  onImportMissing,
}) => {
  const [selectedGroup, setSelectedGroup] = useState<MasterOptionGroup>('staff_responsibility');
  const [showHidden, setShowHidden] = useState(false);

  const [newLabel, setNewLabel] = useState('');
  const [newRemarks, setNewRemarks] = useState('');
  const [addError, setAddError] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editRemarks, setEditRemarks] = useState('');
  const [editError, setEditError] = useState('');

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const metaByGroup = useMemo(
    () => new Map(MASTER_OPTION_GROUPS.map((m) => [m.group, m])),
    []
  );

  const activeMeta = metaByGroup.get(selectedGroup) || MASTER_OPTION_GROUPS[0];

  const countsByGroup = useMemo(() => {
    const map = new Map<MasterOptionGroup, { visible: number; hidden: number }>();
    MASTER_OPTION_GROUPS.forEach((m) => map.set(m.group, { visible: 0, hidden: 0 }));
    masterOptions.forEach((opt) => {
      const entry = map.get(opt.group);
      if (!entry) return;
      if (opt.hidden) entry.hidden += 1;
      else entry.visible += 1;
    });
    return map;
  }, [masterOptions]);

  const groupItemsAll = useMemo(
    () => masterOptions.filter((m) => m.group === selectedGroup),
    [masterOptions, selectedGroup]
  );

  const visibleItems = useMemo(
    () => groupItemsAll.filter((m) => (showHidden ? true : !m.hidden)),
    [groupItemsAll, showHidden]
  );

  const hiddenCount = useMemo(
    () => groupItemsAll.filter((m) => m.hidden).length,
    [groupItemsAll]
  );

  const showTempFeedback = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => {
      setFeedback((prev) => (prev === msg ? null : prev));
    }, 3500);
  };

  const handleSelectGroup = (group: MasterOptionGroup) => {
    setSelectedGroup(group);
    setEditingId(null);
    setConfirmDeleteId(null);
    setAddError('');
    setEditError('');
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newLabel.trim();
    if (!trimmed) {
      setAddError('項目名を入力してください。');
      return;
    }
    const duplicate = groupItemsAll.find(
      (item) => item.label.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (duplicate) {
      if (duplicate.hidden) {
        onSaveOption(
          {
            ...duplicate,
            hidden: false,
            remarks: newRemarks.trim() || duplicate.remarks,
            updatedAt: new Date().toISOString(),
          },
          false
        );
        setNewLabel('');
        setNewRemarks('');
        setAddError('');
        showTempFeedback(`非表示だった「${duplicate.label}」を再表示しました。`);
        return;
      }
      setAddError(`「${trimmed}」はすでに登録されています。`);
      return;
    }

    const now = new Date().toISOString();
    const item: MasterOptionItem = {
      id: `mopt-${selectedGroup}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      group: selectedGroup,
      label: trimmed,
      remarks: newRemarks.trim(),
      hidden: false,
      createdAt: now,
      updatedAt: now,
    };
    onSaveOption(item, true);
    setNewLabel('');
    setNewRemarks('');
    setAddError('');
    showTempFeedback(`「${trimmed}」を追加しました。`);
  };

  const startEdit = (item: MasterOptionItem) => {
    setEditingId(item.id);
    setEditLabel(item.label);
    setEditRemarks(item.remarks || '');
    setEditError('');
    setConfirmDeleteId(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditError('');
  };

  const commitEdit = (item: MasterOptionItem) => {
    const trimmed = editLabel.trim();
    if (!trimmed) {
      setEditError('項目名を入力してください。');
      return;
    }
    const duplicate = groupItemsAll.find(
      (other) =>
        other.id !== item.id && other.label.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (duplicate) {
      setEditError(`「${trimmed}」はすでに存在します。`);
      return;
    }
    onSaveOption(
      {
        ...item,
        label: trimmed,
        remarks: editRemarks.trim(),
        updatedAt: new Date().toISOString(),
      },
      false
    );
    setEditingId(null);
    setEditError('');
    showTempFeedback(`「${trimmed}」を更新しました。`);
  };

  const handleToggleHidden = (item: MasterOptionItem) => {
    const nextHidden = !item.hidden;
    onSaveOption(
      {
        ...item,
        hidden: nextHidden,
        updatedAt: new Date().toISOString(),
      },
      false
    );
    showTempFeedback(
      nextHidden ? `「${item.label}」を非表示にしました。` : `「${item.label}」を再表示しました。`
    );
  };

  const handleReorderItems = (fromId: string, toId: string) => {
    const allIds = groupItemsAll.map((i) => i.id);
    const fromIdx = allIds.indexOf(fromId);
    const toIdx = allIds.indexOf(toId);
    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
    const nextIds = [...allIds];
    const [moved] = nextIds.splice(fromIdx, 1);
    nextIds.splice(toIdx, 0, moved);
    onReorderGroup(selectedGroup, nextIds);
  };

  const optionReorder = useLongPressReorder({
    enabled: visibleItems.length > 1 && editingId === null && confirmDeleteId === null,
    onReorder: handleReorderItems,
  });

  const handleImportClick = (scopeGroup?: MasterOptionGroup) => {
    const added = onImportMissing(scopeGroup);
    if (added > 0) {
      showTempFeedback(`既存データから ${added}件 の選択肢を取り込みました。`);
    } else {
      showTempFeedback('未登録の候補はありませんでした。');
    }
  };

  return (
    <main className="flex-1 min-h-0 overflow-y-auto md:overflow-visible overflow-x-hidden overscroll-y-contain md:overscroll-auto bg-[#F4F4F1] dark:bg-[#14161A]">
      <div className="max-w-6xl mx-auto px-3 sm:px-5 py-4 sm:py-5 space-y-4">
        {/* Header */}
        <div className="rounded-xl border border-[#DFDFDA] dark:border-[#2B2F37] bg-white dark:bg-[#1B1E24] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[#2D5A7B] dark:text-[#78B2DC] shrink-0" />
              <h1 className="text-base sm:text-lg font-bold text-[#1C1E21] dark:text-[#ECEEF0]">
                選択肢マスタ管理
              </h1>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#EDF3F7] dark:bg-[#222B35] text-[#2D5A7B] dark:text-[#8BC1E8] border border-[#D4E2EC] dark:border-[#324354]">
                <Database className="w-3 h-3" />
                シート: {sheetName}
              </span>
            </div>
            <p className="text-xs text-[#6B707A] dark:text-[#969CA6] mt-1">
              スタッフの担当・点検項目のタイミング/区分・施設/什器/他の区分や場所を一覧管理し、スプレッドシートと双方向同期します。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleImportClick()}
              className="h-9 px-3 rounded-lg border border-[#D5D5CE] dark:border-[#343943] bg-[#FAFAF8] dark:bg-[#232730] hover:bg-[#EFEFEA] dark:hover:bg-[#2C313C] text-xs font-medium text-[#2A2E35] dark:text-[#DFE2E7] inline-flex items-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              全項目を既存データから取込
            </button>
          </div>
        </div>

        {feedback && (
          <div className="rounded-lg border border-[#BDD6E6] dark:border-[#2E485B] bg-[#EEF6FB] dark:bg-[#1A2934] px-3.5 py-2 text-xs text-[#1E4764] dark:text-[#9CCCEB] flex items-center justify-between gap-2">
            <span>{feedback}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10"
              aria-label="閉じる"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Main 2-column grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Group Selector */}
          <aside className="lg:col-span-4 space-y-2.5">
            {SECTION_GROUPS.map((section) => (
              <div
                key={section.sectionTitle}
                className="rounded-xl border border-[#DFDFDA] dark:border-[#2B2F37] bg-white dark:bg-[#1B1E24] p-2.5 space-y-1.5"
              >
                <div className="px-1.5 text-[11px] font-semibold text-[#6B707A] dark:text-[#9096A1]">
                  {section.sectionTitle}
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-1 gap-1.5">
                  {section.groups.map((groupKey) => {
                    const meta = metaByGroup.get(groupKey);
                    if (!meta) return null;
                    const count = countsByGroup.get(groupKey) || { visible: 0, hidden: 0 };
                    const isSelected = selectedGroup === groupKey;
                    return (
                      <button
                        key={groupKey}
                        type="button"
                        onClick={() => handleSelectGroup(groupKey)}
                        className={`w-full px-3 py-2 rounded-lg border text-left flex items-center justify-between gap-2 transition-colors ${
                          isSelected
                            ? 'border-[#2D5A7B] dark:border-[#5B96C2] bg-[#EFF5F9] dark:bg-[#1E2A35] text-[#1C1E21] dark:text-[#ECEEF0]'
                            : 'border-[#E6E6E0] dark:border-[#2A2E36] bg-[#FAFAF8] dark:bg-[#20242B] hover:bg-[#F1F1EC] dark:hover:bg-[#272B34] text-[#2B2F36] dark:text-[#D5D9E0]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate">{meta.fieldLabel}</div>
                          <div className="text-[10px] text-[#7A7F89] dark:text-[#8E95A0] truncate">
                            {meta.sheetLabel}
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-mono tabular-nums shrink-0 ${
                            isSelected
                              ? 'bg-[#2D5A7B] text-white'
                              : 'bg-[#E9E9E4] dark:bg-[#2D323C] text-[#555B65] dark:text-[#AEB4BF]'
                          }`}
                        >
                          {count.visible}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </aside>

          {/* Right Editor Panel */}
          <section className="lg:col-span-8 rounded-xl border border-[#DFDFDA] dark:border-[#2B2F37] bg-white dark:bg-[#1B1E24] overflow-hidden">
            {/* Group Header */}
            <div className="px-4 py-3.5 border-b border-[#E7E7E2] dark:border-[#2A2E36] flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[#EFEFEA] dark:bg-[#272B33] text-[#5A5F69] dark:text-[#A5ACB8]">
                    {activeMeta.sectionLabel}
                  </span>
                  <h2 className="text-sm sm:text-base font-bold text-[#1C1E21] dark:text-[#ECEEF0]">
                    {activeMeta.fieldLabel}
                  </h2>
                </div>
                <p className="text-[11px] text-[#757A84] dark:text-[#8E95A0] mt-0.5">
                  スプレッドシート種別名: <span className="font-medium">{activeMeta.sheetLabel}</span>
                  {visibleItems.length > 1 && (
                    <span className="ml-2 text-[#8E95A0]">
                      · ドラッグ / 長押しで並替
                    </span>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleImportClick(selectedGroup)}
                  className="h-8 px-2.5 rounded-lg border border-[#D8D8D2] dark:border-[#343943] bg-[#FAFAF8] dark:bg-[#232730] hover:bg-[#EFEFEA] dark:hover:bg-[#2C313C] text-[11px] font-medium text-[#373C45] dark:text-[#D5D9E0] inline-flex items-center gap-1 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  既存値を取り込む
                </button>
                {hiddenCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowHidden((prev) => !prev)}
                    className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
                      showHidden
                        ? 'border-[#2D5A7B] bg-[#EFF5F9] dark:bg-[#1E2A35] text-[#2D5A7B] dark:text-[#8BC1E8]'
                        : 'border-[#D8D8D2] dark:border-[#343943] bg-[#FAFAF8] dark:bg-[#232730] text-[#5A5F69] dark:text-[#A5ACB8]'
                    }`}
                  >
                    {showHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    非表示 ({hiddenCount})
                  </button>
                )}
              </div>
            </div>

            {/* Quick Add Form */}
            <form
              onSubmit={handleAdd}
              className="p-4 border-b border-[#ECECE7] dark:border-[#262A31] bg-[#FAF9F6] dark:bg-[#181B20] space-y-2"
            >
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  value={newLabel}
                  onChange={(e) => {
                    setNewLabel(e.target.value);
                    if (addError) setAddError('');
                  }}
                  placeholder={`新しい${activeMeta.fieldLabel}を入力（例: ${activeMeta.defaultValues[0] || ''}）`}
                  className="sm:col-span-6 h-9 px-3 rounded-lg border border-[#D4D4CD] dark:border-[#343943] bg-white dark:bg-[#20242B] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
                />
                <input
                  type="text"
                  value={newRemarks}
                  onChange={(e) => setNewRemarks(e.target.value)}
                  placeholder="備考（任意）"
                  className="sm:col-span-4 h-9 px-3 rounded-lg border border-[#D4D4CD] dark:border-[#343943] bg-white dark:bg-[#20242B] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
                />
                <button
                  type="submit"
                  className="sm:col-span-2 h-9 px-3 rounded-lg bg-[#2D5A7B] hover:bg-[#244A66] text-white text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  追加
                </button>
              </div>
              {addError && (
                <p className="text-[11px] text-[#C43E3E] dark:text-[#F07D7D]">{addError}</p>
              )}
            </form>

            {/* Items List */}
            {visibleItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#7C818A] dark:text-[#8E95A0] space-y-2">
                <p>この項目の選択肢はまだ登録されていません。</p>
                <p>上の入力欄から追加するか、「既存値を取り込む」を押してください。</p>
              </div>
            ) : (
              <div className="divide-y divide-[#ECECE7] dark:divide-[#262A31]">
                {visibleItems.map((item, idx) => {
                  const isEditing = editingId === item.id;
                  const isConfirmDelete = confirmDeleteId === item.id;
                  const isDragging = optionReorder.draggingId === item.id;
                  const isDragOver =
                    optionReorder.dragOverId === item.id &&
                    optionReorder.draggingId !== item.id;

                  return (
                    <div
                      key={item.id}
                      {...(!isEditing && !isConfirmDelete ? optionReorder.getItemProps(item.id) : {})}
                      style={!isEditing && !isConfirmDelete ? optionReorder.getDragStyle(item.id) : undefined}
                      className={`px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 select-none transition-colors ${
                        optionReorder.isTouchDragging && isDragging
                          ? 'bg-[#EAEAE6] dark:bg-[#24272C] shadow-lg ring-2 ring-[#2D5A7B] dark:ring-[#5B96C2]'
                          : isDragOver
                            ? 'bg-[#2D5A7B]/10 dark:bg-[#5B96C2]/15 ring-1 ring-inset ring-[#2D5A7B] dark:ring-[#5B96C2]'
                            : !isEditing && !isConfirmDelete && visibleItems.length > 1
                              ? 'cursor-grab active:cursor-grabbing hover:bg-[#FAF9F6] dark:hover:bg-[#20242C]'
                              : ''
                      } ${item.hidden ? 'opacity-60 bg-[#F7F7F4] dark:bg-[#171A1F]' : ''}`}
                    >
                      {isEditing ? (
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                            <input
                              type="text"
                              value={editLabel}
                              onChange={(e) => {
                                setEditLabel(e.target.value);
                                if (editError) setEditError('');
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitEdit(item);
                                } else if (e.key === 'Escape') {
                                  cancelEdit();
                                }
                              }}
                              autoFocus
                              className="sm:col-span-6 h-8 px-2.5 rounded-md border border-[#2D5A7B] bg-white dark:bg-[#20242B] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none"
                            />
                            <input
                              type="text"
                              value={editRemarks}
                              onChange={(e) => setEditRemarks(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitEdit(item);
                                } else if (e.key === 'Escape') {
                                  cancelEdit();
                                }
                              }}
                              placeholder="備考（任意）"
                              className="sm:col-span-6 h-8 px-2.5 rounded-md border border-[#D4D4CD] dark:border-[#343943] bg-white dark:bg-[#20242B] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
                            />
                          </div>
                          {editError && (
                            <p className="text-[11px] text-[#C43E3E] dark:text-[#F07D7D]">{editError}</p>
                          )}
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => commitEdit(item)}
                              className="h-7 px-2.5 rounded-md bg-[#2D5A7B] hover:bg-[#244A66] text-white text-[11px] font-medium inline-flex items-center gap-1"
                            >
                              <Check className="w-3 h-3" />
                              保存
                            </button>
                            <button
                              type="button"
                              onClick={cancelEdit}
                              className="h-7 px-2.5 rounded-md border border-[#D4D4CD] dark:border-[#343943] text-[11px] text-[#5A5F69] dark:text-[#A5ACB8] hover:bg-[#EFEFEA] dark:hover:bg-[#282C35]"
                            >
                              キャンセル
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="min-w-0 flex-1 flex items-center gap-2">
                            {visibleItems.length > 1 && (
                              <GripVertical
                                className="w-4 h-4 text-[#B0B5BD] dark:text-[#555B66] shrink-0"
                                aria-hidden="true"
                              />
                            )}
                            <span className="text-[11px] font-mono tabular-nums text-[#8E95A0] w-5 text-right shrink-0">
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs sm:text-sm font-medium text-[#1C1E21] dark:text-[#ECEEF0]">
                                  {item.label}
                                </span>
                                {item.hidden && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] bg-[#E8E8E2] dark:bg-[#2A2E36] text-[#6B707A] dark:text-[#9AA0A9]">
                                    非表示
                                  </span>
                                )}
                              </div>
                              {item.remarks && (
                                <div className="text-[11px] text-[#757A84] dark:text-[#8E95A0] truncate">
                                  {item.remarks}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {isConfirmDelete ? (
                              <>
                                <span className="text-[11px] text-[#C43E3E] dark:text-[#F07D7D] mr-1">
                                  完全に削除しますか？
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteOption(item.id);
                                    setConfirmDeleteId(null);
                                    showTempFeedback(`「${item.label}」を削除しました。`);
                                  }}
                                  className="h-7 px-2 rounded-md bg-[#C43E3E] hover:bg-[#A93232] text-white text-[11px] font-medium"
                                >
                                  削除
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="h-7 px-2 rounded-md border border-[#D4D4CD] dark:border-[#343943] text-[11px] text-[#5A5F69] dark:text-[#A5ACB8]"
                                >
                                  戻る
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (optionReorder.shouldSuppressClick()) return;
                                    startEdit(item);
                                  }}
                                  title="編集"
                                  className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[#5A5F69] dark:text-[#A5ACB8] hover:bg-[#EFEFEA] dark:hover:bg-[#282C35]"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (optionReorder.shouldSuppressClick()) return;
                                    handleToggleHidden(item);
                                  }}
                                  title={item.hidden ? '再表示' : '非表示'}
                                  className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[#5A5F69] dark:text-[#A5ACB8] hover:bg-[#EFEFEA] dark:hover:bg-[#282C35]"
                                >
                                  {item.hidden ? (
                                    <RotateCcw className="w-3.5 h-3.5" />
                                  ) : (
                                    <EyeOff className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (optionReorder.shouldSuppressClick()) return;
                                    setConfirmDeleteId(item.id);
                                  }}
                                  title="完全削除"
                                  className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[#8E95A0] hover:text-[#C43E3E] hover:bg-[#FDECEC] dark:hover:bg-[#3A2225]"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
};
