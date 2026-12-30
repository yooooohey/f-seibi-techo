import {
  AdhocMaintenance,
  AdhocMaintenanceDetail,
  AssetCategory,
  FacilityItem,
  FixtureItem,
  formatInspectionAssetIds,
  getStaffFullName,
  InspectionItem,
  InspectionLog,
  InspectionLogDetail,
  MaintenanceAsset,
  normalizeStaffAuthority,
  OtherEquipmentItem,
  parseInspectionAssetIds,
  StaffEmploymentStatus,
  StaffMember,
} from '../types';
import { normalizePartialDriveUrl } from '../utils/driveUrl';
import { normalizeIdKey, numericCanonicalKey } from '../utils/idLookup';
import { fillMissingStaffKana } from '../utils/japaneseKana';

export type ImportTargetEntity =
  | 'skip'
  | 'adhoc_maintenances'
  | 'adhoc_maintenance_details'
  | 'inspection_logs'
  | 'inspection_log_details'
  | 'inspections'
  | 'vessels'
  | 'vehicles'
  | 'facilities'
  | 'fixtures'
  | 'other_items'
  | 'staff';

export type ImportMergeMode = 'merge' | 'append';

export type ColumnValueKind = 'date' | 'number' | 'url' | 'email' | 'boolean' | 'text' | 'empty';

export interface AnalyzedColumn {
  index: number;
  letter: string;
  header: string;
  nonEmptyCount: number;
  fillRatio: number;
  inferredKind: ColumnValueKind;
  samples: string[];
}

export interface AnalyzedSheetTab {
  sheetId: number;
  title: string;
  index: number;
  hidden: boolean;
  isUrlGidMatch: boolean;
  totalRows: number;
  totalCols: number;
  rawRows: string[][];
  headerRowIndex: number;
  columns: AnalyzedColumn[];
  dataRowCount: number;
  suggestedTarget: ImportTargetEntity;
  confidence: number;
  suggestedMapping: Record<string, number | null>;
  suggestedDefaultAssetCategory: AssetCategory;
}

export interface AnalyzedSpreadsheet {
  spreadsheetId: string;
  title: string;
  urlGid: number | null;
  tabs: AnalyzedSheetTab[];
}

export interface TargetFieldSpec {
  key: string;
  label: string;
  required?: boolean;
  hint?: string;
  synonyms: string[];
}

export interface TabImportConfig {
  sheetId: number;
  enabled: boolean;
  target: ImportTargetEntity;
  headerRowIndex: number;
  mapping: Record<string, number | null>;
  defaultAssetCategory: AssetCategory;
}

export interface ImportedDatasetBundle {
  assets: MaintenanceAsset[];
  facilities: FacilityItem[];
  fixtures: FixtureItem[];
  otherItems: OtherEquipmentItem[];
  staff: StaffMember[];
  inspections: InspectionItem[];
  inspectionLogs: InspectionLog[];
  inspectionLogDetails: InspectionLogDetail[];
  adhocMaintenances: AdhocMaintenance[];
  adhocMaintenanceDetails: AdhocMaintenanceDetail[];
  skippedRows: number;
  tabSummaries: Array<{
    sheetTitle: string;
    target: ImportTargetEntity;
    rowCount: number;
  }>;
}

export const IMPORT_ENTITY_META: Record<
  ImportTargetEntity,
  { label: string; shortLabel: string; description: string }
> = {
  skip: {
    label: '取り込まない',
    shortLabel: '対象外',
    description: 'このタブはインポートしません',
  },
  adhoc_maintenances: {
    label: '整備（スプレッドシート標準）',
    shortLabel: '整備',
    description: '現在状況・対象・サムネイル・整備箇所・状態・所見・発見日・発見者・整備日程・担当・内容・完了日・報告等',
  },
  adhoc_maintenance_details: {
    label: '整備詳細（スプレッドシート標準）',
    shortLabel: '整備詳細',
    description: '整備id・メディア・表示順序・タイミング・備考',
  },
  inspection_logs: {
    label: '点検（スプレッドシート標準）',
    shortLabel: '点検',
    description: '点検日・セット（定期点検/日常点検）・対象・担当者・備考',
  },
  inspection_log_details: {
    label: '点検詳細（スプレッドシート標準）',
    shortLabel: '点検詳細',
    description: '点検id・点検名・点検結果・状態・作業・写真・整備予定・備考',
  },
  inspections: {
    label: '点検項目一覧',
    shortLabel: '点検項目',
    description: 'タイミング・対象・区分・点検名・内容・ポイント・画像・備考',
  },
  vessels: {
    label: '船舶',
    shortLabel: '船舶',
    description: '名称・呼称・船舶番号・型式・稼働時間・次回船検日・サムネイル・備考・非表示等',
  },
  vehicles: {
    label: '車両',
    shortLabel: '車両',
    description: '名称・呼称・ナンバー・型式・走行距離・次回車検日・サムネイル・備考・非表示等',
  },
  facilities: {
    label: '施設一覧',
    shortLabel: '施設一覧',
    description: '施設名・区分・場所・状態・管理担当・前回点検日・次回点検予定・写真・備考',
  },
  fixtures: {
    label: '什器一覧',
    shortLabel: '什器一覧',
    description: '品名・区分・数量・設置/保管場所・状態・型番/仕様・最終点検日・写真・備考',
  },
  other_items: {
    label: '他（項目外設備）',
    shortLabel: '他',
    description: '名称・区分・場所・状態・管理担当・前回点検日・次回点検予定・写真・備考',
  },
  staff: {
    label: 'スタッフ',
    shortLabel: 'スタッフ',
    description: '在籍状況・姓・名（または氏名）・区分・権限・担当・QRコード・写真・メール・LINE ID',
  },
};

export const TARGET_FIELDS: Record<
  Exclude<ImportTargetEntity, 'skip'>,
  TargetFieldSpec[]
