import { useEffect } from 'react';
import { Sparkles, X } from 'lucide-react';
import {
  CHANGELOG_RELEASES,
  isVersionNewer,
  LATEST_VERSION,
  type ChangelogRelease,
} from '../data/changelog';

interface WhatsNewBannerProps {
  unseenReleases: ChangelogRelease[];
  isReturningUser: boolean;
  onOpenChangelog: () => void;
  onDismiss: () => void;
}

export function WhatsNewBanner({
  unseenReleases,
  isReturningUser,
  onOpenChangelog,
  onDismiss,
}: WhatsNewBannerProps) {
  if (unseenReleases.length === 0) return null;

  const latest = unseenReleases[0];
  const extraCount = unseenReleases.length - 1;

  return (
    <div
      role="region"
      aria-label="Tính năng mới"
      className="max-w-[1040px] mx-auto px-5 sm:px-8 pt-3"
    >
      <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2 flex items-center justify-between gap-3 text-xs sm:text-sm">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-emerald-700 shrink-0" />
          <p className="text-slate-800 truncate">
            <strong className="font-bold text-emerald-800">
              {isReturningUser
                ? `Mới (v${latest.version}):`
                : `v${latest.version}:`}
            </strong>{' '}
            {latest.title}
            {extraCount > 0 ? ` (+${extraCount})` : ''}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenChangelog}
            className="px-2.5 py-1 text-xs font-bold text-emerald-800 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap"
          >
            Xem
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Đóng thông báo"
            className="p-1 text-emerald-800/70 hover:text-emerald-950 hover:bg-emerald-100 rounded-lg transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

interface ChangelogModalProps {
  open: boolean;
  lastSeenVersion: string | null;
  onClose: () => void;
}

export function ChangelogModal({
  open,
  lastSeenVersion,
  onClose,
}: ChangelogModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="changelog-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[80vh] bg-white border border-slate-200 rounded-2xl shadow-xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <h2
            id="changelog-title"
            className="text-base font-extrabold text-slate-900"
          >
            Có gì mới · v{LATEST_VERSION}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 divide-y divide-slate-200">
          {CHANGELOG_RELEASES.map((release, idx) => {
            const isNew = lastSeenVersion
              ? isVersionNewer(release.version, lastSeenVersion)
              : idx === 0;

            return (
              <section
                key={release.version}
                className="py-3.5 first:pt-0 last:pb-0 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-bold text-slate-900">
                    v{release.version} · {release.title}
                  </span>
                  {isNew && (
                    <span className="font-bold text-emerald-700 shrink-0">
                      Mới
                    </span>
                  )}
                </div>

                <ul className="space-y-1 pl-4 list-disc text-xs text-slate-600 leading-relaxed">
                  {release.highlights.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl"
          >
            Đã hiểu
          </button>
        </div>
      </div>
    </div>
  );
}
