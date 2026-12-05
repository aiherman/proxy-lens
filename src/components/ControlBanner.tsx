import { AlertTriangle, Eye, Lock, ShieldCheck } from 'lucide-react';
import type { ProxyControlSnapshot, ProxyProfile } from '@/core/types';
import { COLOR_BADGE_CLASSES, CONTROL_LABELS } from '@/shared/theme';

interface ControlBannerProps {
  controlSnapshot: ProxyControlSnapshot;
  activeProfile?: ProxyProfile;
  compact?: boolean;
}

export function ControlBanner({
  controlSnapshot,
  activeProfile,
  compact = false,
}: ControlBannerProps) {
  const info = CONTROL_LABELS[controlSnapshot.levelOfControl];

  const toneStyles: Record<string, string> = {
    emerald: 'bg-emerald-50 border-emerald-200 text-emerald-900',
    slate: 'bg-slate-100 border-slate-200 text-slate-800',
    amber: 'bg-amber-50 border-amber-300 text-amber-900',
    rose: 'bg-rose-50 border-rose-200 text-rose-900',
  };

  const Icon =
    controlSnapshot.levelOfControl === 'controlled_by_this_extension'
      ? ShieldCheck
      : controlSnapshot.levelOfControl === 'controllable_by_this_extension'
        ? Eye
        : controlSnapshot.levelOfControl === 'not_controllable'
          ? Lock
          : AlertTriangle;

  return (
    <div
      className={`rounded-lg border px-3 py-2 ${toneStyles[info.tone]} ${compact ? 'text-xs' : 'text-sm'}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold">
          <Icon className="h-4 w-4 shrink-0" />
          <span>{info.title}</span>
        </div>
        {activeProfile && (
          <span
            className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium ${COLOR_BADGE_CLASSES[activeProfile.color]}`}
          >
            {activeProfile.name}
          </span>
        )}
      </div>
      {!compact && (
        <p className="mt-1 text-xs opacity-85">
          {info.desc}（当前底层模式：<code className="font-mono">{controlSnapshot.effectiveMode}</code>）
        </p>
      )}
    </div>
  );
}
