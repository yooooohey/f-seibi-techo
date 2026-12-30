import {
  buildDefaultSheetNames,
  buildSheetNameFields,
  type SheetHeaderOverridesConfig,
  type SheetIdsConfig,
} from './config/spreadsheetSchema';

export type { SheetHeaderOverridesConfig, SheetIdsConfig };

export type ThemeMode = 'light' | 'dark';
export type TextSize = 'sm' | 'md' | 'lg';

export type AssetCategory = '船舶' | '車両';

export type StaffEmploymentStatus = '在籍' | '休職' | '退職';

export type StaffAuthority = '管理者' | '一般' | '開発者';

export interface StaffMember {
  id: string;
  /** 在籍状況 */
  employmentStatus: StaffEmploymentStatus;
  /** 姓 */
  lastName: string;
  /** 名 */
  firstName: string;
  /** 姓の読み仮名 */
  lastNameKana?: string;
  /** 名の読み仮名 */
  firstNameKana?: string;
  /** 所属 */
  department?: string;
  /** 社員番号 */
  employeeNumber?: string;
  /** パスワード（アプリ保存時はscryptハッシュ、シート連携対応） */
  password?: string;
  /** 区分 */
  role: string;
  /** 権限（管理者 / 一般 / 開発者） */
  authority?: StaffAuthority | '';
  /** 担当（カンマ区切りで複数登録可能） */
  responsibility: string;
  /** QRコード（ID・URL等のコード値） */
  qrCode?: string;
  /** 写真（ローカルIndexedDBメディアID） */
  photoMediaId?: string;
  /** 写真URL（Drive同期済/外部URL） */
  photoUrl?: string;
  /** メール */
  email: string;
  /** ラインID */
  lineId: string;
  /** 非表示フラグ（論理削除） */
  hidden?: boolean;
  /** ユーザー別の表設定（列順・列幅・並び順のJSON文字列） */
  tablePrefs?: string;
  createdAt: string;
  updatedAt: string;
}

