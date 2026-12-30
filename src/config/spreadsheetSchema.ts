import type { SheetNameKey } from '../types';

/**
 * スプレッドシートの1列分のスキーマ定義（単一ソース・オブ・トゥルース）
 *
 * スプレッドシートの項目名（列見出し）や項目順が変更されても、
 * このファイル1箇所の定義でアプリ側・GAS側（Code.gs）の読み書きを統一管理します。
 */
export interface SheetColumnSchema {
  /** アプリ内部の論理フィールド名（不変キー） */
  field: string;
  /** 新規作成時にシート1行目へ書き込む標準の項目名（列見出し） */
  header: string;
  /** UI表示用の分かりやすい説明名（省略時は header を使用） */
  label?: string;
  /**
   * 互換読み書き用の別名・旧項目名一覧。
   * シート上にこれらの別名が存在する場合、列を複製せず既存の列へそのまま読み書きします。
   */
  aliases?: string[];
  /**
   * 旧仕様からの自動マイグレーション対象（シート上に残っていれば標準 header へリネームする項目名）。
   * 開発者が明示的に headerOverrides を設定している場合は上書きしません。
   */
  forceRenameAliases?: string[];
  /** 内部管理用（ID・タイムスタンプ等）の列かどうか */
  isSystem?: boolean;
  /**
   * タブ名が直接変更された際、1行目の列構成から自動判定するための特徴列フラグ。
   * 複数シートで共通する汎用列（id, 備考, 非表示など）には付けず、テーブル固有の列に付与します。
   */
  signature?: boolean;
}

export interface SheetTableSchema {
  /** アプリ内部の論理テーブルキー（不変） */
  key: SheetNameKey;
  /** 設定画面などに表示する分かりやすい名称 */
  label: string;
  /** 標準のシートタブ名 */
  defaultTabName: string;
  /** 互換・旧タブ名の候補（GID未登録時のフォールバック検索用） */
  tabAliases: string[];
  /**
   * タブ自動検出時に必要となる特徴列（signature: true）の最小一致数。
   * 既定値: 2
   */
  minSignatureMatches?: number;
  /** 標準の列順と項目定義 */
  columns: SheetColumnSchema[];
}

export type SheetIdsConfig = Partial<Record<SheetNameKey, number>>;
export type SheetHeaderOverridesConfig = Partial<Record<SheetNameKey, Record<string, string>>>;

/**
 * 列見出し・タブ名比較用の正規化キーを生成します。
 * - 全角英数字・記号を半角へ統一（NFKC）
 * - 前後・中間の空白（全角スペース含む）・改行を除去
 * - 英字を小文字化
 */
export function normalizeHeaderKey(raw: unknown): string {
  const s = String(raw ?? '');
  const nfkc = typeof s.normalize === 'function' ? s.normalize('NFKC') : s;
  return nfkc.replace(/[\s\u3000]+/g, '').trim().toLowerCase();
}

/**
 * 全14シートの統一スキーマ定義（単一ソース・オブ・トゥルース）
 *
 * メンテナンス方法:
 * - タブの標準名を変える: defaultTabName を変更し、旧名を tabAliases に追加
 * - 列の標準名を変える: columns[].header を変更し、旧名を columns[].aliases に追加
 * - 列を追加する: columns 配列に1要素追加（既存のシートでは末尾に自動追加されます）
 * - 列の並び順: 既存シート上の並び順は常に自動維持されます
 */
