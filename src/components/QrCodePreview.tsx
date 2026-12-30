import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { QrCode } from 'lucide-react';

interface QrCodePreviewProps {
  value: string;
  size?: number;
  className?: string;
}

export const QrCodePreview: React.FC<QrCodePreviewProps> = ({
  value,
  size = 160,
  className = '',
}) => {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = value.trim();
    if (!trimmed) {
      setDataUrl(null);
      return;
    }
    let active = true;
    QRCode.toDataURL(trimmed, {
      width: Math.max(120, size * 2),
      margin: 1,
      color: {
        dark: '#1C1E21',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        className={`flex items-center justify-center rounded-lg bg-[#EAEAE6] dark:bg-[#24272C] text-[#7C818A] ${className}`}
        style={{ width: size, height: size }}
      >
        <QrCode className="w-5 h-5" />
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      alt={`QRコード: ${value}`}
      width={size}
      height={size}
      className={`rounded-lg bg-white p-1 border border-[#E0E0DB] dark:border-[#323740] object-contain ${className}`}
      style={{ width: size, height: size }}
    />
  );
};
