import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ADMIN_EMAIL_HINTS } from '../lib/telemetry';

interface AllowedMemberRow {
  email: string;
  note: string;
  addedBy: string;
  createdAtMs: number;
}

interface AdminMembersResponse {
  admins: string[];
  members: AllowedMemberRow[];
}

const EMAIL_PATTERN = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

function formatDate(ms: number): string {
  if (!ms) return '—';
  try {
    return new Date(ms).toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
}

export function AdminMembersPanel() {
  const [admins, setAdmins] = useState<string[]>([...ADMIN_EMAIL_HINTS]);
  const [members, setMembers] = useState<AllowedMemberRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [emailInput, setEmailInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmRemoveEmail, setConfirmRemoveEmail] = useState<string | null>(
    null
  );
  const [removingEmail, setRemovingEmail] = useState<string | null>(null);

  const loadMembers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<AdminMembersResponse>('/api/admin/members');
      if (Array.isArray(data.admins) && data.admins.length > 0) {
        setAdmins(data.admins);
      }
      setMembers(data.members || []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Không thể tải danh sách thành viên lúc này.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  const handleAddMembers = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);

    const rawEntries = emailInput
      .split(/[\s,;]+/)
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean);

    if (rawEntries.length === 0) {
      setError('Vui lòng nhập ít nhất một địa chỉ email Google.');
      return;
    }

    const uniqueEmails = Array.from(new Set(rawEntries)).slice(0, 25);
    const invalid = uniqueEmails.filter(
      (email) => email.length < 5 || email.length > 128 || !EMAIL_PATTERN.test(email)
    );
    if (invalid.length > 0) {
      setError(`Email không hợp lệ: ${invalid.slice(0, 3).join(', ')}`);
      return;
    }

    setSubmitting(true);
    try {
      const data = await apiRequest<{
        ok: true;
        addedCount: number;
        members: AllowedMemberRow[];
      }>('/api/admin/members', {
        method: 'POST',
        body: JSON.stringify({
          emails: uniqueEmails,
          note: noteInput.trim().slice(0, 80),
        }),
      });
      setMembers(data.members || []);
      setEmailInput('');
      setNoteInput('');
      setStatusMsg(
        data.addedCount > 0
          ? `Đã cấp quyền đăng nhập cho ${data.addedCount} thành viên (lưu ngay vào SQLite).`
          : 'Email này đã là quản trị viên mặc định.'
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Không thể thêm thành viên lúc này. Vui lòng thử lại.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveMember = async (email: string) => {
    setRemovingEmail(email);
    setError(null);
    setStatusMsg(null);
    try {
      const data = await apiRequest<{ ok: true; members: AllowedMemberRow[] }>(
        `/api/admin/members/${encodeURIComponent(email)}`,
        { method: 'DELETE' }
      );
      setMembers(data.members || []);
      setConfirmRemoveEmail(null);
      setStatusMsg(
        `Đã thu hồi quyền và đăng xuất ngay lập tức tài khoản ${email}.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `Không thể thu hồi quyền của ${email}.`
      );
    } finally {
      setRemovingEmail(null);
    }
  };

  const filteredMembers = searchQuery.trim()
    ? members.filter((m) => {
        const q = searchQuery.trim().toLowerCase();
        return m.email.includes(q) || m.note.toLowerCase().includes(q);
      })
    : members;

  return (
    <div className="space-y-5">
      <section className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <p className="text-sm font-bold text-emerald-950 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
            Quản trị viên mặc định (luôn có quyền truy cập)
          </p>
          <p className="text-xs font-mono text-emerald-900">
            {admins.join(' · ')}
          </p>
        </div>
        <button
          type="button"
          onClick={loadMembers}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-emerald-900 bg-white border border-emerald-300 hover:bg-emerald-100/50 rounded-xl disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Tải lại
        </button>
      </section>

      {error && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 text-red-900 rounded-xl px-4 py-3 text-xs sm:text-sm font-medium"
        >
          {error}
        </div>
      )}

      {statusMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-4 py-3 text-xs sm:text-sm font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          {statusMsg}
        </div>
      )}

      <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div>
          <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Plus className="w-4 h-4 text-emerald-600" />
            Cấp quyền đăng nhập cho thành viên mới
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Chỉ những email Google có trong danh sách dưới đây mới vào được ứng
            dụng. Khi thu hồi, phiên đăng nhập của người đó sẽ bị khóa ngay lập
            tức.
          </p>
        </div>

        <form
          onSubmit={handleAddMembers}
          className="grid grid-cols-1 sm:grid-cols-12 gap-3"
        >
          <div className="sm:col-span-6">
            <label
              htmlFor="allowlist-email"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Email Google thành viên *
            </label>
            <input
              id="allowlist-email"
              type="text"
              required
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="ten@gmail.com (hoặc nhiều email cách bằng dấu phẩy)"
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="sm:col-span-4">
            <label
              htmlFor="allowlist-note"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Tên / Ghi chú (tuỳ chọn)
            </label>
            <input
              id="allowlist-note"
              type="text"
              maxLength={80}
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="VD: Minh - Nhóm A"
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="sm:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={submitting || !emailInput.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors disabled:opacity-50"
            >
              <Plus className="w-4 h-4 shrink-0" />
              {submitting ? 'Đang lưu...' : 'Thêm'}
            </button>
          </div>
        </form>
      </section>

      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Users className="w-4 h-4 text-sky-600" />
            Danh sách thành viên được phép ({members.length})
          </h2>

          {members.length > 3 && (
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm email hoặc ghi chú..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          )}
        </div>

        {loading ? (
          <div className="px-5 py-8 text-center text-xs text-slate-500">
            Đang tải danh sách thành viên...
          </div>
        ) : filteredMembers.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-slate-500">
            {members.length === 0
              ? 'Chưa có thành viên nào ngoài quản trị viên. Hãy thêm email ở biểu mẫu phía trên.'
              : 'Không tìm thấy thành viên khớp với từ khóa.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredMembers.map((member) => {
              const isConfirming = confirmRemoveEmail === member.email;
              const isRemoving = removingEmail === member.email;
              return (
                <div
                  key={member.email}
                  className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-mono font-semibold text-slate-900 break-all">
                      {member.email}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {member.note ? `${member.note} · ` : ''}
                      Thêm ngày {formatDate(member.createdAtMs)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isConfirming ? (
                      <>
                        <button
                          type="button"
                          disabled={isRemoving}
                          onClick={() => handleRemoveMember(member.email)}
                          className="px-3 py-1.5 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-50"
                        >
                          {isRemoving ? 'Đang xóa...' : 'Xác nhận thu hồi'}
                        </button>
                        <button
                          type="button"
                          disabled={isRemoving}
                          onClick={() => setConfirmRemoveEmail(null)}
                          className="px-3 py-1.5 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
                        >
                          Hủy
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveEmail(member.email)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-red-700 bg-slate-100 hover:bg-red-50 rounded-lg transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Thu hồi
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
