import { AppSettings, DEFAULT_SHEET_NAMES, SeibiDatabase } from '../types';
import { buildDefaultMasterOptions } from '../utils/masterOptions';

export const DEFAULT_DRIVE_FOLDER_ID = '1peVCHvjFmm5OVKft-75jLIgg_zovDnc0';
export const DEFAULT_DRIVE_FOLDER_URL = `https://drive.google.com/drive/folders/${DEFAULT_DRIVE_FOLDER_ID}`;
export const DEFAULT_SPREADSHEET_ID = '1qISwP_Vhf_2XrQmZpR2w3UfE7f4ir1u1exNz819TIEA';
export const DEFAULT_SPREADSHEET_URL =
  'https://docs.google.com/spreadsheets/d/1qISwP_Vhf_2XrQmZpR2w3UfE7f4ir1u1exNz819TIEA/edit?gid=0#gid=0';

export const SECRET_ENV_CONFIG =
  typeof __SEIBI_ENV_CONFIG__ !== 'undefined'
    ? __SEIBI_ENV_CONFIG__
    : { gasWebAppUrl: '', spreadsheetUrl: '', driveFolderId: '', mediaFolderId: '' };

export function extractSpreadsheetId(urlOrId: string): string {
  const trimmed = (urlOrId || '').trim();
  if (!trimmed) return DEFAULT_SPREADSHEET_ID;
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return match ? match[1] : trimmed;
}

export function extractOptionalDriveFolderId(urlOrId: string): string {
  const trimmed = (urlOrId || '').trim();
  if (!trimmed) return '';
  const match = trimmed.match(/\/folders\/([a-zA-Z0-9-_]+)/);
  return match ? match[1] : trimmed;
}

export function extractDriveFolderId(urlOrId: string): string {
  return extractOptionalDriveFolderId(urlOrId) || DEFAULT_DRIVE_FOLDER_ID;
}

export const APP_VERSION_TENTHS = 20; // v2.0

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  textSize: 'md',
  versionTenths: APP_VERSION_TENTHS,
  gasWebAppUrl: SECRET_ENV_CONFIG.gasWebAppUrl.trim(),
  spreadsheetUrl: SECRET_ENV_CONFIG.spreadsheetUrl.trim() || DEFAULT_SPREADSHEET_URL,
  driveFolderId: extractDriveFolderId(SECRET_ENV_CONFIG.driveFolderId) || DEFAULT_DRIVE_FOLDER_ID,
  autoSync: true,
  lastSyncedAt: null,
  sheetNames: { ...DEFAULT_SHEET_NAMES },
};

function offsetDate(daysFromToday: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}


