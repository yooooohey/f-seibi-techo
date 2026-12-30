import React, { useEffect, useState } from 'react';
import { Car, Ship } from 'lucide-react';
import { AssetCategory, MaintenanceAsset } from '../types';
import { useResolvedMediaUrl } from '../utils/statusStyles';

interface AssetThumbnailIconProps {
  asset?: Pick<MaintenanceAsset, 'category' | 'name' | 'thumbnailMediaId' | 'thumbnailUrl'> | null;
  category?: AssetCategory;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AssetThumbnailIconProps['size']>, { box: string; icon: string }> = {
  xs: { box: 'w-5 h-5 rounded', icon: 'w-3 h-3' },
  sm: { box: 'w-7 h-7 rounded-md', icon: 'w-3.5 h-3.5' },
  md: { box: 'w-9 h-9 rounded-md', icon: 'w-4 h-4' },
  lg: { box: 'w-12 h-12 rounded-lg', icon: 'w-5 h-5' },
};

export const AssetThumbnailIcon: React.FC<AssetThumbnailIconProps> = ({
  asset,
  category,
  size = 'sm',
  className = '',
}) => {
  const resolvedUrl = useResolvedMediaUrl(asset?.thumbnailMediaId, asset?.thumbnailUrl);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [resolvedUrl]);

  const effectiveCategory: AssetCategory = asset?.category || category || '船舶';
  const dim = SIZE_CLASSES[size];
  const Icon = effectiveCategory === '船舶' ? Ship : Car;

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 overflow-hidden border border-[#DFE2E7] dark:border-[#343841] bg-[#EEF0F3] dark:bg-[#232730] text-[#5C616B] dark:text-[#9AA0A9] ${dim.box} ${className}`}
    >
      {resolvedUrl && !imgFailed ? (
        <img
          src={resolvedUrl}
          alt={asset?.name || effectiveCategory}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <Icon className={dim.icon} />
      )}
    </span>
  );
};
