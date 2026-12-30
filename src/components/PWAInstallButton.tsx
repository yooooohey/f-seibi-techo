import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const PWAInstallButton: React.FC<{ fullWidth?: boolean }> = ({ fullWidth = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return (
      <div className="text-xs text-[#2B6B4B] dark:text-[#5FB085] py-1">
        インストール済み（スタンドアロンPWAとして動作中）
      </div>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`${
          fullWidth ? 'w-full justify-center' : ''
        } inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE] text-white dark:text-[#141517] text-sm font-medium transition-colors whitespace-nowrap shrink-0`}
      >
        <Download className="w-4 h-4" />
        <span>アプリとしてインストール</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`${
            fullWidth ? 'w-full justify-center' : ''
          } inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#D4D4CE] dark:border-[#363B44] bg-[#F4F4F2] dark:bg-[#24272C] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] text-sm font-medium text-[#1C1E21] dark:text-[#ECEEF0] transition-colors whitespace-nowrap shrink-0`}
        >
          <Smartphone className="w-4 h-4" />
          <span>iPhone / iPad に追加</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] p-6">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold">ホーム画面に追加 (iOS)</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-2 rounded-lg text-[#5A5E66] hover:bg-[#F4F4F2] dark:hover:bg-[#24272C]"
                  aria-label="閉じる"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="mt-4 space-y-2.5 text-sm text-[#5A5E66] dark:text-[#A6ACB5] list-decimal list-inside">
                <li>Safari下部の「共有」ボタンをタップします。</li>
                <li>メニューをスクロールして「ホーム画面に追加」を選択します。</li>
                <li>右上の「追加」をタップするとPWAとして起動できます。</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full py-2.5 rounded-lg bg-[#EAEAE6] dark:bg-[#24272C] text-sm font-medium text-[#1C1E21] dark:text-[#ECEEF0] hover:bg-[#DFDFDA] dark:hover:bg-[#2E323A] transition-colors"
              >
                閉じる
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <p className="text-xs text-[#7C818A] dark:text-[#8E95A0] leading-relaxed">
      ブラウザのメニュー（アドレスバー右端または「ホーム画面に追加」）から端末へインストールできます。
    </p>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom,0px))] md:bottom-4 left-3 right-3 md:right-auto md:left-4 z-50 flex items-center gap-2 rounded-lg bg-[#9C6615] px-3.5 py-2 text-xs font-medium text-white border border-[#B37820] shadow-md"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span className="truncate">オフライン動作中（端末内データを使用）</span>
    </div>
  );
};