> = {
  adhoc_maintenances: [
    { key: 'status', label: '現在状況', synonyms: ['現在状況', '状況', 'ステータス', 'status'] },
    { key: 'assetId', label: '対象（IDまたは名称）', synonyms: ['対象', '対象名', '対象id', '船名', '船舶名', '対象船', '船舶車両id', 'assetid', 'assetname'] },
    { key: 'beforePhotoUrl', label: 'サムネイル', synonyms: ['サムネイル', '整備前写真', '写真', '画像', 'thumbnail', 'thumbnailurl', 'beforephotourl'] },
    { key: 'location', label: '整備箇所', required: true, synonyms: ['整備箇所', '箇所', '部位', 'location'] },
    { key: 'condition', label: '状態', synonyms: ['状態', '症状', 'condition'] },
    { key: 'findings', label: '所見', synonyms: ['所見', '原因', '見解', 'findings'] },
    { key: 'foundDate', label: '発見日', synonyms: ['発見日', '発生日', '確認日', 'founddate'] },
    { key: 'discoverer', label: '発見者', synonyms: ['発見者', '報告者', 'discoverer', 'discovererstaffid'] },
    { key: 'abnormalityEmail', label: '異状メール', synonyms: ['異状メール', '異常メール', 'abnormalityemail'] },
    { key: 'abnormalityReport', label: '異状報告', synonyms: ['異状報告', '異常報告', 'abnormalityreport'] },
    { key: 'maintenanceSchedule', label: '整備日程', synonyms: ['整備日程', '予定日', '整備予定', 'maintenanceschedule'] },
    { key: 'maintenanceStartDate', label: '開始予定日', synonyms: ['開始予定日', '整備開始予定日', '開始日', 'maintenancestartdate'] },
    { key: 'maintenanceEndDate', label: '終了予定日', synonyms: ['終了予定日', '整備終了予定日', '完了予定日', 'maintenanceenddate'] },
    { key: 'plannedWorkDays', label: '作業日数予定', synonyms: ['作業日数予定', '予定作業日数', '作業日数', '実働予定日数', 'plannedworkdays'] },
    { key: 'maintenancePlace', label: '整備場所', synonyms: ['整備場所', '場所', '作業場所', 'maintenanceplace'] },
    { key: 'assignee', label: '担当', synonyms: ['担当', '担当者', '作業者', 'assignee', 'assigneestaffid'] },
    { key: 'workContent', label: '内容', synonyms: ['内容', '整備内容', '作業内容', 'workcontent'] },
    { key: 'reviewer', label: '確認者', synonyms: ['確認者', '承認者', 'reviewer', 'reviewerstaffid'] },
    { key: 'completedDate', label: '完了日', synonyms: ['完了日', '終了日', 'completeddate'] },
    { key: 'remarks', label: '備考', synonyms: ['備考', 'メモ', 'remarks'] },
    { key: 'maintenanceEmail', label: '整備メール', synonyms: ['整備メール', '完了メール', 'maintenanceemail'] },
    { key: 'maintenanceReport', label: '整備報告', synonyms: ['整備報告', '完了報告', 'maintenancereport'] },
    { key: 'oneWord', label: '一言', synonyms: ['一言', 'ひとこと', 'コメント', 'oneword'] },
    { key: 'id', label: 'id（任意）', synonyms: ['id', '整備id', '臨時整備id', 'adhocmaintenanceid'] },
  ],
  adhoc_maintenance_details: [
    { key: 'adhocMaintenanceId', label: '整備id（親との紐づけ）', synonyms: ['整備id', '臨時整備id', 'adhocmaintenanceid', '親id', 'id'] },
    { key: 'mediaUrl', label: 'メディア', synonyms: ['メディア', '写真', '動画', '画像', 'media', 'mediaurl'] },
    { key: 'displayOrder', label: '表示順序', synonyms: ['表示順序', '表示順', '順序', '並び順', 'order', 'displayorder'] },
    { key: 'timing', label: 'タイミング', synonyms: ['タイミング', '工程', '区分', 'timing'] },
    { key: 'remarks', label: '備考', synonyms: ['備考', 'メモ', 'コメント', 'remarks'] },
    { key: 'id', label: '詳細id（任意）', synonyms: ['詳細id', 'detailid', 'id'] },
  ],
  inspection_logs: [
    {
      key: 'date',
      label: '点検日',
      required: true,
      synonyms: ['点検日', '実施日', '日付', 'date'],
    },
    {
      key: 'setType',
      label: 'セット（定期点検/日常点検）',
      synonyms: ['セット', '種別', '区分', '点検種別', 'set', 'settype'],
    },
    {
      key: 'assetId',
      label: '対象（IDまたは名称）',
      synonyms: ['対象', '対象名', '対象id', '船名', '船舶名', '対象船', '船舶車両id', 'assetid', 'assetname'],
    },
    {
      key: 'assignee',
      label: '担当者（スタッフIDまたは氏名）',
      synonyms: ['担当者', '点検者', '実施者', 'スタッフid', 'staffid', 'assignee'],
    },
    {
      key: 'remarks',
      label: '備考',
      synonyms: ['備考', 'メモ', '特記事項', 'remarks', 'memo'],
    },
    {
      key: 'id',
      label: 'id（任意）',
      synonyms: ['id', '点検id', 'inspectionlogid'],
    },
  ],
  inspection_log_details: [
    {
      key: 'inspectionLogId',
      label: '点検id（親点検との紐づけ）',
      synonyms: ['点検id', 'inspectionlogid', '親id', 'id'],
    },
    {
      key: 'title',
      label: '点検名',
      required: true,
      synonyms: ['点検名', '点検項目', '点検項目名', '項目名', 'title', 'inspectionitemid'],
    },
    {
      key: 'result',
      label: '点検結果',
      synonyms: ['点検結果', '結果', '判定', 'result'],
    },
    {
      key: 'condition',
      label: '状態',
      synonyms: ['状態', '状況', 'コンディション', 'condition', 'state'],
    },
    {
      key: 'work',
      label: '作業',
      synonyms: ['作業', '処置', '対応', 'work', 'action'],
    },
    {
      key: 'photoUrl',
      label: '写真URL',
      synonyms: ['写真', '画像', '写真url', 'photo', 'photourl', 'image'],
    },
    {
      key: 'plannedMaintenanceDate',
      label: '整備予定',
      synonyms: ['整備予定', '整備予定日', '次回予定', 'plannedmaintenancedate'],
    },
    {
      key: 'remarks',
      label: '備考',
      synonyms: ['備考', 'メモ', 'remarks', 'memo'],
    },
    {
      key: 'id',
      label: '詳細id（任意）',
      synonyms: ['詳細id', 'detailid'],
    },
  ],
  inspections: [
    {
      key: 'timing',
      label: 'タイミング',
      synonyms: ['タイミング', '周期', '頻度', '実施時期', '時期', '点検時期', 'timing', 'cycle', 'frequency'],
    },
    {
      key: 'assetId',
      label: '対象',
      hint: 'カンマ区切り・名称一致にも対応（施設・什器・車両・船舶・他）',
      synonyms: [
        '対象',
        '対象id',
        '対象の船舶車両id',
        '対象船舶車両id',
        '船舶車両id',
        '対象の船舶車両',
        '対象船舶車両',
        '対象船舶',
        '対象車両',
        '船名',
        '車両名',
        'assetid',
        'asset_id',
        'targetasset',
      ],
    },
    {
      key: 'category',
      label: '区分',
      synonyms: ['区分', 'カテゴリ', 'カテゴリー', '分類', '種別', '部位', '系統', 'category', 'group'],
    },
    {
      key: 'title',
      label: '点検名',
      required: true,
      synonyms: ['点検名', '点検項目', '点検項目名', '項目名', 'チェック項目', '項目', '名称', '件名', 'タイトル', 'title', 'name', 'item'],
    },
    {
      key: 'content',
      label: '内容',
      synonyms: ['内容', '点検内容', '手順', '作業内容', '詳細', '説明', '確認内容', 'content', 'description', 'details'],
    },
    {
      key: 'checkPoint',
      label: 'ポイント',
      synonyms: ['ポイント', '確認ポイント', '注意点', '基準', '判定基準', '合否基準', '規定値', 'checkpoint', 'check_point', 'point', 'criteria'],
    },
    {
      key: 'diagramUrl',
      label: '図説画像URL',
      synonyms: ['図説画像', '図説', '説明図', '図面', '箇所図', 'diagramurl', 'diagram'],
    },
    {
      key: 'referenceUrl',
      label: 'イメージ画像URL',
      synonyms: ['イメージ画像', 'イメージ', '参考画像', '写真', '画像', '画像url', 'referenceurl', 'image', 'photo'],
    },
    {
      key: 'remarks',
      label: '備考',
      synonyms: ['備考', 'メモ', '注記', '補足', '特記事項', 'remarks', 'memo', 'note', 'notes'],
    },
    {
      key: 'id',
      label: 'ID（任意）',
      synonyms: ['id', '点検id', '項目id', '番号', 'no', 'no.', 'code', 'コード'],
    },
  ],
  vessels: [
    {
      key: 'name',
      label: '名称（船名）',
      required: true,
      synonyms: ['名称', '船名', '艇名', '船舶名', '名前', 'name', 'title'],
    },
    {
      key: 'nickname',
      label: '呼称',
      synonyms: ['呼称', '通称', '愛称', '略称', '呼び名', '別名', 'nickname', 'alias'],
    },
    {
      key: 'registrationNo',
      label: '船舶番号',
      synonyms: ['船舶番号', '漁船登録番号', '登録番号', '登録記号', 'registrationno', 'registration'],
    },
    {
      key: 'model',
      label: '型式・船型',
      synonyms: ['型式', '船型', '主機型式', 'エンジン型式', 'モデル', 'メーカー', 'model', 'spec'],
    },
    {
      key: 'meterValue',
      label: '稼働時間 (h)',
      synonyms: ['稼働時間', 'アワー', 'アワーメーター', 'メーター', 'metervalue', 'meter', 'hours'],
    },
    {
      key: 'nextInspectionDate',
      label: '次回船検日',
      synonyms: ['次回船検日', '船検満了日', '次回検査日', '検査期限', '有効期限', 'nextinspectiondate'],
    },
    {
      key: 'registeredDate',
      label: '登録日',
      synonyms: ['登録日', '就航日', '導入日', '購入日', 'registereddate'],
    },
    {
      key: 'hidden',
      label: '非表示フラグ',
      synonyms: ['非表示', '非表示フラグ', '無効', '廃船', 'hidden', 'archived'],
    },
    {
      key: 'thumbnailUrl',
      label: 'サムネイル写真URL',
      synonyms: ['サムネイル', 'メディア', 'サムネイル写真', '写真', '画像', 'media', 'mediaurl', 'thumbnailurl', 'photo', 'image'],
    },
    {
      key: 'memo',
      label: '備考・メモ',
      synonyms: ['備考', 'メモ', '特記事項', 'コメント', 'memo', 'remarks', 'note'],
    },
    {
      key: 'id',
      label: 'ID（任意）',
      synonyms: ['id', '船舶id', '船舶車両id', '資産id', '管理番号', 'assetid', 'code'],
    },
  ],
  vehicles: [
    {
      key: 'name',
      label: '名称（車名）',
      required: true,
      synonyms: ['名称', '車名', '車両名', '名前', 'name', 'title'],
    },
    {
      key: 'nickname',
      label: '呼称',
      synonyms: ['呼称', '通称', '愛称', '略称', '呼び名', '別名', 'nickname', 'alias'],
    },
    {
      key: 'registrationNo',
      label: 'ナンバー・登録番号',
      synonyms: ['ナンバー', '車両番号', '登録番号', '登録記号', 'registrationno', 'registration', 'plate'],
    },
    {
      key: 'model',
      label: '型式・車種',
      synonyms: ['型式', '車種', 'モデル', 'メーカー', 'model', 'spec'],
    },
    {
      key: 'meterValue',
      label: '走行距離 (km)',
      synonyms: ['走行距離', 'オドメーター', 'メーター', 'metervalue', 'meter', 'mileage'],
    },
    {
      key: 'nextInspectionDate',
      label: '次回車検日',
      synonyms: ['次回車検日', '車検満了日', '次回検査日', '検査期限', '有効期限', 'nextinspectiondate'],
    },
    {
      key: 'registeredDate',
      label: '登録日',
      synonyms: ['登録日', '初年度登録', '導入日', '購入日', 'registereddate'],
    },
    {
      key: 'hidden',
      label: '非表示フラグ',
      synonyms: ['非表示', '非表示フラグ', '無効', '廃車', 'hidden', 'archived'],
    },
    {
      key: 'thumbnailUrl',
      label: 'サムネイル写真URL',
      synonyms: ['サムネイル', 'メディア', 'サムネイル写真', '写真', '画像', 'media', 'mediaurl', 'thumbnailurl', 'photo', 'image'],
    },
    {
      key: 'memo',
      label: '備考・メモ',
      synonyms: ['備考', 'メモ', '特記事項', 'コメント', 'memo', 'remarks', 'note'],
    },
    {
      key: 'id',
      label: 'ID（任意）',
      synonyms: ['id', '車両id', '船舶車両id', '資産id', '管理番号', 'assetid', 'code'],
    },
  ],
  facilities: [
    {
      key: 'name',
      label: '施設名',
      required: true,
      synonyms: ['施設名', '名称', '設備名', '建物名', '名前', 'name', 'facilityname'],
    },
    {
      key: 'category',
      label: '区分',
      synonyms: ['区分', '種別', 'カテゴリ', '分類', 'category', 'type'],
    },
    {
      key: 'location',
      label: '場所',
      synonyms: ['場所', '所在地', '設置場所', 'エリア', '住所', 'location', 'place'],
    },
    {
      key: 'status',
      label: '状態',
      synonyms: ['状態', '状況', 'ステータス', '稼働状況', 'status', 'condition'],
    },
    {
      key: 'manager',
      label: '管理担当',
      synonyms: ['管理担当', '担当者', '責任者', '担当', 'manager', 'assignee'],
    },
    {
      key: 'lastCheckedDate',
      label: '前回点検日',
      synonyms: ['前回点検日', '最終点検日', '点検日', 'lastcheckeddate'],
    },
    {
      key: 'nextCheckDate',
      label: '次回点検予定',
      synonyms: ['次回点検予定', '次回点検日', '点検予定日', 'nextcheckdate'],
    },
    {
      key: 'thumbnailUrl',
      label: '写真URL',
      synonyms: ['写真', '画像', 'メディア', 'サムネイル', 'thumbnailurl', 'photo', 'image'],
    },
    {
      key: 'remarks',
      label: '備考',
      synonyms: ['備考', 'メモ', '特記事項', 'remarks', 'memo', 'note'],
    },
    {
      key: 'hidden',
      label: '非表示フラグ',
      synonyms: ['非表示', '無効', 'hidden', 'archived'],
    },
    {
      key: 'id',
      label: 'ID（任意）',
      synonyms: ['id', '施設id', 'facilityid'],
    },
  ],
  fixtures: [
    {
      key: 'name',
      label: '品名',
      required: true,
      synonyms: ['品名', '什器名', '備品名', '名称', '名前', 'name', 'fixturename'],
    },
    {
      key: 'category',
      label: '区分',
      synonyms: ['区分', '種類', 'カテゴリ', '分類', '種別', 'category', 'type'],
    },
    {
      key: 'quantity',
      label: '数量',
      synonyms: ['数量', '個数', '点数', '台数', '在庫数', 'quantity', 'count', 'qty'],
    },
    {
      key: 'location',
      label: '設置・保管場所',
      synonyms: ['設置保管場所', '設置場所', '保管場所', '収納場所', '場所', 'location', 'place'],
    },
    {
      key: 'condition',
      label: '状態',
      synonyms: ['状態', 'コンディション', '状況', 'condition', 'status'],
    },
    {
      key: 'spec',
      label: '型番・仕様',
      synonyms: ['型番仕様', '仕様', '型番', '型式', 'メーカー', 'サイズ', 'spec', 'model'],
    },
    {
      key: 'lastCheckedDate',
      label: '最終点検日',
      synonyms: ['最終点検日', '最終手入れ日', '点検日', 'lastcheckeddate'],
    },
    {
      key: 'thumbnailUrl',
      label: '写真URL',
      synonyms: ['写真', '画像', 'メディア', 'サムネイル', 'thumbnailurl', 'photo', 'image'],
    },
    {
      key: 'remarks',
      label: '備考',
      synonyms: ['備考', 'メモ', '特記事項', 'remarks', 'memo', 'note'],
    },
    {
      key: 'hidden',
      label: '非表示フラグ',
      synonyms: ['非表示', '無効', 'hidden', 'archived'],
    },
    {
      key: 'id',
      label: 'ID（任意）',
      synonyms: ['id', '什器id', '備品id', 'fixtureid'],
    },
  ],
  other_items: [
    {
      key: 'name',
      label: '名称',
      required: true,
      synonyms: ['名称', '設備名', '機材名', '品名', '項目名', 'name', 'title'],
    },
    {
      key: 'category',
      label: '区分',
      synonyms: ['区分', '種別', 'カテゴリ', '分類', 'category', 'type'],
    },
    {
      key: 'location',
      label: '場所',
      synonyms: ['場所', '設置場所', '保管場所', '設置・保管場所', '所在地', 'location'],
    },
    {
      key: 'status',
      label: '状態',
      synonyms: ['状態', '状況', 'ステータス', 'status', 'condition'],
    },
    {
      key: 'manager',
      label: '管理担当',
      synonyms: ['管理担当', '担当者', '担当', '責任者', 'manager', 'assignee'],
    },
    {
      key: 'lastCheckedDate',
      label: '前回点検日',
      synonyms: ['前回点検日', '最終点検日', '点検日', 'lastcheckeddate'],
    },
    {
      key: 'nextCheckDate',
      label: '次回点検予定',
      synonyms: ['次回点検予定', '次回点検日', '次回予定', 'nextcheckdate'],
    },
    {
      key: 'thumbnailUrl',
      label: '写真URL',
      synonyms: ['写真', '画像', 'メディア', 'サムネイル', 'thumbnailurl', 'photo'],
    },
    {
      key: 'remarks',
      label: '備考',
      synonyms: ['備考', 'メモ', '特記事項', 'remarks', 'memo', 'note'],
    },
    {
      key: 'hidden',
      label: '非表示フラグ',
      synonyms: ['非表示', '無効', 'hidden', 'archived'],
    },
    {
      key: 'id',
      label: 'ID（任意）',
      synonyms: ['id', '設備id', 'otherid'],
    },
  ],
  staff: [
    {
      key: 'employmentStatus',
      label: '在籍状況',
      synonyms: ['在籍状況', '在籍', 'ステータス', '状態', '区分', 'employmentstatus', 'status'],
    },
    {
      key: 'employeeNumber',
      label: '社員番号',
      synonyms: ['社員番号', '従業員番号', '社員コード', 'employeenumber', 'employee_number', 'empno'],
    },
    {
      key: 'lastName',
      label: '姓',
      synonyms: ['姓', '苗字', '名字', 'lastname', 'last_name', 'familyname'],
    },
    {
      key: 'firstName',
      label: '名',
      synonyms: ['名', '下の名前', 'firstname', 'first_name', 'givenname'],
    },
    {
      key: 'lastNameKana',
      label: '姓の読み仮名',
      synonyms: [
        '姓の読み仮名',
        '姓読み仮名',
        '姓よみがな',
        '姓カナ',
        '姓かな',
        'セイ',
        'lastnamekana',
        'last_name_kana',
      ],
    },
    {
      key: 'firstNameKana',
      label: '名の読み仮名',
      synonyms: [
        '名の読み仮名',
        '名読み仮名',
        '名よみがな',
        '名カナ',
        '名かな',
        'メイ',
        'firstnamekana',
        'first_name_kana',
      ],
    },
    {
      key: 'fullName',
      label: '氏名（姓名まとめ・自動分割）',
      hint: '姓・名が分かれていない列向け',
      synonyms: ['氏名', '名前', 'スタッフ名', '担当者名', 'フルネーム', 'fullname', 'name'],
    },
    {
      key: 'department',
      label: '所属',
      synonyms: ['所属', '部署', '部門', '所属部署', 'department', 'dept', 'team'],
    },
    {
      key: 'role',
      label: '区分',
      synonyms: ['区分', '雇用区分', 'ロール', '役割', '種別', 'role'],
    },
    {
      key: 'authority',
      label: '権限（管理者 / 一般 / 開発者）',
      synonyms: ['権限', 'アクセス権限', 'アプリ権限', 'authority', 'permission'],
    },
    {
      key: 'responsibility',
      label: '担当（カンマ区切り複数可）',
      synonyms: ['担当', '職責', '役職', '担当業務', '肩書', 'responsibility', 'position', 'title'],
    },
    {
      key: 'password',
      label: 'パスワード',
      synonyms: ['パスワード', 'password', 'pass', 'loginpassword'],
    },
    {
      key: 'qrCode',
      label: 'QRコード',
      synonyms: ['qrコード', 'qr', 'スタッフコード', 'コード', 'qrcode'],
    },
    {
      key: 'photoUrl',
      label: '写真URL',
      synonyms: ['写真', '顔写真', 'アイコン', '画像', 'photourl', 'photo', 'avatar'],
    },
    {
      key: 'email',
      label: 'メール',
      synonyms: ['メール', 'メールアドレス', 'eメール', 'email', 'mail'],
    },
    {
      key: 'lineId',
      label: 'ラインID',
      synonyms: ['ラインid', 'lineid', 'line_id', 'line', 'ライン'],
    },
    {
      key: 'id',
      label: 'ID（任意）',
      synonyms: ['id', 'スタッフid', '社員id', 'staffid'],
    },
  ],
};