export const SPREADSHEET_SCHEMA: SheetTableSchema[] = [
  {
    key: 'files',
    label: '関連ファイル',
    defaultTabName: '関連ファイル',
    tabAliases: ['関連ファイル', '添付ファイル', 'ファイル'],
    minSignatureMatches: 3,
    columns: [
      { field: 'id', header: 'id', aliases: ['ID'], isSystem: true },
      { field: 'ownerType', header: 'ownerType', label: '対象種別', aliases: ['種別', '所有種別'], signature: true },
      { field: 'ownerId', header: 'ownerId', label: '対象ID', aliases: ['所有ID'], signature: true },
      { field: 'ownerName', header: 'ownerName', label: '対象名', aliases: ['所有名'], signature: true },
      { field: 'name', header: 'name', label: 'ファイル名', aliases: ['ファイル名', '名称'] },
      { field: 'description', header: 'description', label: '説明', aliases: ['説明', 'メモ'] },
      { field: 'kind', header: 'kind', label: '種類', aliases: ['ファイル種別'] },
      { field: 'mimeType', header: 'mimeType', label: 'MIMEタイプ', aliases: ['MIME'], signature: true },
      { field: 'size', header: 'size', label: 'サイズ', aliases: ['ファイルサイズ'] },
      { field: 'driveFileId', header: 'driveFileId', label: 'DriveファイルID', signature: true, isSystem: true },
      { field: 'driveUrl', header: 'driveUrl', label: 'Drive URL', aliases: ['url', 'URL'], signature: true },
      { field: 'staticUrl', header: 'staticUrl', label: '静的URL', isSystem: true },
      { field: 'synced', header: 'synced', label: '同期済', isSystem: true },
      { field: 'createdAt', header: 'createdAt', aliases: ['作成日時'], isSystem: true },
    ],
  },
  {
    key: 'vessels',
    label: '船舶',
    defaultTabName: '船舶',
    tabAliases: ['船舶', '船舶一覧', '船', '船舶マスタ'],
    minSignatureMatches: 2,
    columns: [
      { field: 'name', header: '名称', aliases: ['船名', '船舶名', '名前', 'name'] },
      { field: 'nickname', header: '呼称', aliases: ['愛称', '略称', 'nickname'] },
      { field: 'registrationNo', header: '船舶番号', aliases: ['登録番号', '番号', 'registrationNo'], signature: true },
      { field: 'model', header: '型式', aliases: ['モデル', 'model'] },
      { field: 'meterValue', header: '稼働時間', aliases: ['アワーメーター', '稼働時間(h)', 'meterValue'], signature: true },
      { field: 'nextInspectionDate', header: '次回船検日', aliases: ['船検日', '次回検査日', 'nextInspectionDate'], signature: true },
      { field: 'registeredDate', header: '登録日', aliases: ['取得日', 'registeredDate'] },
      { field: 'thumbnailUrl', header: 'サムネイル', aliases: ['メディア', '写真', '画像', 'thumbnailUrl'] },
      { field: 'memo', header: '備考', aliases: ['メモ', 'memo', 'remarks'] },
      { field: 'hidden', header: '非表示', aliases: ['hidden'], isSystem: true },
      { field: 'id', header: 'id', aliases: ['ID'], isSystem: true },
      { field: 'thumbnailMediaId', header: 'thumbnailMediaId', isSystem: true },
      { field: 'createdAt', header: 'createdAt', aliases: ['作成日時'], isSystem: true },
      { field: 'updatedAt', header: 'updatedAt', aliases: ['更新日時'], isSystem: true },
    ],
  },
  {
    key: 'vehicles',
    label: '車両',
    defaultTabName: '車両',
    tabAliases: ['車両', '車両一覧', '車', '車両マスタ'],
    minSignatureMatches: 2,
    columns: [
      { field: 'name', header: '名称', aliases: ['車名', '車両名', '名前', 'name'] },
      { field: 'nickname', header: '呼称', aliases: ['愛称', '略称', 'nickname'] },
      { field: 'registrationNo', header: 'ナンバー', aliases: ['車両番号', '登録番号', 'ナンバープレート', 'registrationNo'], signature: true },
      { field: 'model', header: '型式', aliases: ['モデル', 'model'] },
      { field: 'meterValue', header: '走行距離', aliases: ['走行距離(km)', 'オドメーター', 'meterValue'], signature: true },
      { field: 'nextInspectionDate', header: '次回車検日', aliases: ['車検日', '次回検査日', 'nextInspectionDate'], signature: true },
      { field: 'registeredDate', header: '登録日', aliases: ['取得日', 'registeredDate'] },
      { field: 'thumbnailUrl', header: 'サムネイル', aliases: ['メディア', '写真', '画像', 'thumbnailUrl'] },
      { field: 'memo', header: '備考', aliases: ['メモ', 'memo', 'remarks'] },
      { field: 'hidden', header: '非表示', aliases: ['hidden'], isSystem: true },
      { field: 'id', header: 'id', aliases: ['ID'], isSystem: true },
      { field: 'thumbnailMediaId', header: 'thumbnailMediaId', isSystem: true },
      { field: 'createdAt', header: 'createdAt', aliases: ['作成日時'], isSystem: true },
      { field: 'updatedAt', header: 'updatedAt', aliases: ['更新日時'], isSystem: true },
    ],
  },
  {
    key: 'facilities',
    label: '施設一覧',
    defaultTabName: '施設一覧',
    tabAliases: ['施設一覧', '施設', '施設マスタ'],
    minSignatureMatches: 2,
    columns: [
      { field: 'name', header: '施設名', aliases: ['名称', '設備名', '建物名', '施設', '名前', 'タイトル', 'name'], signature: true },
      { field: 'category', header: '区分', aliases: ['種別', 'カテゴリ', 'category'] },
      { field: 'location', header: '場所', aliases: ['所在地', '設置場所', 'location'] },
      { field: 'status', header: '状態', aliases: ['状況', 'status'] },
      { field: 'manager', header: '管理担当', aliases: ['担当者', '担当', 'manager'], signature: true },
      { field: 'lastCheckedDate', header: '前回点検日', aliases: ['最終点検日', 'lastCheckedDate'], signature: true },
      { field: 'nextCheckDate', header: '次回点検予定', aliases: ['次回点検日', 'nextCheckDate'], signature: true },
      { field: 'thumbnailUrl', header: '写真', aliases: ['画像', 'サムネイル', 'メディア', 'thumbnailUrl'] },
      { field: 'remarks', header: '備考', aliases: ['メモ', 'remarks'] },
      { field: 'hidden', header: '非表示', aliases: ['hidden'], isSystem: true },
      { field: 'id', header: 'id', aliases: ['ID'], isSystem: true },
      { field: 'thumbnailMediaId', header: 'thumbnailMediaId', isSystem: true },
      { field: 'createdAt', header: 'createdAt', aliases: ['作成日時'], isSystem: true },
      { field: 'updatedAt', header: 'updatedAt', aliases: ['更新日時'], isSystem: true },
    ],
  },
  {
    key: 'fixtures',
    label: '什器一覧',
    defaultTabName: '什器一覧',
    tabAliases: ['什器一覧', '什器', '什器マスタ', '備品一覧', '備品'],
    minSignatureMatches: 2,
    columns: [
      { field: 'name', header: '品名', aliases: ['什器名', '備品名', '名称', '什器', '名前', 'タイトル', 'name'], signature: true },
      { field: 'category', header: '区分', aliases: ['種類', '種別', 'カテゴリ', 'category'] },
      { field: 'quantity', header: '数量', aliases: ['個数', 'quantity'], signature: true },
      { field: 'location', header: '設置・保管場所', aliases: ['設置場所', '保管場所', '場所', 'location'], signature: true },
      { field: 'condition', header: '状態', aliases: ['状況', 'condition'] },
      { field: 'spec', header: '型番・仕様', aliases: ['仕様', '型番', 'メーカー', 'spec'], signature: true },
      { field: 'lastCheckedDate', header: '最終点検日', aliases: ['最終手入れ日', '前回点検日', '点検日', 'lastCheckedDate'] },
      { field: 'thumbnailUrl', header: '写真', aliases: ['画像', 'サムネイル', 'メディア', 'thumbnailUrl'] },
      { field: 'remarks', header: '備考', aliases: ['メモ', 'remarks'] },
      { field: 'hidden', header: '非表示', aliases: ['hidden'], isSystem: true },
      { field: 'id', header: 'id', aliases: ['ID'], isSystem: true },
      { field: 'thumbnailMediaId', header: 'thumbnailMediaId', isSystem: true },
      { field: 'createdAt', header: 'createdAt', aliases: ['作成日時'], isSystem: true },
      { field: 'updatedAt', header: 'updatedAt', aliases: ['更新日時'], isSystem: true },
    ],
  },
  {
    key: 'otherItems',
    label: '他（項目外設備）',
    defaultTabName: '他',
    tabAliases: ['他', 'その他', '他設備', 'その他設備', '項目外設備', '他一覧'],
    minSignatureMatches: 3,
    columns: [
      { field: 'name', header: '名称', aliases: ['設備名', '品名', '機材名', '項目名', '名前', 'タイトル', 'name'] },
      { field: 'category', header: '区分', aliases: ['種別', 'カテゴリ', 'category'] },
      { field: 'location', header: '場所', aliases: ['設置・保管場所', '所在地', 'location'] },
      { field: 'status', header: '状態', aliases: ['状況', 'status'] },
      { field: 'manager', header: '管理担当', aliases: ['担当者', '担当', 'manager'], signature: true },
      { field: 'lastCheckedDate', header: '前回点検日', aliases: ['最終点検日', 'lastCheckedDate'], signature: true },
      { field: 'nextCheckDate', header: '次回点検予定', aliases: ['次回点検日', 'nextCheckDate'], signature: true },
      { field: 'thumbnailUrl', header: '写真', aliases: ['画像', 'サムネイル', 'メディア', 'thumbnailUrl'] },
      { field: 'remarks', header: '備考', aliases: ['メモ', 'remarks'] },
      { field: 'hidden', header: '非表示', aliases: ['hidden'], isSystem: true },
      { field: 'id', header: 'id', aliases: ['ID'], isSystem: true },
      { field: 'thumbnailMediaId', header: 'thumbnailMediaId', isSystem: true },
      { field: 'createdAt', header: 'createdAt', aliases: ['作成日時'], isSystem: true },
      { field: 'updatedAt', header: 'updatedAt', aliases: ['更新日時'], isSystem: true },
    ],
  },
  {
    key: 'staff',
    label: 'スタッフ一覧',
    defaultTabName: 'スタッフ',
    tabAliases: ['スタッフ', 'スタッフ一覧', '従業員', '担当者マスタ'],
    minSignatureMatches: 2,
    columns: [
      { field: 'employmentStatus', header: '在籍状況', aliases: ['在籍', 'employmentStatus'], signature: true },
      { field: 'employeeNumber', header: '社員番号', aliases: ['従業員番号', 'スタッフ番号', 'employeeNumber'], signature: true },
      { field: 'lastName', header: '姓', aliases: ['苗字', 'lastName'], signature: true },
      { field: 'firstName', header: '名', aliases: ['firstName'], signature: true },
      { field: 'lastNameKana', header: '姓の読み仮名', aliases: ['姓カナ', '姓よみがな', '姓フリガナ', 'lastNameKana'] },
      { field: 'firstNameKana', header: '名の読み仮名', aliases: ['名カナ', '名よみがな', '名フリガナ', 'firstNameKana'] },
      { field: 'department', header: '所属', aliases: ['部署', 'department'] },
      { field: 'role', header: '区分', aliases: ['雇用区分', 'role'] },
      { field: 'authority', header: '権限', aliases: ['アプリ権限', 'authority'], signature: true },
      { field: 'responsibility', header: '担当', aliases: ['職責', '役割', 'responsibility'], forceRenameAliases: ['職責'] },
      { field: 'password', header: 'パスワード', aliases: ['PW', 'password'], signature: true },
      { field: 'qrCode', header: 'QRコード', aliases: ['QR', 'qrCode'] },
      { field: 'photoUrl', header: '写真', aliases: ['顔写真', 'プロフィール写真', 'photoUrl'] },
      { field: 'email', header: 'メール', aliases: ['メールアドレス', 'Eメール', 'email'] },
      { field: 'lineId', header: 'ラインID', aliases: ['LINE ID', 'LINEID', 'lineId'] },
      { field: 'hidden', header: '非表示', aliases: ['hidden'], isSystem: true },
      { field: 'id', header: 'id', aliases: ['ID'], isSystem: true },
      { field: 'photoMediaId', header: 'photoMediaId', isSystem: true },
      { field: 'tablePrefs', header: '一覧設定', aliases: ['tablePrefs'], isSystem: true },
      { field: 'createdAt', header: 'createdAt', aliases: ['作成日時'], isSystem: true },
      { field: 'updatedAt', header: 'updatedAt', aliases: ['更新日時'], isSystem: true },
    ],
  },
  {
    key: 'inspections',
    label: '点検項目一覧',
    defaultTabName: '点検項目一覧',
    tabAliases: ['点検項目一覧', '点検項目', '点検マスタ'],
    minSignatureMatches: 2,
    columns: [
      { field: 'timing', header: 'タイミング', aliases: ['実施タイミング', 'timing'], signature: true },
      {
        field: 'assetId',
        header: '対象',
        aliases: ['対象ID', '対象の船舶車両ID', '対象の船舶車両id', '対象の船舶車両', 'assetId'],
        forceRenameAliases: ['対象の船舶車両ID', '対象の船舶車両id', '対象の船舶車両'],
      },
      { field: 'category', header: '区分', aliases: ['点検区分', 'category'] },
      { field: 'title', header: '点検名', aliases: ['項目名', '点検項目名', 'title'], signature: true },
      { field: 'content', header: '内容', aliases: ['点検内容', 'content'] },
      { field: 'checkPoint', header: 'ポイント', aliases: ['確認ポイント', 'チェックポイント', 'checkPoint'], signature: true },
      { field: 'diagramUrl', header: '図説画像', aliases: ['図説', '図面', 'diagramUrl'], signature: true },
      { field: 'referenceUrl', header: 'イメージ画像', aliases: ['イメージ', '参考画像', 'referenceUrl'], signature: true },
      { field: 'remarks', header: '備考', aliases: ['メモ', 'remarks'] },
      { field: 'hidden', header: '非表示', aliases: ['hidden'], isSystem: true },
      { field: 'id', header: 'id', aliases: ['ID'], isSystem: true },
      { field: 'diagramMediaId', header: 'diagramMediaId', isSystem: true },
      { field: 'referenceMediaId', header: 'referenceMediaId', isSystem: true },
      { field: 'createdAt', header: 'createdAt', aliases: ['作成日時'], isSystem: true },
      { field: 'updatedAt', header: 'updatedAt', aliases: ['更新日時'], isSystem: true },
    ],
  },
  {
    key: 'inspectionLogs',
    label: '点検',
    defaultTabName: '点検',
    tabAliases: ['点検', '点検記録', '点検一覧'],
    minSignatureMatches: 2,
    columns: [
      { field: 'date', header: '点検日', aliases: ['実施日', '日付', 'date'], signature: true },
      { field: 'setType', header: 'セット', aliases: ['点検種別', 'セット種別', 'setType'], signature: true },
      {
        field: 'assetName',
        header: '対象',
        aliases: ['船名', '車名', '対象名', 'assetName'],
        forceRenameAliases: ['船名'],
      },
      { field: 'assignee', header: '担当者', aliases: ['担当', '点検者', 'assignee'] },
      { field: 'remarks', header: '備考', aliases: ['メモ', 'remarks'] },
      { field: 'hidden', header: '非表示', aliases: ['hidden'], isSystem: true },
      { field: 'id', header: 'id', aliases: ['ID'], isSystem: true },
      { field: 'assetId', header: 'assetId', aliases: ['対象ID', '対象id', '船舶車両ID', '船舶車両id'], isSystem: true },
      { field: 'staffId', header: 'staffId', isSystem: true },
      { field: 'createdAt', header: 'createdAt', aliases: ['作成日時'], isSystem: true },
      { field: 'updatedAt', header: 'updatedAt', aliases: ['更新日時'], isSystem: true },
    ],
  },
  {
    key: 'inspectionLogDetails',
    label: '点検詳細',
    defaultTabName: '点検詳細',
    tabAliases: ['点検詳細', '点検記録詳細', '点検明細'],
    minSignatureMatches: 2,
    columns: [
      { field: 'title', header: '点検名', aliases: ['項目名', 'title'], signature: true },
      { field: 'result', header: '点検結果', aliases: ['結果', '判定', 'result'], signature: true },
      { field: 'condition', header: '状態', aliases: ['状況', 'condition'] },
      { field: 'work', header: '作業', aliases: ['処置', '作業内容', 'work'] },
      { field: 'photoUrl', header: '写真', aliases: ['メディア', '画像', 'photoUrl'] },
      { field: 'plannedMaintenanceDate', header: '整備予定', aliases: ['整備予定日', 'plannedMaintenanceDate'], signature: true },
      { field: 'remarks', header: '備考', aliases: ['メモ', 'remarks'] },
      { field: 'hidden', header: '非表示', aliases: ['hidden'], isSystem: true },
      { field: 'id', header: 'id', aliases: ['ID'], isSystem: true },
      { field: 'inspectionLogId', header: '点検id', aliases: ['点検ID', 'inspectionLogId'], signature: true, isSystem: true },
      { field: 'inspectionItemId', header: 'inspectionItemId', isSystem: true },
      { field: 'photoMediaId', header: 'photoMediaId', isSystem: true },
      { field: 'createdAt', header: 'createdAt', aliases: ['作成日時'], isSystem: true },
      { field: 'updatedAt', header: 'updatedAt', aliases: ['更新日時'], isSystem: true },
    ],
  },
  {
    key: 'adhocMaintenances',
    label: '整備',
    defaultTabName: '整備',
    tabAliases: ['整備', '臨時整備', '整備一覧', '整備記録'],
    minSignatureMatches: 3,
    columns: [
      { field: 'status', header: '現在状況', aliases: ['状況', 'ステータス', 'status'], signature: true },
      {
        field: 'assetName',
        header: '対象',
        aliases: ['船名', '車名', '対象名', 'assetName'],
        forceRenameAliases: ['船名'],
      },
      {
        field: 'beforePhotoUrl',
        header: 'サムネイル',
        aliases: ['整備前写真', '写真', 'メディア', 'beforePhotoUrl'],
        forceRenameAliases: ['整備前写真'],
      },
      { field: 'location', header: '整備箇所', aliases: ['箇所', '部位', 'location'], signature: true },
      { field: 'condition', header: '状態', aliases: ['不具合状態', 'condition'] },
      { field: 'findings', header: '所見', aliases: ['症状', 'findings'], signature: true },
      { field: 'foundDate', header: '発見日', aliases: ['発生日', 'foundDate'], signature: true },
      { field: 'discoverer', header: '発見者', aliases: ['報告者', 'discoverer'], signature: true },
      { field: 'abnormalityEmail', header: '異状メール', aliases: ['異常メール', 'abnormalityEmail'] },
      { field: 'abnormalityReport', header: '異状報告', aliases: ['異常報告', 'abnormalityReport'] },
      { field: 'maintenanceSchedule', header: '整備日程', aliases: ['日程', 'maintenanceSchedule'] },
      { field: 'maintenanceStartDate', header: '開始予定日', aliases: ['整備開始予定日', '開始日', 'maintenanceStartDate'], signature: true },
      { field: 'maintenanceEndDate', header: '終了予定日', aliases: ['整備終了予定日', '終了日', 'maintenanceEndDate'], signature: true },
      { field: 'plannedWorkDays', header: '作業日数予定', aliases: ['予定作業日数', '作業日数', 'plannedWorkDays'] },
      { field: 'maintenancePlace', header: '整備場所', aliases: ['作業場所', 'maintenancePlace'] },
      { field: 'assignee', header: '担当', aliases: ['担当者', '整備担当', 'assignee'] },
      { field: 'workContent', header: '内容', aliases: ['作業内容', '整備内容', 'workContent'] },
      { field: 'reviewer', header: '確認者', aliases: ['承認者', 'reviewer'] },
      { field: 'completedDate', header: '完了日', aliases: ['整備完了日', 'completedDate'] },
      { field: 'remarks', header: '備考', aliases: ['メモ', 'remarks'] },
      { field: 'maintenanceEmail', header: '整備メール', aliases: ['maintenanceEmail'] },
      { field: 'maintenanceReport', header: '整備報告', aliases: ['maintenanceReport'] },
      { field: 'oneWord', header: '一言', aliases: ['コメント', 'oneWord'] },
      { field: 'hidden', header: '非表示', aliases: ['hidden'], isSystem: true },
      { field: 'id', header: 'id', aliases: ['ID'], isSystem: true },
      { field: 'assetId', header: 'assetId', aliases: ['対象ID', '対象id', '船舶車両ID', '船舶車両id'], isSystem: true },
      { field: 'discovererStaffId', header: 'discovererStaffId', isSystem: true },
      { field: 'assigneeStaffId', header: 'assigneeStaffId', isSystem: true },
      { field: 'reviewerStaffId', header: 'reviewerStaffId', isSystem: true },
      { field: 'beforePhotoMediaId', header: 'beforePhotoMediaId', isSystem: true },
      { field: 'createdAt', header: 'createdAt', aliases: ['作成日時'], isSystem: true },
      { field: 'updatedAt', header: 'updatedAt', aliases: ['更新日時'], isSystem: true },
    ],
  },
  {
    key: 'adhocMaintenanceDetails',
    label: '整備詳細',
    defaultTabName: '整備詳細',
    tabAliases: ['整備詳細', '臨時整備詳細', '整備メディア'],
    minSignatureMatches: 2,
    columns: [
      { field: 'mediaUrl', header: 'メディア', aliases: ['写真', '画像', '動画', 'mediaUrl'], signature: true },
      { field: 'displayOrder', header: '表示順序', aliases: ['順番', '表示順', 'displayOrder'], signature: true },
      { field: 'timing', header: 'タイミング', aliases: ['撮影タイミング', 'timing'], signature: true },
      { field: 'remarks', header: '備考', aliases: ['メモ', 'remarks'] },
      { field: 'hidden', header: '非表示', aliases: ['hidden'], isSystem: true },
      { field: 'id', header: 'id', aliases: ['ID'], isSystem: true },
      {
        field: 'adhocMaintenanceId',
        header: '整備id',
        aliases: ['整備ID', '臨時整備id', '臨時整備ID', 'adhocMaintenanceId'],
        forceRenameAliases: ['臨時整備id', '臨時整備ID'],
        signature: true,
        isSystem: true,
      },
      { field: 'mediaId', header: 'mediaId', isSystem: true },
      { field: 'mediaName', header: 'mediaName', isSystem: true },
      { field: 'mediaMimeType', header: 'mediaMimeType', isSystem: true },
      { field: 'createdAt', header: 'createdAt', aliases: ['作成日時'], isSystem: true },
      { field: 'updatedAt', header: 'updatedAt', aliases: ['更新日時'], isSystem: true },
    ],
  },
  {
    key: 'adhocMaintenanceProcesses',
    label: '整備工程',
    defaultTabName: '整備工程',
    tabAliases: ['整備工程', '臨時整備工程', '工程', '工程一覧'],
    minSignatureMatches: 2,
    columns: [
      { field: 'workContent', header: '作業内容', aliases: ['工程名', '工程', '内容', 'workContent'], signature: true },
      { field: 'startDate', header: '開始日', aliases: ['開始予定日', 'startDate'], signature: true },
      { field: 'endDate', header: '終了日', aliases: ['終了予定日', 'endDate'], signature: true },
      { field: 'status', header: '状況', aliases: ['ステータス', '状態', 'status'] },
      { field: 'assignee', header: '担当', aliases: ['担当者', 'assignee'] },
      { field: 'memo', header: 'メモ', aliases: ['備考', 'memo', 'remarks'] },
      { field: 'displayOrder', header: '表示順序', aliases: ['順番', '表示順', 'displayOrder'] },
      { field: 'hidden', header: '非表示', aliases: ['hidden'], isSystem: true },
      { field: 'id', header: 'id', aliases: ['ID'], isSystem: true },
      {
        field: 'adhocMaintenanceId',
        header: '整備id',
        aliases: ['整備ID', '臨時整備id', '臨時整備ID', 'adhocMaintenanceId'],
        forceRenameAliases: ['臨時整備id', '臨時整備ID'],
        signature: true,
        isSystem: true,
      },
      { field: 'assigneeStaffId', header: 'assigneeStaffId', isSystem: true },
      {
        field: 'linkedProcessIds',
        header: 'リンク元工程ID',
        aliases: ['先行工程ID', 'リンク元', 'linkedProcessIds'],
        isSystem: true,
      },
      { field: 'createdAt', header: 'createdAt', aliases: ['作成日時'], isSystem: true },
      { field: 'updatedAt', header: 'updatedAt', aliases: ['更新日時'], isSystem: true },
    ],
  },
  {
    key: 'masterOptions',
    label: '選択肢マスタ',
    defaultTabName: '選択肢マスタ',
    tabAliases: ['選択肢マスタ', '項目マスタ', 'マスタ', '選択肢'],
    minSignatureMatches: 2,
    columns: [
      { field: 'groupLabel', header: '種別', aliases: ['カテゴリ', '区分種別', 'groupLabel'], signature: true },
      { field: 'group', header: '種別キー', aliases: ['group'], signature: true },
      { field: 'label', header: '項目名', aliases: ['名称', '選択肢', '値', 'label', 'name'], signature: true },
      { field: 'remarks', header: '備考', aliases: ['メモ', 'remarks'] },
      { field: 'hidden', header: '非表示', aliases: ['hidden'], isSystem: true },
      { field: 'id', header: 'id', aliases: ['ID'], isSystem: true },
      { field: 'createdAt', header: 'createdAt', aliases: ['作成日時'], isSystem: true },
      { field: 'updatedAt', header: 'updatedAt', aliases: ['更新日時'], isSystem: true },
    ],
  },
];

