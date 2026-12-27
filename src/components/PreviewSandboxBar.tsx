import { Eye } from 'lucide-react';
import { useLearning } from '../context/LearningContext';
import type { PreviewRole } from '../lib/api';

const PREVIEW_ROLES: { id: PreviewRole; label: string }[] = [
  { id: 'admin', label: 'Admin' },
  { id: 'member', label: 'Học viên' },
  { id: 'denied', label: 'Chưa duyệt' },
  { id: 'signed_out', label: 'Màn hình khóa' },
];

export function PreviewSandboxBar() {
  const { previewMode, previewRole, switchPreviewRole } = useLearning();

  if (!previewMode) return null;

  return (
    <div
      role="region"
      aria-label="Chế độ xem trước Preview Sandbox"
      className="bg-slate-900 text-slate-100 border-b border-slate-800 px-4 py-1.5 text-xs"
    >
      <div className="max-w-[1040px] mx-auto flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1 font-bold text-amber-300 bg-amber-500/15 border border-amber-400/30 px-2 py-0.5 rounded-md shrink-0">
            <Eye className="w-3.5 h-3.5" />
            PREVIEW (AI Studio / Dev)
          </span>
          <span className="text-slate-300 hidden sm:inline truncate">
            Dữ liệu thử nghiệm tách biệt (data/preview.db) · Không ảnh hưởng bản Mac mini M4
          </span>
        </div>

        <div className="flex items-center gap-1 flex-wrap">
          {PREVIEW_ROLES.map((item) => {
            const active = previewRole === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => void switchPreviewRole(item.id)}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