const TAB_NAME_HINTS: Array<{
  target: Exclude<ImportTargetEntity, 'skip'>;
  keywords: string[];
  weight: number;
}> = [
  { target: 'adhoc_maintenance_details', keywords: ['整備詳細', '臨時整備詳細', '臨時整備明細', '整備メディア'], weight: 6 },
  { target: 'adhoc_maintenances', keywords: ['整備', '臨時整備', '臨時点検', '緊急整備'], weight: 6 },
  { target: 'inspection_log_details', keywords: ['点検詳細', '点検明細', '点検結果'], weight: 6 },
  { target: 'inspection_logs', keywords: ['点検記録', '点検実績', '定期点検', '日常点検'], weight: 5 },
  { target: 'inspections', keywords: ['点検項目', '点検一覧', '点検マスタ', 'チェックリスト', 'checklist'], weight: 5 },
  { target: 'staff', keywords: ['スタッフ', '社員', '従業員', '名簿', 'メンバー', '担当', 'staff', 'member'], weight: 4 },
  { target: 'facilities', keywords: ['施設一覧', '施設マスタ', '施設', 'facility', 'facilities'], weight: 6 },
  { target: 'fixtures', keywords: ['什器一覧', '什器マスタ', '什器', '備品一覧', '備品', 'fixture', 'fixtures'], weight: 6 },
  { target: 'other_items', keywords: ['他', 'その他設備', 'その他機材', '項目外設備', 'other'], weight: 6 },
  { target: 'vessels', keywords: ['船舶', '船マスタ', '船一覧', 'vessel', 'vessels', 'ship'], weight: 6 },
  { target: 'vehicles', keywords: ['車両', '車マスタ', '車一覧', 'vehicle', 'vehicles', 'car'], weight: 6 },
];