export const SPREADSHEET_SCHEMA_BY_KEY: Record<SheetNameKey, SheetTableSchema> =
  SPREADSHEET_SCHEMA.reduce(
    (acc, schema) => {
      acc[schema.key] = schema;
      return acc;
    },
    {} as Record<SheetNameKey, SheetTableSchema>
  );

export function buildDefaultSheetNames(): Record<SheetNameKey, string> {
  const out = {} as Record<SheetNameKey, string>;
  for (const table of SPREADSHEET_SCHEMA) {
    out[table.key] = table.defaultTabName;
  }
  return out;
}

export function buildSheetNameFields(): Array<{
  key: SheetNameKey;
  label: string;
  defaultName: string;
}> {
  return SPREADSHEET_SCHEMA.map((table) => ({
    key: table.key,
    label: table.label,
    defaultName: table.defaultTabName,
  }));
}

export function sanitizeSheetIds(raw?: unknown): SheetIdsConfig {
  const out: SheetIdsConfig = {};
  if (!raw || typeof raw !== 'object') return out;
  const obj = raw as Record<string, unknown>;
  for (const table of SPREADSHEET_SCHEMA) {
    const val = obj[table.key];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      out[table.key] = Math.trunc(val);
    } else if (typeof val === 'string' && /^\d+$/.test(val.trim())) {
      out[table.key] = Number(val.trim());
    }
  }
  return out;
}