export function createInitialDatabase(): SeibiDatabase {
  const nowIso = new Date().toISOString();

  return {
    schemaVersion: 1,
    updatedAt: nowIso,
    settings: { ...DEFAULT_SETTINGS, sheetNames: { ...DEFAULT_SHEET_NAMES } },
    assets: [
      {
        id: 'asset-ves-01',
        category: '船舶',
        name: '第一さくら丸',
        nickname: 'さくら1号',
        registrationNo: '240-51824',
        model: 'ヤマハ UF-28 / ヤンマー 4LH-UTZ',
        meterValue: 1280,
        nextInspectionDate: offsetDate(140),
        registeredDate: offsetDate(-365),
        hidden: false,
        memo: '定係港：第2係留桟橋。主機オイル交換目安 100h毎。',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'asset-ves-02',
        category: '船舶',
        name: '作業艇 はやて2号',
        nickname: '2号艇',
        registrationNo: '240-60319',
        model: 'ヤンマー DE26 / 4JH3-DTZ',
        meterValue: 645,
        nextInspectionDate: offsetDate(38),
        registeredDate: offsetDate(-240),
        hidden: false,
        memo: '中間検査の期限が近いため法定備品の有効期限を要確認。',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'asset-veh-01',
        category: '車両',
        name: 'ハイエース 4WD 作業車',
        nickname: '白ハイエース',
        registrationNo: '横浜 400 あ 12-34',
        model: 'トヨタ GDH206V (2.8L ディーゼル)',
        meterValue: 64200,
        nextInspectionDate: offsetDate(95),
        registeredDate: offsetDate(-520),
        hidden: false,
        memo: '機材積載車。オイル交換目安 5,000km毎。',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'asset-veh-02',
        category: '車両',
        name: 'キャリイ 軽トラック',
        nickname: '岸壁軽トラ',
        registrationNo: '横浜 480 い 56-78',
        model: 'スズキ DA16T 4WD',
        meterValue: 31850,
        nextInspectionDate: offsetDate(210),
        registeredDate: offsetDate(-180),
        hidden: false,
        memo: '岸壁運搬用。塩害対策のため下回り防錆塗装を年1回実施。',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    staff: [
      {
        id: 'staff-01',
        employmentStatus: '在籍',
        lastName: '高橋',
        firstName: '誠',
        lastNameKana: 'たかはし',
        firstNameKana: 'まこと',
        department: '整備部',
        employeeNumber: '0001',
        role: '管理者',
        responsibility: '工場長・検査員',
        qrCode: 'STAFF-001',
        email: 'takahashi@example.jp',
        lineId: 'm_takahashi_seibi',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'staff-02',
        employmentStatus: '在籍',
        lastName: '佐藤',
        firstName: '健',
        lastNameKana: 'さとう',
        firstNameKana: 'けん',
        department: '車両整備課',
        employeeNumber: '0002',
        role: '整備担当',
        responsibility: '車両整備主任',
        qrCode: 'STAFF-002',
        email: 'sato@example.jp',
        lineId: 'k_sato_auto',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'staff-03',
        employmentStatus: '在籍',
        lastName: '鈴木',
        firstName: '翔',
        lastNameKana: 'すずき',
        firstNameKana: 'しょう',
        department: '船舶整備課',
        employeeNumber: '0003',
        role: '整備担当',
        responsibility: '船舶整備主任',
        qrCode: 'STAFF-003',
        email: 'suzuki@example.jp',
        lineId: 's_suzuki_marine',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    inspections: [
      {
        id: 'insp-01',
        timing: '出航前（毎日）',
        assetId: 'asset-ves-01',
        category: '冷却系',
        title: '海水ストレーナー目視・冷却水吐出確認',
        content: 'キングストンバルブ開状態を確認し、ストレーナー内のゴミ・海藻の詰まりおよび始動後の冷却水吐出量を確認する。',
        checkPoint: '吐出が弱い・断続的な場合はインペラ摩耗または吸入口詰まりのため出航中止。',
        remarks: '夏季は海藻付着が多いため毎回蓋のパッキン密着も確認すること。',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'insp-02',
        timing: '100h毎',
        assetId: 'asset-ves-01',
        category: '機関・エンジン',
        title: '主機オイル量・油水分離器ドレン抜き',
        content: 'ディップスティックでオイル量と白濁有無を確認し、油水分離器のカップ底に溜まった水分をドレンから排出する。',
        checkPoint: 'オイルが乳化（白濁）している場合は冷却水混入の疑いあり。即点検。',
        remarks: '推奨オイル：マリンディーゼル 15W-40（規定量 11L）。',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'insp-03',
        timing: '運行前（毎日）',
        assetId: 'asset-veh-01',
        category: 'タイヤ・ホイール',
        title: 'タイヤ空気圧・残溝・ナット緩み確認',
        content: '前後4輪のタイヤ接地状態、異物刺さり、偏摩耗およびホイールナットの緩みを目視・打音で確認する。',
        checkPoint: '規定空気圧 F:350kPa / R:400kPa、残溝 3.0mm以下は交換手配。',
        remarks: '重量機材積載時は特に後輪のたわみを重点確認。',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    inspectionLogs: [
      {
        id: 'CHK-001',
        date: offsetDate(0),
        setType: '日常点検',
        assetId: 'asset-ves-01',
        assetName: '第一しおかぜ丸',
        staffId: 'staff-03',
        assignee: '鈴木 翔',
        remarks: '出航前の冷却系・機関オイル点検を実施',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    inspectionLogDetails: [
      {
        id: 'chkd-001',
        inspectionLogId: 'CHK-001',
        inspectionItemId: 'insp-01',
        title: '海水ストレーナー目視・冷却水吐出確認',
        result: '良好',
        condition: '正常',
        work: '清掃',
        plannedMaintenanceDate: '',
        remarks: '海水ストレーナー内の海藻を除去済み、吐出量良好',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'chkd-002',
        inspectionLogId: 'CHK-001',
        inspectionItemId: 'insp-02',
        title: '主機オイル量・油水分離器ドレン抜き',
        result: '要経過観察',
        condition: '汚れ・詰まり',
        work: '点検のみ',
        plannedMaintenanceDate: offsetDate(14),
        remarks: '次回100h到達前にオイル・フィルタ一式交換予定',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    adhocMaintenances: [
      {
        id: 'ADH-001',
        status: '整備中',
        assetId: 'asset-ves-01',
        assetName: '第一さくら丸',
        location: '主機海水ポンプ周辺',
        condition: 'メカニカルシール付近より微量の海水滲みあり',
        findings: 'ポンプ軸シールの経年摩耗による滲みと判断。部品交換と周囲塩分洗浄が必要。',
        foundDate: offsetDate(-2),
        discovererStaffId: 'staff-03',
        discoverer: '鈴木 翔',
        abnormalityEmail: '送信済',
        abnormalityReport: '運航には直ちに支障ないが、週末までにシール一式交換を推奨。',
        maintenanceSchedule: `${offsetDate(1)} 〜 ${offsetDate(2)} (2日)`,
        maintenanceStartDate: offsetDate(1),
        maintenanceEndDate: offsetDate(2),
        plannedWorkDays: 2,
        maintenancePlace: '第2係留桟橋',
        assigneeStaffId: 'staff-03',
        assignee: '鈴木 翔',
        workContent: '海水ポンプ脱着、メカニカルシール・インペラ同時交換および試運転確認',
        reviewerStaffId: 'staff-01',
        reviewer: '高橋 誠',
        completedDate: '',
        remarks: '予備パッキンは倉庫B-2棚に在庫あり',
        maintenanceEmail: '未送信',
        maintenanceReport: '',
        oneWord: '早めの交換で焼き付き防止',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    adhocMaintenanceDetails: [
      {
        id: 'adhd-001',
        adhocMaintenanceId: 'ADH-001',
        displayOrder: 1,
        timing: '整備前',
        remarks: '海水ポンプ下部ドレン穴周辺の塩分結晶と微量の滲みを確認',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'adhd-002',
        adhocMaintenanceId: 'ADH-001',
        displayOrder: 2,
        timing: '部品確認',
        remarks: '交換用の純正メカニカルシールおよびインペラ一式を検品済み',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    adhocMaintenanceProcesses: [
      {
        id: 'adhp-001',
        adhocMaintenanceId: 'ADH-001',
        displayOrder: 1,
        workContent: '部品検品・海水ポンプ脱着および周辺塩分洗浄',
        startDate: offsetDate(1),
        endDate: offsetDate(1),
        status: '完了',
        assigneeStaffId: 'staff-03',
        assignee: '鈴木 翔',
        memo: 'キングストン弁閉止を確認してから作業開始。',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'adhp-002',
        adhocMaintenanceId: 'ADH-001',
        displayOrder: 2,
        workContent: 'メカニカルシール・インペラ・パッキン一式交換',
        startDate: offsetDate(1),
        endDate: offsetDate(2),
        status: '進行中',
        assigneeStaffId: 'staff-03',
        assignee: '鈴木 翔',
        memo: '軸スリーブの摩耗状態も合わせて確認する。',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'adhp-003',
        adhocMaintenanceId: 'ADH-001',
        displayOrder: 3,
        workContent: '本組付け・暖機運転・吐出圧および漏水確認',
        startDate: offsetDate(2),
        endDate: offsetDate(3),
        status: '未着手',
        assigneeStaffId: 'staff-01',
        assignee: '高橋 誠',
        memo: '30分連続運転後にドレン穴周辺の滲みがないことを最終確認。',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    facilities: [
      {
        id: 'fac-01',
        name: '第2係留桟橋',
        category: '桟橋・係留設備',
        location: '本港エリア 南側',
        status: '良好',
        manager: '高橋 誠',
        lastCheckedDate: offsetDate(-20),
        nextCheckDate: offsetDate(70),
        hidden: false,
        remarks: '防舷材および係留ビットの緩み・腐食を3ヶ月ごとに点検。',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'fac-02',
        name: '整備倉庫・部品庫',
        category: '艇庫・倉庫',
        location: '岸壁北側 1F',
        status: '要経過観察',
        manager: '鈴木 翔',
        lastCheckedDate: offsetDate(-35),
        nextCheckDate: offsetDate(25),
        hidden: false,
        remarks: '海側シャッターのガイドレールに軽微な錆あり。次回グリスアップ予定。',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    fixtures: [
      {
        id: 'fix-01',
        name: '待合室木製ベンチ',
        category: '椅子・ベンチ',
        quantity: 6,
        location: '待合所 1F ロビー',
        condition: '良好',
        spec: 'W1800×D450 耐久塗装仕上げ',
        lastCheckedDate: offsetDate(-18),
        hidden: false,
        remarks: '脚部のガタつきおよび座面ボルトの緩みを定期確認。',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'fix-02',
        name: '業務用製氷機・冷蔵ストッカー',
        category: '厨房・家電',
        quantity: 2,
        location: '岸壁サービス棟 1F',
        condition: '要確認',
        spec: 'ホシザキ IM-35M / 100V',
        lastCheckedDate: offsetDate(-45),
        hidden: false,
        remarks: 'フィルター清掃を月1回実施。夏季前に冷媒圧力を点検予定。',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    otherItems: [
      {
        id: 'oth-01',
        name: '高圧洗浄機（桟橋・船底用）',
        category: '洗浄・高圧機器',
        location: '整備倉庫 1F 機材棚',
        status: '良好',
        manager: '鈴木 翔',
        lastCheckedDate: offsetDate(-14),
        nextCheckDate: offsetDate(46),
        hidden: false,
        remarks: '使用後は淡水通水・水抜きを実施。ホース継ぎ手のパッキン摩耗を定期確認。',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'oth-02',
        name: 'ポータブル発電機 2.8kVA',
        category: '発電・電源機器',
        location: '整備倉庫 非常電源ラック',
        status: '要経過観察',
        manager: '佐藤 健',
        lastCheckedDate: offsetDate(-40),
        nextCheckDate: offsetDate(15),
        hidden: false,
        remarks: '月1回の始動テスト実施中。次回点検時にエンジンオイルとプラグ交換予定。',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    masterOptions: buildDefaultMasterOptions(nowIso),
  };
}