export function extractSpreadsheetIdAndGid(input: string): {
  spreadsheetId: string | null;
  gid: number | null;
} {
  const trimmed = input.trim();
  if (!trimmed) return { spreadsheetId: null, gid: null };

  const idMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  let spreadsheetId: string | null = idMatch ? idMatch[1] : null;
  if (!spreadsheetId && /^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) {
    spreadsheetId = trimmed;
  }

  const gidMatch = trimmed.match(/[?&#]gid=(\d+)/);
  const gid = gidMatch ? Number(gidMatch[1]) : null;

  return { spreadsheetId, gid: Number.isFinite(gid) ? gid : null };
}

export function columnIndexToLetter(index: number): string {
  let n = index;
  let result = '';
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

function normalizeToken(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[\s　_\-()（）［］[\]・/／:：]/g, '');
}

function inferColumnKind(values: string[]): ColumnValueKind {
  const nonEmpty = values.filter((v) => v.trim() !== '');
  if (nonEmpty.length === 0) return 'empty';
  const sample = nonEmpty.slice(0, 40);

  let dateHits = 0;
  let numHits = 0;
  let urlHits = 0;
  let emailHits = 0;
  let boolHits = 0;

  for (const raw of sample) {
    const v = raw.trim();
    const low = v.toLowerCase();
    if (/^https?:\/\//i.test(v)) urlHits++;
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) emailHits++;
    if (/^\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?/.test(v)) dateHits++;
    if (
      low === 'true' ||
      low === 'false' ||
      v === 'はい' ||
      v === 'いいえ' ||
      v === '○' ||
      v === '×' ||
      v === '有' ||
      v === '無' ||
      v === '✓'
    ) {
      boolHits++;
    }
    const numCleaned = v.replace(/[,¥円hHkmKM日\s]/g, '');
    if (numCleaned !== '' && !Number.isNaN(Number(numCleaned))) numHits++;
  }

  const threshold = Math.max(1, Math.ceil(sample.length * 0.6));
  if (urlHits >= threshold) return 'url';
  if (emailHits >= threshold) return 'email';
  if (dateHits >= threshold) return 'date';
  if (boolHits >= threshold) return 'boolean';
  if (numHits >= threshold) return 'number';
  return 'text';
}


const ALL_SYNONYMS = new Set<string>(
  Object.values(TARGET_FIELDS).flatMap((fields) =>
    fields.flatMap((f) => f.synonyms.map((s) => normalizeToken(s)))
  )
);

export function detectHeaderRowIndex(rawRows: string[][]): number {
  if (rawRows.length === 0) return 0;
  const maxScan = Math.min(rawRows.length, 10);
  let bestIdx = 0;
  let bestScore = -1;

  for (let r = 0; r < maxScan; r++) {
    const row = rawRows[r] || [];
    const nonEmptyCells = row.map((c) => String(c ?? '').trim()).filter(Boolean);
    if (nonEmptyCells.length === 0) continue;

    const uniqueCells = new Set(nonEmptyCells);
    let synonymMatches = 0;
    let shortTextCount = 0;
    let numericOnlyCount = 0;

    for (const cell of nonEmptyCells) {
      const norm = normalizeToken(cell);
      if (ALL_SYNONYMS.has(norm)) synonymMatches += 3;
      else {
        for (const syn of ALL_SYNONYMS) {
          if (syn.length >= 2 && (norm.includes(syn) || syn.includes(norm))) {
            synonymMatches += 1;
            break;
          }
        }
      }
      if (cell.length <= 24 && !/^https?:\/\//i.test(cell)) shortTextCount++;
      if (/^[\d,.\-/]+$/.test(cell)) numericOnlyCount++;
    }

    const score =
      nonEmptyCells.length * 2 +
      uniqueCells.size +
      synonymMatches * 2.5 +
      shortTextCount -
      numericOnlyCount * 2 -
      r * 0.4;

    if (score > bestScore) {
      bestScore = score;
      bestIdx = r;
    }
  }
  return bestIdx;
}

export function buildAnalyzedColumns(
  rawRows: string[][],
  headerRowIndex: number
): { columns: AnalyzedColumn[]; dataRowCount: number } {
  const headerRow = rawRows[headerRowIndex] || [];
  const dataRows = rawRows.slice(headerRowIndex + 1).filter((row) =>
    row.some((cell) => String(cell ?? '').trim() !== '')
  );

  let maxCols = headerRow.length;
  for (let i = 0; i < Math.min(dataRows.length, 50); i++) {
    if (dataRows[i].length > maxCols) maxCols = dataRows[i].length;
  }

  const columns: AnalyzedColumn[] = [];
  for (let c = 0; c < maxCols; c++) {
    const letter = columnIndexToLetter(c);
    const rawHeader = String(headerRow[c] ?? '').trim();
    const header = rawHeader || `列${letter}`;
    const colValues = dataRows.map((r) => String(r[c] ?? '').trim());
    const nonEmpty = colValues.filter(Boolean);
    const samples = Array.from(new Set(nonEmpty)).slice(0, 3);
    columns.push({
      index: c,
      letter,
      header,
      nonEmptyCount: nonEmpty.length,
      fillRatio: dataRows.length > 0 ? nonEmpty.length / dataRows.length : 0,
      inferredKind: inferColumnKind(nonEmpty),
      samples,
    });
  }

  return { columns, dataRowCount: dataRows.length };
}

export function suggestMappingForTarget(
  columns: AnalyzedColumn[],
  target: ImportTargetEntity
): Record<string, number | null> {
  if (target === 'skip') return {};
  const specs = TARGET_FIELDS[target];
  const mapping: Record<string, number | null> = {};
  const usedCols = new Set<number>();

  // Score every (field, column) pair and greedily assign highest matches first
  const candidates: Array<{ fieldKey: string; colIndex: number; score: number }> = [];

  for (const spec of specs) {
    const normSyns = spec.synonyms.map((s) => normalizeToken(s));
    for (const col of columns) {
      const normHeader = normalizeToken(col.header);
      if (!normHeader || /^列[a-z]+$/.test(normHeader)) continue;
      let best = 0;
      for (const syn of normSyns) {
        if (!syn) continue;
        if (normHeader === syn) {
          const exactBonus = spec.key === 'id' && syn === 'id' ? 105 : 100;
          best = Math.max(best, exactBonus);
        } else if (normHeader.includes(syn) && syn.length >= 2) {
          best = Math.max(best, 65 + Math.min(20, syn.length * 3));
        } else if (syn.includes(normHeader) && normHeader.length >= 2) {
          best = Math.max(best, 50 + Math.min(15, normHeader.length * 3));
        }
      }
      if (best > 0) {
        candidates.push({ fieldKey: spec.key, colIndex: col.index, score: best });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  for (const spec of specs) {
    mapping[spec.key] = null;
  }

  for (const cand of candidates) {
    if (mapping[cand.fieldKey] !== null) continue;
    if (usedCols.has(cand.colIndex)) continue;
    mapping[cand.fieldKey] = cand.colIndex;
    usedCols.add(cand.colIndex);
  }

  return mapping;
}

export function detectSuggestedTarget(
  tabTitle: string,
  columns: AnalyzedColumn[],
  dataRowCount: number
): {
  target: ImportTargetEntity;
  confidence: number;
  mapping: Record<string, number | null>;
  defaultAssetCategory: AssetCategory;
} {
  const normTitle = normalizeToken(tabTitle);
  const defaultAssetCategory: AssetCategory =
    normTitle.includes('車') || normTitle.includes('vehicle') || normTitle.includes('car')
      ? '車両'
      : '船舶';

  if (dataRowCount === 0 || columns.length === 0) {
    return { target: 'skip', confidence: 0, mapping: {}, defaultAssetCategory };
  }

  const entities: Array<Exclude<ImportTargetEntity, 'skip'>> = [
    'adhoc_maintenances',
    'adhoc_maintenance_details',
    'inspection_logs',
    'inspection_log_details',
    'inspections',
    'facilities',
    'fixtures',
    'other_items',
    'vessels',
    'vehicles',
    'staff',
  ];

  let bestEntity: ImportTargetEntity = 'skip';
  let bestScore = 0;
  let bestMapping: Record<string, number | null> = {};

  for (const entity of entities) {
    const mapping = suggestMappingForTarget(columns, entity);
    const matchedFields = Object.values(mapping).filter((v) => v !== null).length;

    let titleBonus = 0;
    for (const hint of TAB_NAME_HINTS) {
      if (hint.target === entity) {
        if (hint.keywords.some((kw) => normTitle.includes(normalizeToken(kw)))) {
          titleBonus += hint.weight;
        }
      }
    }

    const requiredSpecs = TARGET_FIELDS[entity].filter((f) => f.required);
    const requiredMatched = requiredSpecs.every((f) => mapping[f.key] !== null);
    const score = matchedFields * 2 + titleBonus + (requiredMatched ? 2 : 0);

    if (score > bestScore && (matchedFields >= 2 || (titleBonus >= 3 && matchedFields >= 1))) {
      bestScore = score;
      bestEntity = entity;
      bestMapping = mapping;
    }
  }

  const confidence = Math.min(100, Math.round((bestScore / 14) * 100));
  return {
    target: bestEntity,
    confidence,
    mapping: bestMapping,
    defaultAssetCategory,
  };
}

export function reanalyzeTabWithHeaderRow(
  tab: AnalyzedSheetTab,
  headerRowIndex: number,
  targetOverride?: ImportTargetEntity
): AnalyzedSheetTab {
  const safeRowIdx = Math.max(0, Math.min(headerRowIndex, Math.max(0, tab.rawRows.length - 1)));
  const { columns, dataRowCount } = buildAnalyzedColumns(tab.rawRows, safeRowIdx);
  const detected = detectSuggestedTarget(tab.title, columns, dataRowCount);
  const target = targetOverride ?? detected.target;
  const mapping =
    targetOverride !== undefined
      ? suggestMappingForTarget(columns, targetOverride)
      : detected.mapping;

  return {
    ...tab,
    headerRowIndex: safeRowIdx,
    columns,
    dataRowCount,
    suggestedTarget: detected.target,
    confidence: detected.confidence,
    suggestedMapping: mapping,
    suggestedDefaultAssetCategory: detected.defaultAssetCategory,
  };
}

export class SheetsApiAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SheetsApiAuthError';
  }
}

export async function fetchAndAnalyzeSpreadsheet(
  urlOrId: string,
  accessToken: string
): Promise<AnalyzedSpreadsheet> {
  const { spreadsheetId, gid } = extractSpreadsheetIdAndGid(urlOrId);
  if (!spreadsheetId) {
    throw new Error('有効なGoogleスプレッドシートのURLまたはIDを入力してください。');
  }

  const metaFields =
    'spreadsheetId,properties.title,sheets(properties(sheetId,title,index,hidden,gridProperties(rowCount,columnCount)))';
  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=${encodeURIComponent(metaFields)}`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (metaRes.status === 401) {
    throw new SheetsApiAuthError('Google認証の有効期限が切れました。もう一度サインインしてください。');
  }
  if (metaRes.status === 403) {
    throw new Error(
      'このスプレッドシートへの閲覧権限がありません。アクセス権のあるGoogleアカウントでサインインしてください。'
    );
  }
  if (metaRes.status === 404) {
    throw new Error('スプレッドシートが見つかりませんでした。URLをご確認ください。');
  }
  if (!metaRes.ok) {
    const errText = await metaRes.text().catch(() => '');
    throw new Error(`スプレッドシート情報の取得に失敗しました (HTTP ${metaRes.status}) ${errText}`);
  }

  const metaJson = (await metaRes.json()) as {
    spreadsheetId: string;
    properties?: { title?: string };
    sheets?: Array<{
      properties?: {
        sheetId?: number;
        title?: string;
        index?: number;
        hidden?: boolean;
        gridProperties?: { rowCount?: number; columnCount?: number };
      };
    }>;
  };

  const sheetMetas = (metaJson.sheets || [])
    .map((s, idx) => ({
      sheetId: s.properties?.sheetId ?? idx,
      title: s.properties?.title || `Sheet${idx + 1}`,
      index: s.properties?.index ?? idx,
      hidden: Boolean(s.properties?.hidden),
      rowCount: s.properties?.gridProperties?.rowCount ?? 0,
      columnCount: s.properties?.gridProperties?.columnCount ?? 0,
    }))
    .sort((a, b) => a.index - b.index);

  if (sheetMetas.length === 0) {
    throw new Error('スプレッドシートにシート（タブ）が見つかりませんでした。');
  }

  // Batch fetch values for all tabs (chunked by 20 ranges to stay safely within URL length limits)
  const rawRowsByTitle = new Map<string, string[][]>();
  const BATCH_SIZE = 20;

  for (let start = 0; start < sheetMetas.length; start += BATCH_SIZE) {
    const batch = sheetMetas.slice(start, start + BATCH_SIZE);
    const params = new URLSearchParams();
    params.set('valueRenderOption', 'FORMATTED_VALUE');
    params.set('dateTimeRenderOption', 'FORMATTED_STRING');
    batch.forEach((s) => {
      const escaped = s.title.replace(/'/g, "''");
      params.append('ranges', `'${escaped}'`);
    });

    const batchRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchGet?${params.toString()}`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );

    if (batchRes.status === 401) {
      throw new SheetsApiAuthError('Google認証の有効期限が切れました。もう一度サインインしてください。');
    }
    if (!batchRes.ok) {
      throw new Error(`シートデータの読み込みに失敗しました (HTTP ${batchRes.status})`);
    }

    const batchJson = (await batchRes.json()) as {
      valueRanges?: Array<{ range?: string; values?: unknown[][] }>;
    };

    const valueRanges = batchJson.valueRanges || [];
    batch.forEach((sheet, idx) => {
      const vr = valueRanges[idx];
      const rows = (vr?.values || []).map((row) =>
        row.map((cell) => (cell === null || cell === undefined ? '' : String(cell)))
      );
      rawRowsByTitle.set(sheet.title, rows);
    });
  }

  const tabs: AnalyzedSheetTab[] = sheetMetas.map((meta) => {
    const rawRows = rawRowsByTitle.get(meta.title) || [];
    const headerRowIndex = detectHeaderRowIndex(rawRows);
    const { columns, dataRowCount } = buildAnalyzedColumns(rawRows, headerRowIndex);
    const detected = detectSuggestedTarget(meta.title, columns, dataRowCount);

    return {
      sheetId: meta.sheetId,
      title: meta.title,
      index: meta.index,
      hidden: meta.hidden,
      isUrlGidMatch: gid !== null && meta.sheetId === gid,
      totalRows: rawRows.length,
      totalCols: columns.length,
      rawRows,
      headerRowIndex,
      columns,
      dataRowCount,
      suggestedTarget: detected.target,
      confidence: detected.confidence,
      suggestedMapping: detected.mapping,
      suggestedDefaultAssetCategory: detected.defaultAssetCategory,
    };
  });

  return {
    spreadsheetId: metaJson.spreadsheetId || spreadsheetId,
    title: metaJson.properties?.title || '無題のスプレッドシート',
    urlGid: gid,
    tabs,
  };
}

function normalizeDateString(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  const jpMatch = s.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日?$/);
  if (jpMatch) {
    return `${jpMatch[1]}-${jpMatch[2].padStart(2, '0')}-${jpMatch[3].padStart(2, '0')}`;
  }
  const stdMatch = s.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})/);
  if (stdMatch) {
    return `${stdMatch[1]}-${stdMatch[2].padStart(2, '0')}-${stdMatch[3].padStart(2, '0')}`;
  }
  return s;
}