export function sanitizeSheetHeaderOverrides(raw?: unknown): SheetHeaderOverridesConfig {
  const out: SheetHeaderOverridesConfig = {};
  if (!raw || typeof raw !== 'object') return out;
  const obj = raw as Record<string, unknown>;
  for (const table of SPREADSHEET_SCHEMA) {
    const tableRaw = obj[table.key];
    if (!tableRaw || typeof tableRaw !== 'object') continue;
    const validFields = new Set(table.columns.map((c) => c.field));
    const tableOut: Record<string, string> = {};
    for (const [field, val] of Object.entries(tableRaw as Record<string, unknown>)) {
      if (!validFields.has(field)) continue;
      if (typeof val === 'string' && val.trim()) {
        tableOut[field] = val.trim();
      }
    }
    if (Object.keys(tableOut).length > 0) {
      out[table.key] = tableOut;
    }
  }
  return out;
}

/**
 * GAS (Code.gs) テンプレートにそのまま埋め込むためのコンパクトなスキーマJSONを生成します。
 * アプリとGASでスキーマ定義を完全に単一化します。
 */
export function serializeSchemaForGas(): string {
  const compact: Record<
    string,
    {
      defaultTabName: string;
      tabAliases: string[];
      minSignatureMatches: number;
      columns: Array<{
        field: string;
        header: string;
        aliases?: string[];
        forceRenameAliases?: string[];
        signature?: boolean;
      }>;
    }
  > = {};
  for (const table of SPREADSHEET_SCHEMA) {
    compact[table.key] = {
      defaultTabName: table.defaultTabName,
      tabAliases: table.tabAliases,
      minSignatureMatches: table.minSignatureMatches ?? 2,
      columns: table.columns.map((c) => {
        const entry: {
          field: string;
          header: string;
          aliases?: string[];
          forceRenameAliases?: string[];
          signature?: boolean;
        } = {
          field: c.field,
          header: c.header,
        };
        if (c.aliases && c.aliases.length > 0) entry.aliases = c.aliases;
        if (c.forceRenameAliases && c.forceRenameAliases.length > 0) {
          entry.forceRenameAliases = c.forceRenameAliases;
        }
        if (c.signature) entry.signature = true;
        return entry;
      }),
    };
  }
  return JSON.stringify(compact, null, 2);
}
