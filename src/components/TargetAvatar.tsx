import React, { useEffect, useState } from 'react';
import { Building2, Car, Package, Ship, Wrench } from 'lucide-react';
import { useResolvedMediaUrl } from '../utils/statusStyles';
import { SelectableTarget, TargetCategory } from '../utils/targets';

interface TargetAvatarProps {
  target?: SelectableTarget;
  fallbackCategory?: TargetCategory;
  size?: '2xs' | 'xs' | 'sm';
  className?: string;
}

function getCategoryIcon(category?: TargetCategory) {
  switch (category) {
    case '施設':
      return Building2;
    case '什器':
      return Package;
    case '車両':
      return Car;
    case '船舶':
      return Ship;
    default:
      return Wrench;
  }
}

export const TargetAvatar: React.FC<TargetAvatarProps> = ({
  target,
  fallbackCategory,
  size = 'xs',
  className = '',
}) => {
  const resolved = useResolvedMediaUrl(target?.thumbnailMediaId, target?.thumbnailUrl);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolved]);

  const Icon = getCategoryIcon(target?.category || fallbackCategory);
  const boxClass =
    size === 'sm'
      ? 'w-6 h-6 rounded-md'
      : size === '2xs'
        ? 'w-3.5 h-3.5 rounded-[3px]'
        : 'w-4 h-4 rounded-[4px]';
  const iconClass =
    size === 'sm' ? 'w-3.5 h-3.5' : size === '2xs' ? 'w-2.5 h-2.5' : 'w-2.5 h-2.5';

  if (resolved && !failed) {
    return (
      <img
        src={resolved}
        alt={target?.name || ''}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${boxClass} object-cover shrink-0 bg-[#EAEAE6] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] ${className}`}
      />
    );
  }

  return (
    <span
      className={`${boxClass} inline-flex items-center justify-center shrink-0 bg-[#EAEAE6] dark:bg-[#24272C] text-[#5A5E66] dark:text-[#A6ACB5] border border-[#E0E0DB] dark:border-[#323740] ${className}`}
      aria-hidden="true"
    >
      <Icon className={iconClass} />
    </span>
  );
};