function parseNumberValue(raw: string): number | undefined {
  const cleaned = raw.replace(/[,，¥円hH時間kmKM日\s]/g, '').trim();
  if (!cleaned) return undefined;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : undefined;
}

function parseBooleanValue(raw: string): boolean {
  const v = raw.trim().toLowerCase();
  return v === 'true' || v === '1' || v === 'yes' || v === 'はい' || v === '非表示' || v === '○' || v === '✓';
}

function parseAssetCategory(raw: string, fallback: AssetCategory): AssetCategory {
  const s = raw.trim();
  if (s.includes('船') || s.includes('艇') || s.toLowerCase().includes('vessel') || s.toLowerCase().includes('boat')) {
    return '船舶';
  }
  if (s.includes('車') || s.toLowerCase().includes('vehicle') || s.toLowerCase().includes('car')) {
    return '車両';
  }
  return fallback;
}

function parseEmploymentStatus(raw: string): StaffEmploymentStatus {
  const s = raw.trim();
  if (s.includes('休')) return '休職';
  if (s.includes('退')) return '退職';
  return '在籍';
}

function splitFullName(fullName: string): { lastName: string; firstName: string } {
  const trimmed = fullName.trim();
  if (!trimmed) return { lastName: '', firstName: '' };
  const parts = trimmed.split(/[\s　]+/).filter(Boolean);
  if (parts.length >= 2) {
    return { lastName: parts[0], firstName: parts.slice(1).join(' ') };
  }
  return { lastName: trimmed, firstName: '' };
}