export interface InspectionItem {
  id: string;
  /** タイミング（出航前・運行前・週次・月次・100h毎など） */
  timing: string;
  /** 対象ID（施設・什器・車両・船舶・他／任意・複数指定はカンマ区切り、空欄は共通） */
  assetId?: string;
  /** 区分（機関・冷却系・ブレーキ・船体・船舶・車両など） */
  category: string;
  /** 点検名 */
  title: string;
  /** 内容 */
  content: string;
  /** ポイント */
  checkPoint: string;
  /** 図説画像（ローカルIndexedDBメディアID） */
  diagramMediaId?: string;
  /** 図説画像URL（Drive同期済/外部URL） */
  diagramUrl?: string;
  /** イメージ画像（ローカルIndexedDBメディアID） */
  referenceMediaId?: string;
  /** イメージ画像URL（Drive同期済/外部URL） */
  referenceUrl?: string;
  /** 備考 */
  remarks: string;
  /** 非表示フラグ（論理削除） */
  hidden?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type InspectionLogSet = '定期点検' | '日常点検';

export interface InspectionLog {
  id: string;
  /** 点検日 (YYYY-MM-DD) */
  date: string;
  /** セット（定期点検 or 日常点検） */
  setType: InspectionLogSet;
  /** 対象ID（施設・什器・車両・船舶・他） */
  assetId?: string;
  /** 対象名（表示・自由入力フォールバック） */
  assetName?: string;
  /** 担当者（スタッフID） */
  staffId?: string;
  /** 担当者（氏名・自由入力フォールバック） */
  assignee?: string;
  /** 備考 */
  remarks: string;
  /** 非表示フラグ（論理削除） */
  hidden?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface InspectionLogDetail {
  id: string;
  /** 紐づく点検テーブルのid */
  inspectionLogId: string;
  /** 紐づく点検項目一覧のid（任意） */
  inspectionItemId?: string;
  /** 点検名 */
  title: string;
  /** 点検結果 */
  result: string;
  /** 状態 */
  condition: string;
  /** 作業 */
  work: string;
  /** 写真（ローカルIndexedDBメディアID） */
  photoMediaId?: string;
  /** 写真URL（Drive同期済/外部URL） */
  photoUrl?: string;
  /** 整備予定 (YYYY-MM-DD) */
  plannedMaintenanceDate?: string;
  /** 備考 */
  remarks: string;
  /** 非表示フラグ（論理削除） */
  hidden?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdhocMaintenance {
  id: string;
  /** 現在状況 */
  status: string;
  /** 対象ID（施設・什器・車両・船舶・他） */
  assetId?: string;
  /** 対象名（表示・自由入力フォールバック） */
  assetName?: string;
  /** サムネイル（ローカルIndexedDBメディアID） */
  beforePhotoMediaId?: string;
  /** サムネイルURL（Drive同期済/外部URL） */
  beforePhotoUrl?: string;
  /** 整備箇所 */
  location: string;
  /** 状態 */
  condition: string;
  /** 所見 */
  findings: string;
  /** 発見日 (YYYY-MM-DD) */
  foundDate: string;
  /** 発見者（スタッフID） */
  discovererStaffId?: string;
  /** 発見者（氏名・自由入力フォールバック） */
  discoverer?: string;
  /** 異状メール */
  abnormalityEmail: string;
  /** 異状報告 */
  abnormalityReport: string;
  /** 整備日程（テキスト／自動要約） */
  maintenanceSchedule: string;
  /** 整備開始予定日 (YYYY-MM-DD) */
  maintenanceStartDate?: string;
  /** 整備終了予定日 (YYYY-MM-DD) */
  maintenanceEndDate?: string;
  /** 作業日数予定 (日) */
  plannedWorkDays?: number;
  /** 整備場所 */
  maintenancePlace: string;
  /** 担当（スタッフID・複数指定はカンマ区切り） */
  assigneeStaffId?: string;
  /** 担当（氏名・複数指定はカンマ区切り、自由入力フォールバック） */
  assignee?: string;
  /** 内容 */
  workContent: string;
  /** 確認者（スタッフID） */
  reviewerStaffId?: string;
  /** 確認者（氏名・自由入力フォールバック） */
  reviewer?: string;
  /** 完了日 (YYYY-MM-DD) */
  completedDate: string;
  /** 備考 */
  remarks: string;
  /** 整備メール */
  maintenanceEmail: string;
  /** 整備報告 */
  maintenanceReport: string;
  /** 一言 */
  oneWord: string;
  /** 非表示フラグ（論理削除） */
  hidden?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdhocMaintenanceDetail {
  id: string;
  /** 紐づく整備シートのid */
  adhocMaintenanceId: string;
  /** メディア（ローカルIndexedDBメディアID） */
  mediaId?: string;
  /** メディアURL（Drive同期済/外部URL） */
  mediaUrl?: string;
  /** メディアファイル名 */
  mediaName?: string;
  /** メディアMIMEタイプ */
  mediaMimeType?: string;
  /** 表示順序 */
  displayOrder: number;
  /** タイミング */
  timing: string;
  /** 備考 */
  remarks: string;
  /** 非表示フラグ（論理削除） */
  hidden?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type AdhocProcessStatus = '未着手' | '進行中' | '完了' | '保留';

export interface AdhocMaintenanceProcess {
  id: string;
  /** 紐づく整備シートのid */
  adhocMaintenanceId: string;
  /** 表示順序 */
  displayOrder: number;
  /** 作業内容・工程名 */
  workContent: string;
  /** 開始日 (YYYY-MM-DD) */
  startDate: string;
  /** 終了日 (YYYY-MM-DD) */
  endDate: string;
  /** 状況（未着手 / 進行中 / 完了 / 保留） */
  status: string;
  /** 担当（スタッフID・複数指定はカンマ区切り） */
  assigneeStaffId?: string;
  /** 担当（氏名・複数指定はカンマ区切り、自由入力フォールバック） */
  assignee?: string;
  /** リンク元（先行）工程のID配列（先行工程の日付変更に連動して移動） */
  linkedProcessIds?: string[];
  /** メモ */
  memo: string;
  /** 非表示フラグ（論理削除） */
  hidden?: boolean;
  createdAt: string;
  updatedAt: string;
}


export interface MaintenanceAsset {
  id: string;
  category: AssetCategory;
  name: string;
  /** 呼称（通称・愛称など） */
  nickname?: string;
  /** 船舶番号 / ナンバープレート等 */
  registrationNo: string;
  /** 船型・主機型式 / 車種・型式 */
  model: string;
  /** 稼働時間 (h) for 船舶 / 走行距離 (km) for 車両 */
  meterValue?: number;
  /** 次回船検日 / 次回車検日 (YYYY-MM-DD) */
  nextInspectionDate?: string;
  /** 登録日 (YYYY-MM-DD) */
  registeredDate?: string;
  /** 非表示フラグ */
  hidden?: boolean;
  /** サムネイル写真（ローカルIndexedDBメディアID） */
  thumbnailMediaId?: string;
  /** サムネイル写真URL（Drive同期済/静的アセット） */
  thumbnailUrl?: string;
  /** 複数添付ファイル・メディア */
  attachments?: AttachmentItem[];
  memo?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FacilityItem {
  id: string;
  /** 施設名 */
  name: string;
  /** 区分（桟橋・艇庫・事務所・待合室・倉庫・給油設備など） */
  category: string;
  /** 所在地・場所 */
  location: string;
  /** 状態（良好・要経過観察・要修繕・修繕中・休止中） */
  status: string;
  /** 管理担当 */
  manager: string;
  /** 前回点検日 (YYYY-MM-DD) */
  lastCheckedDate?: string;
  /** 次回点検予定日 (YYYY-MM-DD) */
  nextCheckDate?: string;
  /** 非表示フラグ */
  hidden?: boolean;
  /** サムネイル写真（ローカルIndexedDBメディアID） */
  thumbnailMediaId?: string;
  /** サムネイル写真URL（Drive同期済/外部URL） */
  thumbnailUrl?: string;
  /** 複数添付ファイル・メディア */
  attachments?: AttachmentItem[];
  /** 備考 */
  remarks: string;
  createdAt: string;
  updatedAt: string;
}

export interface FixtureItem {
  id: string;
  /** 品名 */
  name: string;
  /** 区分（家具・テーブル、椅子・ベンチ、収納・棚、厨房・家電、事務・受付機器など） */
  category: string;
  /** 数量 */
  quantity?: number;
  /** 設置・保管場所 */
  location: string;
  /** 状態（良好・要確認・要修理・修理中・保管中・廃棄予定） */
  condition: string;
  /** 型番・仕様（メーカー・型式・サイズ・材質など） */
  spec: string;
  /** 最終点検・手入れ日 (YYYY-MM-DD) */
  lastCheckedDate?: string;
  /** 非表示フラグ */
  hidden?: boolean;
  /** サムネイル写真（ローカルIndexedDBメディアID） */
  thumbnailMediaId?: string;
  /** サムネイル写真URL（Drive同期済/外部URL） */
  thumbnailUrl?: string;
  /** 複数添付ファイル・メディア */
  attachments?: AttachmentItem[];
  /** 備考 */
  remarks: string;
  createdAt: string;
  updatedAt: string;
}

export interface OtherEquipmentItem {
  id: string;
  /** 設備・機材名 */
  name: string;
  /** 区分（洗浄・工具、発電・電源、ポンプ・配管、安全・救命機材、通信・計測機器、運搬・荷役など） */
  category: string;
  /** 設置・保管場所 */
  location: string;
  /** 状態（良好・要経過観察・要修繕・修繕中・休止中） */
  status: string;
  /** 管理担当 */
  manager: string;
  /** 前回点検日 (YYYY-MM-DD) */
  lastCheckedDate?: string;
  /** 次回点検予定日 (YYYY-MM-DD) */
  nextCheckDate?: string;
  /** 非表示フラグ */
  hidden?: boolean;
  /** サムネイル写真（ローカルIndexedDBメディアID） */
  thumbnailMediaId?: string;
  /** サムネイル写真URL（Drive同期済/外部URL） */
  thumbnailUrl?: string;
  /** 複数添付ファイル・メディア */
  attachments?: AttachmentItem[];
  /** 備考 */
  remarks: string;
  createdAt: string;
  updatedAt: string;
}

export type MasterOptionGroup =
  | 'staff_responsibility'
  | 'inspection_timing'
  | 'inspection_category'
  | 'facility_category'
  | 'fixture_category'
  | 'fixture_location'
  | 'other_category'
  | 'other_location';

export interface MasterOptionItem {
  id: string;
  /** マスタ種別 */
  group: MasterOptionGroup;
  /** 選択肢名 */
  label: string;
  /** 備考（任意） */
  remarks?: string;
  /** 非表示フラグ（論理削除） */
  hidden?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type SheetNameKey =
  | 'files'
  | 'vessels'
  | 'vehicles'
  | 'staff'
  | 'inspections'
  | 'inspectionLogs'
  | 'inspectionLogDetails'
  | 'adhocMaintenances'
  | 'adhocMaintenanceDetails'
  | 'adhocMaintenanceProcesses'
  | 'facilities'
  | 'fixtures'
  | 'otherItems'
  | 'masterOptions';

export type SheetNamesConfig = Record<SheetNameKey, string>;

export interface AttachmentItem {
  id: string;
  name: string;
  description?: string;
  mimeType: string;
  size: number;
  kind: 'image' | 'video' | 'file';
  createdAt: string;
  /** Local static asset URL if bundled sample */
  staticUrl?: string;
  /** Google Drive file ID after GAS upload */
  driveFileId?: string;
  /** Google Drive view/download URL after GAS upload */
  driveUrl?: string;
  /** Whether this binary has been synced to Drive */
  synced?: boolean;
}

export interface AppSettings {
  theme: ThemeMode;
  textSize: TextSize;
  /** Stored as integer tenths (1 = v0.1, 2 = v0.2 ...) to prevent float drift */
  versionTenths: number;
  gasWebAppUrl: string;
  spreadsheetUrl: string;
  driveFolderId: string;
  autoSync: boolean;
  lastSyncedAt: string | null;
  /** スプレッドシートの各タブ名（変更可能） */
  sheetNames?: Partial<SheetNamesConfig>;
  /** Googleスプレッドシート各タブの不変ID（sheetId / GID）。タブ名変更や並び替えに自動追従 */
  sheetIds?: SheetIdsConfig;
  /** 各シートの列見出し（項目名）カスタム対応設定: { [sheetKey]: { [field]: 'シート上の列名' } } */
  sheetHeaderOverrides?: SheetHeaderOverridesConfig;
  /** 連携中スプレッドシートの現在のファイル名（表示用メタ情報・ID参照のため変更可） */
  spreadsheetName?: string;
}

export interface SeibiDatabase {
  schemaVersion: 1;
  updatedAt: string;
  settings: AppSettings;
  assets: MaintenanceAsset[];
  staff: StaffMember[];
  inspections: InspectionItem[];
  inspectionLogs: InspectionLog[];
  inspectionLogDetails: InspectionLogDetail[];
  adhocMaintenances: AdhocMaintenance[];
  adhocMaintenanceDetails: AdhocMaintenanceDetail[];
  adhocMaintenanceProcesses?: AdhocMaintenanceProcess[];
  facilities: FacilityItem[];
  fixtures: FixtureItem[];
  otherItems: OtherEquipmentItem[];
  masterOptions?: MasterOptionItem[];
}

export type SyncState = 'idle' | 'syncing' | 'success' | 'error';

export function getMeterUnit(category: AssetCategory): string {
  return category === '船舶' ? 'h' : 'km';
}

export function getMeterLabel(category: AssetCategory): string {
  return category === '船舶' ? '稼働時間 (h)' : '走行距離 (km)';
}

export function getInspectionLabel(category: AssetCategory): string {
  return category === '船舶' ? '次回船検日' : '次回車検日';
}

export const STAFF_EMPLOYMENT_STATUSES: StaffEmploymentStatus[] = ['在籍', '休職', '退職'];

export const STAFF_AUTHORITIES: StaffAuthority[] = ['管理者', '一般', '開発者'];

export function normalizeStaffAuthority(raw?: string | null): StaffAuthority | '' {
  const clean = typeof raw === 'string' ? raw.replace(/\s+/g, '').trim() : '';
  if (!clean) return '';
  if (clean === '開発者' || clean === '開発者モード' || clean.toLowerCase() === 'developer') {
    return '開発者';
  }
  if (clean === '管理者' || clean === '管理者モード' || clean.toLowerCase() === 'admin') {
    return '管理者';
  }
  if (
    clean === '一般' ||
    clean === '一般モード' ||
    clean === '利用者' ||
    clean === '利用者モード' ||
    clean.toLowerCase() === 'user' ||
    clean.toLowerCase() === 'general'
  ) {
    return '一般';
  }
  return '';
}

export const STAFF_ROLE_SUGGESTIONS: string[] = [
  '管理者',
  '正社員',
  '確認者',
  '整備担当',
  '閲覧のみ',
];

export const STAFF_DEPARTMENT_SUGGESTIONS: string[] = [
  'レクリエーション課',
  '整備部',
  '船舶整備課',
  '車両整備課',
  '運航部',
  '管理部',
];

export const STAFF_RESPONSIBILITY_SUGGESTIONS: string[] = [
  '工場長・検査員',
  '船舶整備主任',
  '車両整備主任',
  '整備担当',
  '部品・事務担当',
];

export const INSPECTION_TIMING_SUGGESTIONS: string[] = [
  '出航前（毎日）',
  '運行前（毎日）',
  '帰港後',
  '週次点検',
  '月次点検',
  '100h毎',
  '5,000km毎',
  '6ヶ月毎',
  '年次点検',
  '上架・船検時',
  '車検時',
];

export const INSPECTION_CATEGORY_SUGGESTIONS: string[] = [
  '機関・エンジン',
  '冷却系',
  '電装・計器',
  'ブレーキ・足回り',
  '油脂類',
  '船体・外装',
  '法定備品・安全',
  'タイヤ・ホイール',
  '船舶',
  '車両',
  '共通',
  'その他',
];

export const INSPECTION_LOG_SETS: InspectionLogSet[] = ['定期点検', '日常点検'];

export const INSPECTION_RESULT_SUGGESTIONS: string[] = [
  '良好',
  '要経過観察',
  '要整備',
  '異常あり',
  '対象外',
];

export const INSPECTION_CONDITION_SUGGESTIONS: string[] = [
  '正常',
  '汚れ・詰まり',
  '摩耗・劣化',
  '緩み・ガタ',
  '漏れ・滲み',
  '破損・故障',
];

export const INSPECTION_WORK_SUGGESTIONS: string[] = [
  '点検のみ',
  '清掃',
  '増し締め',
  '給油・補充',
  '調整',
  '部品交換',
  '修理手配',
];

export const ADHOC_STATUS_SUGGESTIONS: string[] = [
  '異状確認',
  '日程調整中',
  '部品手配中',
  '整備中',
  '確認待ち',
  '完了',
  '経過観察',
];

export const ADHOC_MAIL_STATUS_SUGGESTIONS: string[] = ['未送信', '送信済', '不要'];

export const ADHOC_DETAIL_TIMING_SUGGESTIONS: string[] = [
  '整備前',
  '分解時',
  '整備中',
  '部品確認',
  '整備後',
  '試運転',
  'その他',
];

export const ADHOC_PROCESS_STATUS_SUGGESTIONS: AdhocProcessStatus[] = [
  '未着手',
  '進行中',
  '完了',
  '保留',
];

export const FACILITY_CATEGORY_SUGGESTIONS: string[] = [
  '桟橋・係留設備',
  '艇庫・倉庫',
  '事務所・受付',
  '待合・客室',
  '厨房・洗浄設備',
  '給油・電気設備',
  '駐車場・外構',
  'その他',
];

export const FACILITY_STATUS_SUGGESTIONS: string[] = [
  '良好',
  '要経過観察',
  '要修繕',
  '修繕中',
  '休止中',
];

export const FIXTURE_CATEGORY_SUGGESTIONS: string[] = [
  '家具・テーブル',
  '椅子・ベンチ',
  '収納・棚',
  '厨房・家電',
  '空調・照明',
  '事務・受付機器',
  '音響・案内機器',
  '防災・安全備品',
  'その他',
];

export const FIXTURE_CONDITION_SUGGESTIONS: string[] = [
  '良好',
  '要確認',
  '要修理',
  '修理中',
  '保管中',
  '廃棄予定',
];

export const OTHER_EQUIPMENT_CATEGORY_SUGGESTIONS: string[] = [
  '洗浄・高圧機器',
  '発電・電源機器',
  'コンプレッサー・工具',
  'ポンプ・配管機器',
  '安全・救命機材',
  '通信・計測機器',
  '運搬・荷役機材',
  'その他',
];

export const OTHER_EQUIPMENT_STATUS_SUGGESTIONS: string[] = [
  '良好',
  '要経過観察',
  '要修繕',
  '修繕中',
  '休止中',
];

export const FIXTURE_LOCATION_SUGGESTIONS: string[] = [
  '事務所・受付',
  '待合・客室',
  '桟橋・乗り場',
  '艇庫・倉庫',
  '厨房・洗浄場',
  'その他',
];

export const OTHER_EQUIPMENT_LOCATION_SUGGESTIONS: string[] = [
  '艇庫・倉庫',
  '桟橋・係留設備',
  '事務所・受付',
  '工場・作業場',
  '屋外・駐車場',
  'その他',
];

export interface MasterOptionGroupMeta {
  group: MasterOptionGroup;
  sectionLabel: string;
  fieldLabel: string;
  sheetLabel: string;
  description: string;
  defaultValues: string[];
}

export const MASTER_OPTION_GROUPS: MasterOptionGroupMeta[] = [
  {
    group: 'staff_responsibility',
    sectionLabel: 'スタッフ一覧',
    fieldLabel: '担当',
    sheetLabel: 'スタッフ担当',
    description: 'スタッフ登録・編集画面の「担当」候補に表示されます',
    defaultValues: STAFF_RESPONSIBILITY_SUGGESTIONS,
  },
  {
    group: 'inspection_timing',
    sectionLabel: '点検項目一覧',
    fieldLabel: 'タイミング',
    sheetLabel: '点検タイミング',
    description: '点検項目一覧の「タイミング」入力候補・絞り込みに表示されます',
    defaultValues: INSPECTION_TIMING_SUGGESTIONS,
  },
  {
    group: 'inspection_category',
    sectionLabel: '点検項目一覧',
    fieldLabel: '区分',
    sheetLabel: '点検区分',
    description: '点検項目一覧の「区分」入力候補・絞り込みに表示されます',
    defaultValues: INSPECTION_CATEGORY_SUGGESTIONS,
  },
  {
    group: 'facility_category',
    sectionLabel: '施設一覧',
    fieldLabel: '区分',
    sheetLabel: '施設区分',
    description: '施設登録・編集画面および一覧絞り込みの「区分」に表示されます',
    defaultValues: FACILITY_CATEGORY_SUGGESTIONS,
  },
  {
    group: 'fixture_category',
    sectionLabel: '什器一覧',
    fieldLabel: '区分',
    sheetLabel: '什器区分',
    description: '什器登録・編集画面および一覧絞り込みの「区分」に表示されます',
    defaultValues: FIXTURE_CATEGORY_SUGGESTIONS,
  },
  {
    group: 'fixture_location',
    sectionLabel: '什器一覧',
    fieldLabel: '場所',
    sheetLabel: '什器場所',
    description: '什器登録・編集画面の「設置・保管場所」候補に表示されます',
    defaultValues: FIXTURE_LOCATION_SUGGESTIONS,
  },
  {
    group: 'other_category',
    sectionLabel: '他一覧',
    fieldLabel: '区分',
    sheetLabel: '他区分',
    description: '他（項目外設備）登録・編集画面および一覧絞り込みの「区分」に表示されます',
    defaultValues: OTHER_EQUIPMENT_CATEGORY_SUGGESTIONS,
  },
  {
    group: 'other_location',
    sectionLabel: '他一覧',
    fieldLabel: '場所',
    sheetLabel: '他場所',
    description: '他（項目外設備）登録・編集画面の「設置・保管場所」候補に表示されます',
    defaultValues: OTHER_EQUIPMENT_LOCATION_SUGGESTIONS,
  },
];

export const DEFAULT_SHEET_NAMES: SheetNamesConfig = buildDefaultSheetNames();

export const SHEET_NAME_FIELDS: Array<{ key: SheetNameKey; label: string; defaultName: string }> =
  buildSheetNameFields();

export function resolveSheetNames(partial?: Partial<SheetNamesConfig>): SheetNamesConfig {
  const out = { ...DEFAULT_SHEET_NAMES };
  if (!partial) return out;
  (Object.keys(DEFAULT_SHEET_NAMES) as SheetNameKey[]).forEach((key) => {
    const raw = partial[key];
    if (typeof raw === 'string' && raw.trim()) {
      out[key] = raw.trim();
    }
  });
  return out;
}

export function parseInspectionAssetIds(raw?: string): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  raw
    .split(/[,、，]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .forEach((id) => {
      if (!seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    });
  return out;
}

export function formatInspectionAssetIds(ids: string[]): string | undefined {
  const normalized = parseInspectionAssetIds(ids.join(','));
  return normalized.length > 0 ? normalized.join(',') : undefined;
}

export function getStaffFullName(staff: Pick<StaffMember, 'lastName' | 'firstName'>): string {
  return [staff.lastName, staff.firstName].filter(Boolean).join(' ').trim();
}

/** 船舶・車両の一覧表示用呼称（未設定時は名称にフォールバック） */
export function getAssetCallName(asset: Pick<MaintenanceAsset, 'name' | 'nickname'>): string {
  const nick = (asset.nickname || '').trim();
  return nick || asset.name;
}

export function formatVersion(versionTenths: number): string {
  const safe = Math.max(1, Math.round(versionTenths));
  return `v${(safe / 10).toFixed(1)}`;
}
