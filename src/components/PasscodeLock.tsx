import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  IdCard,
  KeyRound,
  Lock,
  LogIn,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import {
  AuthMode,
  AuthSessionUser,
  fetchAuthStatus,
  loginWithEmployeeCredentials,
  setupInitialPasscode,
  verifyPasscode,
} from '../services/authApi';
import { formatVersion } from '../types';

interface PasscodeLockProps {
  versionTenths: number;
  onUnlock: (user: AuthSessionUser) => void;
}

type LoginTab = 'employee' | 'passcode';

export const PasscodeLock: React.FC<PasscodeLockProps> = ({ versionTenths, onUnlock }) => {
  const [loginTab, setLoginTab] = useState<LoginTab>('employee');

  // Employee login form state
  const [employeeNumber, setEmployeeNumber] = useState('');
  const [employeePassword, setEmployeePassword] = useState('');
  const [showEmployeePassword, setShowEmployeePassword] = useState(false);

  // Admin passcode form state
  const [mode, setMode] = useState<AuthMode | 'loading'>('loading');
  const [staffAuthCount, setStaffAuthCount] = useState<number>(0);
  const [gasConnected, setGasConnected] = useState<boolean>(false);
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchAuthStatus().then((status) => {
      if (!active) return;
      setMode(status.mode);
      setStaffAuthCount(status.staffAuthCount || 0);
      setGasConnected(Boolean(status.gasConnected));
      if (!status.ok && status.error) {
        setError(status.error);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const handleTabSwitch = (nextTab: LoginTab) => {
    setLoginTab(nextTab);
    setError(null);
  };

  const handleEmployeeLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const empNo = employeeNumber.trim();
    const pw = employeePassword.trim();
    if (!empNo || !pw) {
      setError('社員番号とパスワードを入力してください。');
      return;
    }

    setSubmitting(true);
    try {
      const res = await loginWithEmployeeCredentials(empNo, pw);
      if (!res.ok || !res.user) {
        setError(res.error || '社員番号またはパスワードが正しくありません。');
        setEmployeePassword('');
        return;
      }
      onUnlock(res.user);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasscodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = passcode.trim();
    if (!trimmed) {
      setError('パスワードを入力してください。');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'setup-required') {
        if (trimmed.length < 4) {
          setError('パスワードは4文字以上で設定してください。');
          return;
        }
        if (trimmed !== confirmPasscode.trim()) {
          setError('確認用パスワードが一致しません。');
          return;
        }
        const res = await setupInitialPasscode(trimmed);
        if (!res.ok) {
          setError(res.error || 'パスワードの設定に失敗しました。');
          return;
        }
        onUnlock(
          res.user || {
            authType: 'passcode',
            role: '管理者',
            displayName: '管理者（パスコード）',
            accessMode: 'developer',
          }
        );
        return;
      }

      const res = await verifyPasscode(trimmed);
      if (!res.ok) {
        if (res.setupRequired) {
          setMode('setup-required');
        }
        setError(res.error || 'パスワードが正しくありません。');
        setPasscode('');
        return;
      }
      onUnlock(
        res.user || {
          authType: 'passcode',
          role: '管理者',
          displayName: '管理者（パスコード）',
          accessMode: 'developer',
        }
      );
    } finally {
      setSubmitting(false);
    }
  };

  const isSetup = mode === 'setup-required';

  return (
    <div className="min-h-[100dvh] w-full max-w-full overflow-x-clip flex items-center justify-center bg-[#F4F4F2] dark:bg-[#141517] px-3 sm:px-4 py-6 sm:py-8">
      <div className="w-full max-w-[388px] bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] rounded-xl p-5 sm:p-7 space-y-5 shadow-xs">
        {/* Brand Header */}
        <div className="flex items-center gap-3 pb-4 border-b border-[#E0E0DB] dark:border-[#2D3138]">
          <div className="w-10 h-10 rounded-lg bg-[#2D5A7B] dark:bg-[#5B96C2] flex items-center justify-center text-white dark:text-[#141517] shrink-0">
            <Wrench className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-baseline gap-2">
              <h1 className="text-lg font-bold tracking-tight text-[#1C1E21] dark:text-[#ECEEF0]">
                Ｆ整備手帳α
              </h1>
              <span className="font-mono text-xs text-[#7C818A] tabular-nums">
                {formatVersion(versionTenths)}
              </span>
            </div>
            <p className="text-xs text-[#5A5E66] dark:text-[#A6ACB5]">
              整備管理アプリ
            </p>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#EAEAE6] dark:bg-[#24272C]">
          <button
            type="button"
            onClick={() => handleTabSwitch('employee')}
            className={`h-8 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
              loginTab === 'employee'
                ? 'bg-white dark:bg-[#1C1E22] text-[#1C1E21] dark:text-[#ECEEF0] shadow-xs font-semibold'
                : 'text-[#5A5E66] dark:text-[#A6ACB5] hover:text-[#1C1E21] dark:hover:text-white'
            }`}
          >
            <IdCard className="w-3.5 h-3.5" />
            <span>社員ログイン</span>
          </button>
          <button
            type="button"
            onClick={() => handleTabSwitch('passcode')}
            className={`h-8 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
              loginTab === 'passcode'
                ? 'bg-white dark:bg-[#1C1E22] text-[#1C1E21] dark:text-[#ECEEF0] shadow-xs font-semibold'
                : 'text-[#5A5E66] dark:text-[#A6ACB5] hover:text-[#1C1E21] dark:hover:text-white'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>管理パスコード</span>
          </button>
        </div>

        {loginTab === 'employee' ? (
          <>
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-[#1C1E21] dark:text-[#ECEEF0]">
                <LogIn className="w-4 h-4 text-[#2D5A7B] dark:text-[#70A6CE]" />
                <span>社員番号・パスワードでログイン</span>
              </div>
              <p className="text-xs text-[#5A5E66] dark:text-[#A6ACB5] leading-relaxed">
                社員番号と設定したパスワードを入力して下さい。
              </p>
            </div>

            <form onSubmit={handleEmployeeLoginSubmit} className="space-y-3.5">
              <div className="space-y-1.5">
                <label
                  htmlFor="login-employee-number"
                  className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]"
                >
                  社員番号
                </label>
                <input
                  id="login-employee-number"
                  type="text"
                  autoFocus
                  autoComplete="username"
                  value={employeeNumber}
                  onChange={(e) => {
                    setEmployeeNumber(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="例: 0001"
                  disabled={submitting}
                  className="w-full h-11 px-3 rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#141517] font-mono text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:ring-2 focus:ring-[#2D5A7B]/40 disabled:opacity-60"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="login-employee-password"
                  className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]"
                >
                  パスワード
                </label>
                <div className="relative">
                  <input
                    id="login-employee-password"
                    type={showEmployeePassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={employeePassword}
                    onChange={(e) => {
                      setEmployeePassword(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="パスワードを入力"
                    disabled={submitting}
                    className="w-full h-11 pl-3 pr-11 rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#141517] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:ring-2 focus:ring-[#2D5A7B]/40 disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEmployeePassword((prev) => !prev)}
                    aria-label={showEmployeePassword ? 'パスワードを隠す' : 'パスワードを表示'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[34px] min-w-[34px] flex items-center justify-center text-[#7C818A] hover:text-[#1C1E21] dark:hover:text-[#ECEEF0]"
                  >
                    {showEmployeePassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 px-3 py-2.5 rounded-lg bg-[#FCEAEA] dark:bg-[#3A2022] text-xs text-[#C43E3E] dark:text-[#F09292]"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !employeeNumber.trim() || !employeePassword.trim()}
                className="w-full h-11 rounded-lg bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE] disabled:opacity-50 text-white dark:text-[#141517] text-sm font-semibold transition-colors"
              >
                {submitting ? '認証中...' : 'ログイン'}
              </button>
            </form>

            {staffAuthCount === 0 && !gasConnected && mode !== 'loading' && (
              <div className="pt-2 border-t border-[#ECECE8] dark:border-[#2B3038] text-[11px] text-[#7C818A] dark:text-[#8E95A0] leading-relaxed">
                初回利用などでスタッフのパスワードが未設定の場合は、上の「
                <button
                  type="button"
                  onClick={() => handleTabSwitch('passcode')}
                  className="text-[#2D5A7B] dark:text-[#70A6CE] font-medium hover:underline"
                >
                  管理パスコード
                </button>
                」から入ってスタッフ一覧で設定できます。
              </div>
            )}
          </>
        ) : (
          <>
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-[#1C1E21] dark:text-[#ECEEF0]">
                {isSetup ? (
                  <ShieldCheck className="w-4 h-4 text-[#2D5A7B] dark:text-[#70A6CE]" />
                ) : (
                  <Lock className="w-4 h-4 text-[#2D5A7B] dark:text-[#70A6CE]" />
                )}
                <span>{isSetup ? '初回パスコードの設定' : '管理パスコード認証'}</span>
              </div>
              <p className="text-xs text-[#5A5E66] dark:text-[#A6ACB5] leading-relaxed">
                {isSetup
                  ? '管理者用パスコードを設定してログインします。入室後、スタッフ一覧から各社員のログインパスワードを登録できます。'
                  : '管理者用パスコードを入力してください。'}
              </p>
            </div>

            <form onSubmit={handlePasscodeSubmit} className="space-y-3.5">
              <div className="space-y-1.5">
                <label
                  htmlFor="seibi-passcode"
                  className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]"
                >
                  {isSetup ? '新しいパスコード（4文字以上）' : 'パスコード'}
                </label>
                <div className="relative">
                  <input
                    id="seibi-passcode"
                    type={showPasscode ? 'text' : 'password'}
                    autoFocus
                    autoComplete={isSetup ? 'new-password' : 'current-password'}
                    value={passcode}
                    onChange={(e) => {
                      setPasscode(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="パスコードを入力"
                    disabled={mode === 'loading' || submitting}
                    className="w-full h-11 pl-3 pr-11 rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#141517] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:ring-2 focus:ring-[#2D5A7B]/40 disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscode((prev) => !prev)}
                    aria-label={showPasscode ? 'パスコードを隠す' : 'パスコードを表示'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[34px] min-w-[34px] flex items-center justify-center text-[#7C818A] hover:text-[#1C1E21] dark:hover:text-[#ECEEF0]"
                  >
                    {showPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {isSetup && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="seibi-passcode-confirm"
                    className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]"
                  >
                    確認用パスコード
                  </label>
                  <input
                    id="seibi-passcode-confirm"
                    type={showPasscode ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPasscode}
                    onChange={(e) => {
                      setConfirmPasscode(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="もう一度入力してください"
                    disabled={submitting}
                    className="w-full h-11 px-3 rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#141517] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:ring-2 focus:ring-[#2D5A7B]/40"
                  />
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 px-3 py-2.5 rounded-lg bg-[#FCEAEA] dark:bg-[#3A2022] text-xs text-[#C43E3E] dark:text-[#F09292]"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={mode === 'loading' || submitting || !passcode.trim()}
                className="w-full h-11 rounded-lg bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE] disabled:opacity-50 text-white dark:text-[#141517] text-sm font-semibold transition-colors"
              >
                {mode === 'loading'
                  ? '確認中...'
                  : submitting
                    ? '認証中...'
                    : isSetup
                      ? 'パスコードを設定してログイン'
                      : 'ログイン'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
};