function getCell(row: string[], mapping: Record<string, number | null>, key: string): string {
  const idx = mapping[key];
  if (idx === null || idx === undefined || idx < 0) return '';
  return String(row[idx] ?? '').trim();
}

export function buildImportedDataset(
  analyzed: AnalyzedSpreadsheet,
  configs: Record<number, TabImportConfig>,
  existingAssets: MaintenanceAsset[],
  existingInspections: InspectionItem[] = [],
  existingStaff: StaffMember[] = []
): ImportedDatasetBundle {
  const nowIso = new Date().toISOString();
  const todayStr = nowIso.slice(0, 10);

  const bundle: ImportedDatasetBundle = {
    assets: [],
    facilities: [],
    fixtures: [],
    otherItems: [],
    staff: [],
    inspections: [],
    inspectionLogs: [],
    inspectionLogDetails: [],
    adhocMaintenances: [],
    adhocMaintenanceDetails: [],
    skippedRows: 0,
    tabSummaries: [],
  };

  // Process tabs in dependency order
  const entityOrder: Array<Exclude<ImportTargetEntity, 'skip'>> = [
    'vessels',
    'vehicles',
    'facilities',
    'fixtures',
    'other_items',
    'staff',
    'inspections',
    'inspection_logs',
    'inspection_log_details',
    'adhoc_maintenances',
    'adhoc_maintenance_details',
  ];

  // Build unified target lookup map (vessels, vehicles, facilities, fixtures, otherItems)
  const assetLookup = new Map<string, { id: string; name: string }>();
  const registerTargetLookup = (id: string, name: string, aliases: Array<string | undefined> = []) => {
    const idKey = normalizeIdKey(id);
    if (idKey) assetLookup.set(idKey, { id, name });
    const numKey = numericCanonicalKey(id);
    if (numKey && !assetLookup.has(numKey)) assetLookup.set(numKey, { id, name });
    const nameKey = normalizeIdKey(name);
    if (nameKey) assetLookup.set(nameKey, { id, name });
    aliases.forEach((al) => {
      const alKey = al ? normalizeIdKey(al) : '';
      if (alKey && !assetLookup.has(alKey)) assetLookup.set(alKey, { id, name });
    });
  };
  const lookupImportedTarget = (raw: string): { id: string; name: string } | undefined => {
    const key = normalizeIdKey(raw);
    if (!key) return undefined;
    const direct = assetLookup.get(key);
    if (direct) return direct;
    const numKey = numericCanonicalKey(raw);
    return numKey ? assetLookup.get(numKey) : undefined;
  };
  const registerAssetLookup = (a: MaintenanceAsset) => {
    registerTargetLookup(a.id, a.name, [a.nickname, a.registrationNo]);
  };
  existingAssets.forEach(registerAssetLookup);

  const staffLookup = new Map<string, StaffMember>();
  const registerStaffLookup = (s: StaffMember) => {
    staffLookup.set(s.id.toLowerCase(), s);
    const full = getStaffFullName(s);
    if (full) staffLookup.set(full.toLowerCase(), s);
    const compact = `${s.lastName}${s.firstName}`.trim();
    if (compact) staffLookup.set(compact.toLowerCase(), s);
  };
  existingStaff.forEach(registerStaffLookup);

  const inspectionLookup = new Map<string, InspectionItem>();
  const registerInspectionLookup = (it: InspectionItem) => {
    inspectionLookup.set(it.id.toLowerCase(), it);
    if (it.title) inspectionLookup.set(it.title.trim().toLowerCase(), it);
  };
  existingInspections.forEach(registerInspectionLookup);

  const resolveSingleAssetId = (raw: string): string => {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    const hit = assetLookup.get(trimmed.toLowerCase());
    return hit ? hit.id : trimmed;
  };

  const resolveMultiAssetIds = (raw: string): string | undefined => {
    const tokens = parseInspectionAssetIds(raw);
    if (tokens.length === 0) return undefined;
    const resolved = tokens.map((tok) => resolveSingleAssetId(tok));
    return formatInspectionAssetIds(resolved);
  };

  const resolveMultiStaffValue = (raw: string): { staffIds?: string; displayNames?: string } => {
    const tokens = raw
      .split(/[,、，]/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (tokens.length === 0) return {};
    const ids: string[] = [];
    const seenIds = new Set<string>();
    const names: string[] = [];
    const seenNames = new Set<string>();

    tokens.forEach((tok) => {
      const hit = staffLookup.get(tok.toLowerCase());
      if (hit) {
        const idKey = hit.id.toLowerCase();
        if (!seenIds.has(idKey)) {
          seenIds.add(idKey);
          ids.push(hit.id);
        }
        const full = getStaffFullName(hit);
        const nameKey = full.toLowerCase();
        if (full && !seenNames.has(nameKey)) {
          seenNames.add(nameKey);
          names.push(full);
        }
      } else {
        const key = tok.toLowerCase();
        if (!seenNames.has(key)) {
          seenNames.add(key);
          names.push(tok);
        }
      }
    });

    return {
      staffIds: ids.length > 0 ? ids.join(',') : undefined,
      displayNames: names.length > 0 ? names.join(', ') : undefined,
    };
  };

  for (const entity of entityOrder) {
    for (const tab of analyzed.tabs) {
      const cfg = configs[tab.sheetId];
      if (!cfg || !cfg.enabled || cfg.target !== entity) continue;

      const dataRows = tab.rawRows
        .slice(cfg.headerRowIndex + 1)
        .filter((r) => r.some((c) => String(c ?? '').trim() !== ''));

      let addedForTab = 0;

      dataRows.forEach((row, idx) => {
        const m = cfg.mapping;
        const suffix = `${Date.now().toString(36)}-${tab.sheetId}-${idx + 1}`;

        if (entity === 'vessels' || entity === 'vehicles') {
          const name = getCell(row, m, 'name');
          if (!name) {
            bundle.skippedRows++;
            return;
          }
          const category: AssetCategory = entity === 'vessels' ? '船舶' : '車両';
          const id =
            getCell(row, m, 'id') ||
            `${entity === 'vessels' ? 'vessel' : 'vehicle'}-imp-${suffix}`;
          const asset: MaintenanceAsset = {
            id,
            category,
            name,
            nickname: getCell(row, m, 'nickname') || undefined,
            registrationNo: getCell(row, m, 'registrationNo'),
            model: getCell(row, m, 'model'),
            meterValue: parseNumberValue(getCell(row, m, 'meterValue')),
            nextInspectionDate: normalizeDateString(getCell(row, m, 'nextInspectionDate')) || undefined,
            registeredDate: normalizeDateString(getCell(row, m, 'registeredDate')) || undefined,
            hidden: parseBooleanValue(getCell(row, m, 'hidden')),
            thumbnailUrl:
              normalizePartialDriveUrl(getCell(row, m, 'thumbnailUrl'), {
                preferThumbnail: true,
              }) || undefined,
            memo: getCell(row, m, 'memo') || undefined,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          bundle.assets.push(asset);
          registerAssetLookup(asset);
          addedForTab++;
          return;
        }

        if (entity === 'facilities') {
          const name = getCell(row, m, 'name');
          if (!name) {
            bundle.skippedRows++;
            return;
          }
          const facility: FacilityItem = {
            id: getCell(row, m, 'id') || `fac-imp-${suffix}`,
            name,
            category: getCell(row, m, 'category'),
            location: getCell(row, m, 'location'),
            status: getCell(row, m, 'status') || '稼働中',
            manager: getCell(row, m, 'manager'),
            lastCheckedDate: normalizeDateString(getCell(row, m, 'lastCheckedDate')) || '',
            nextCheckDate: normalizeDateString(getCell(row, m, 'nextCheckDate')) || '',
            hidden: parseBooleanValue(getCell(row, m, 'hidden')),
            thumbnailUrl:
              normalizePartialDriveUrl(getCell(row, m, 'thumbnailUrl'), {
                preferThumbnail: true,
              }) || undefined,
            remarks: getCell(row, m, 'remarks'),
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          bundle.facilities.push(facility);
          registerTargetLookup(facility.id, facility.name);
          addedForTab++;
          return;
        }

        if (entity === 'fixtures') {
          const name = getCell(row, m, 'name');
          if (!name) {
            bundle.skippedRows++;
            return;
          }
          const item: FixtureItem = {
            id: getCell(row, m, 'id') || `fix-imp-${suffix}`,
            name,
            category: getCell(row, m, 'category'),
            quantity: parseNumberValue(getCell(row, m, 'quantity')),
            location: getCell(row, m, 'location'),
            condition: getCell(row, m, 'condition') || '良好',
            spec: getCell(row, m, 'spec'),
            lastCheckedDate: normalizeDateString(getCell(row, m, 'lastCheckedDate')) || '',
            hidden: parseBooleanValue(getCell(row, m, 'hidden')),
            thumbnailUrl:
              normalizePartialDriveUrl(getCell(row, m, 'thumbnailUrl'), {
                preferThumbnail: true,
              }) || undefined,
            remarks: getCell(row, m, 'remarks'),
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          bundle.fixtures.push(item);
          registerTargetLookup(item.id, item.name);
          addedForTab++;
          return;
        }

        if (entity === 'staff') {
          let lastName = getCell(row, m, 'lastName');
          let firstName = getCell(row, m, 'firstName');
          const fullName = getCell(row, m, 'fullName');
          if (!lastName && !firstName && fullName) {
            const split = splitFullName(fullName);
            lastName = split.lastName;
            firstName = split.firstName;
          }
          const employeeNumber = getCell(row, m, 'employeeNumber');
          const email = getCell(row, m, 'email');
          const lineId = getCell(row, m, 'lineId');
          if (!lastName && !firstName && !employeeNumber && !email && !lineId) {
            bundle.skippedRows++;
            return;
          }
          const rawPassword = getCell(row, m, 'password');
          const member: StaffMember = fillMissingStaffKana({
            id: getCell(row, m, 'id') || `staff-imp-${suffix}`,
            employmentStatus: parseEmploymentStatus(getCell(row, m, 'employmentStatus')),
            lastName,
            firstName,
            lastNameKana: getCell(row, m, 'lastNameKana'),
            firstNameKana: getCell(row, m, 'firstNameKana'),
            department: getCell(row, m, 'department'),
            employeeNumber,
            password: rawPassword || undefined,
            role: getCell(row, m, 'role'),
            authority: normalizeStaffAuthority(getCell(row, m, 'authority')),
            responsibility: getCell(row, m, 'responsibility'),
            qrCode: getCell(row, m, 'qrCode') || undefined,
            photoUrl: getCell(row, m, 'photoUrl') || undefined,
            email,
            lineId,
            createdAt: nowIso,
            updatedAt: nowIso,
          });
          bundle.staff.push(member);
          registerStaffLookup(member);
          addedForTab++;
          return;
        }

        if (entity === 'other_items') {
          const name = getCell(row, m, 'name');
          if (!name) {
            bundle.skippedRows++;
            return;
          }
          const item: OtherEquipmentItem = {
            id: getCell(row, m, 'id') || `oth-imp-${suffix}`,
            name,
            category: getCell(row, m, 'category'),
            location: getCell(row, m, 'location'),
            status: getCell(row, m, 'status') || '良好',
            manager: getCell(row, m, 'manager'),
            lastCheckedDate: normalizeDateString(getCell(row, m, 'lastCheckedDate')) || '',
            nextCheckDate: normalizeDateString(getCell(row, m, 'nextCheckDate')) || '',
            hidden: parseBooleanValue(getCell(row, m, 'hidden')),
            thumbnailUrl:
              normalizePartialDriveUrl(getCell(row, m, 'thumbnailUrl'), {
                preferThumbnail: true,
              }) || undefined,
            remarks: getCell(row, m, 'remarks'),
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          bundle.otherItems.push(item);
          registerTargetLookup(item.id, item.name);
          addedForTab++;
          return;
        }

        if (entity === 'inspections') {
          const title = getCell(row, m, 'title');
          const content = getCell(row, m, 'content');
          if (!title && !content) {
            bundle.skippedRows++;
            return;
          }
          const inspection: InspectionItem = {
            id: getCell(row, m, 'id') || `insp-imp-${suffix}`,
            timing: getCell(row, m, 'timing'),
            assetId: resolveMultiAssetIds(getCell(row, m, 'assetId')),
            category: getCell(row, m, 'category'),
            title: title || content.slice(0, 40),
            content,
            checkPoint: getCell(row, m, 'checkPoint'),
            diagramUrl:
              normalizePartialDriveUrl(getCell(row, m, 'diagramUrl'), {
                preferThumbnail: true,
              }) || undefined,
            referenceUrl:
              normalizePartialDriveUrl(getCell(row, m, 'referenceUrl'), {
                preferThumbnail: true,
              }) || undefined,
            remarks: getCell(row, m, 'remarks'),
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          bundle.inspections.push(inspection);
          registerInspectionLookup(inspection);
          addedForTab++;
          return;
        }

        if (entity === 'inspection_logs') {
          const dateVal = normalizeDateString(getCell(row, m, 'date'));
          const rawAsset = getCell(row, m, 'assetId');
          const rawAssignee = getCell(row, m, 'assignee');
          const remarks = getCell(row, m, 'remarks');
          const idVal = getCell(row, m, 'id');
          if (!dateVal && !rawAsset && !rawAssignee && !remarks && !idVal) {
            bundle.skippedRows++;
            return;
          }
          const matchedAsset = rawAsset ? lookupImportedTarget(rawAsset) : undefined;
          const matchedStaff = rawAssignee ? staffLookup.get(rawAssignee.trim().toLowerCase()) : undefined;
          const rawSet = getCell(row, m, 'setType');
          const log: InspectionLog = {
            id: idVal || `CHK-imp-${suffix}`,
            date: dateVal || todayStr,
            setType: rawSet.includes('定期') ? '定期点検' : '日常点検',
            assetId: matchedAsset?.id || (rawAsset || undefined),
            assetName: matchedAsset?.name || (rawAsset || undefined),
            staffId: matchedStaff?.id || undefined,
            assignee: (matchedStaff ? getStaffFullName(matchedStaff) : rawAssignee) || undefined,
            remarks,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          bundle.inspectionLogs.push(log);
          addedForTab++;
          return;
        }

        if (entity === 'inspection_log_details') {
          const rawTitle = getCell(row, m, 'title');
          const result = getCell(row, m, 'result');
          const condition = getCell(row, m, 'condition');
          const work = getCell(row, m, 'work');
          const remarks = getCell(row, m, 'remarks');
          if (!rawTitle && !result && !condition && !work && !remarks) {
            bundle.skippedRows++;
            return;
          }
          const matchedInsp = rawTitle ? inspectionLookup.get(rawTitle.trim().toLowerCase()) : undefined;
          const detail: InspectionLogDetail = {
            id: getCell(row, m, 'id') || `chkd-imp-${suffix}`,
            inspectionLogId: getCell(row, m, 'inspectionLogId'),
            inspectionItemId: matchedInsp?.id || undefined,
            title: matchedInsp?.title || rawTitle,
            result,
            condition,
            work,
            photoUrl: getCell(row, m, 'photoUrl') || undefined,
            plannedMaintenanceDate: normalizeDateString(getCell(row, m, 'plannedMaintenanceDate')) || '',
            remarks,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          bundle.inspectionLogDetails.push(detail);
          addedForTab++;
          return;
        }

        if (entity === 'adhoc_maintenances') {
          const status = getCell(row, m, 'status');
          const rawAsset = getCell(row, m, 'assetId');
          const location = getCell(row, m, 'location');
          const condition = getCell(row, m, 'condition');
          const findings = getCell(row, m, 'findings');
          const workContent = getCell(row, m, 'workContent');
          const idVal = getCell(row, m, 'id');
          if (!idVal && !status && !rawAsset && !location && !condition && !findings && !workContent) {
            bundle.skippedRows++;
            return;
          }
          const matchedAsset = rawAsset ? lookupImportedTarget(rawAsset) : undefined;
          const rawDiscoverer = getCell(row, m, 'discoverer');
          const matchedDiscoverer = rawDiscoverer
            ? staffLookup.get(rawDiscoverer.trim().toLowerCase())
            : undefined;
          const rawAssignee = getCell(row, m, 'assignee');
          const resolvedAssignee = resolveMultiStaffValue(rawAssignee);
          const rawReviewer = getCell(row, m, 'reviewer');
          const matchedReviewer = rawReviewer
            ? staffLookup.get(rawReviewer.trim().toLowerCase())
            : undefined;

          const adhoc: AdhocMaintenance = {
            id: idVal || `ADH-imp-${suffix}`,
            status: status || '異状確認',
            assetId: matchedAsset?.id || (rawAsset || undefined),
            assetName: matchedAsset?.name || (rawAsset || undefined),
            beforePhotoUrl:
              normalizePartialDriveUrl(getCell(row, m, 'beforePhotoUrl'), {
                preferThumbnail: true,
              }) || undefined,
            location,
            condition,
            findings,
            foundDate: normalizeDateString(getCell(row, m, 'foundDate')) || '',
            discovererStaffId: matchedDiscoverer?.id || undefined,
            discoverer:
              (matchedDiscoverer ? getStaffFullName(matchedDiscoverer) : rawDiscoverer) ||
              undefined,
            abnormalityEmail: getCell(row, m, 'abnormalityEmail'),
            abnormalityReport: getCell(row, m, 'abnormalityReport'),
            maintenanceSchedule: getCell(row, m, 'maintenanceSchedule'),
            maintenanceStartDate:
              normalizeDateString(getCell(row, m, 'maintenanceStartDate')) || undefined,
            maintenanceEndDate:
              normalizeDateString(getCell(row, m, 'maintenanceEndDate')) || undefined,
            plannedWorkDays: (() => {
              const rawDays = getCell(row, m, 'plannedWorkDays').replace(/[^0-9.]/g, '');
              const num = rawDays ? Number(rawDays) : NaN;
              return Number.isFinite(num) && num >= 0 ? num : undefined;
            })(),
            maintenancePlace: getCell(row, m, 'maintenancePlace'),
            assigneeStaffId: resolvedAssignee.staffIds,
            assignee: resolvedAssignee.displayNames,
            workContent,
            reviewerStaffId: matchedReviewer?.id || undefined,
            reviewer:
              (matchedReviewer ? getStaffFullName(matchedReviewer) : rawReviewer) || undefined,
            completedDate: normalizeDateString(getCell(row, m, 'completedDate')) || '',
            remarks: getCell(row, m, 'remarks'),
            maintenanceEmail: getCell(row, m, 'maintenanceEmail'),
            maintenanceReport: getCell(row, m, 'maintenanceReport'),
            oneWord: getCell(row, m, 'oneWord'),
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          bundle.adhocMaintenances.push(adhoc);
          addedForTab++;
          return;
        }

        if (entity === 'adhoc_maintenance_details') {
          const mediaUrl = getCell(row, m, 'mediaUrl');
          const timing = getCell(row, m, 'timing');
          const remarks = getCell(row, m, 'remarks');
          const parentId = getCell(row, m, 'adhocMaintenanceId');
          if (!mediaUrl && !timing && !remarks && !parentId) {
            bundle.skippedRows++;
            return;
          }
          const parsedOrder = parseNumberValue(getCell(row, m, 'displayOrder'));
          const detail: AdhocMaintenanceDetail = {
            id: getCell(row, m, 'id') || `adhd-imp-${suffix}`,
            adhocMaintenanceId: parentId,
            mediaUrl: normalizePartialDriveUrl(mediaUrl) || undefined,
            displayOrder: parsedOrder && parsedOrder > 0 ? Math.round(parsedOrder) : addedForTab + 1,
            timing,
            remarks,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          bundle.adhocMaintenanceDetails.push(detail);
          addedForTab++;
        }
      });

      if (addedForTab > 0) {
        bundle.tabSummaries.push({
          sheetTitle: tab.title,
          target: entity,
          rowCount: addedForTab,
        });
      }
    }
  }

  return bundle;
}
