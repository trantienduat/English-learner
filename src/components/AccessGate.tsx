import { useState } from 'react';
import { Lock, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { useLearning } from '../context/LearningContext';

function GoogleMark() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="w-5 h-5 shrink-0"
    >
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.3A7.2 7.2 0 0 1 4.9 12c0-.8.14-1.57.38-2.3V6.6H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.4l4-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.6l4 3.1c.95-2.84 3.6-4.95 6.72-4.95Z"
      />
    </svg>
  );
}

export function AccessGate() {
  const {
    user,
    oauthConfigured,
    previewMode,
    switchPreviewRole,
    accessStatus,
    authError,
    handleGoogleSignIn,
    handleSignOut,
    recheckAccess,
  } = useLearning();
  const [signingIn, setSigningIn] = useState(false);
  const [rechecking, setRechecking] = useState(false);

  const onSignIn = async () => {
    setSigningIn(true);
    try {
      await handleGoogleSignIn();
    } finally {
      setSigningIn(false);
    }
  };

  const onRecheck = async () => {
    setRechecking(true);
    try {
      await recheckAccess();
    } finally {
      setRechecking(false);
    }
  };

  if (accessStatus === 'checking') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl px-8 py-10 max-w-md w-full text-center shadow-xs space-y-3">
          <div className="w-10 h-10 mx-auto rounded-full border-2 border-slate-200 border-t-emerald-600 animate-spin" />
          <p className="text-sm font-semibold text-slate-700">
            Đang kiểm tra quyền truy cập...
          </p>
        </div>
      </div>
    );
  }

  if (accessStatus === 'denied') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-7 sm:p-8 max-w-md w-full shadow-xs space-y-6">
          <div className="flex items-center justify-between">
            <span className="text-lg font-extrabold tracking-tight text-emerald-600">
              LingoStep
            </span>
            <span className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
              Nội bộ
            </span>
          </div>

          <div className="space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center">
              <ShieldAlert className="w-6 h-6 text-amber-600" />
            </div>
            <h1 className="text-xl font-extrabold text-slate-900">
              Tài khoản chưa được cấp quyền truy cập
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Ứng dụng này chỉ dành cho các thành viên nội bộ được phê duyệt.
              Tài khoản của bạn hiện chưa nằm trong danh sách được phép sử dụng.
            </p>
          </div>

          {user?.email && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-600">
              <p className="text-slate-500">Tài khoản đang đăng nhập</p>
              <p className="font-mono font-semibold text-slate-900 mt-0.5 break-all">
                {user.email}
              </p>
            </div>
          )}

          <div
            role="alert"
            className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3.5 text-sm text-amber-950 font-medium"
          >
            Vui lòng liên hệ quản trị viên (Admin) để thêm email của bạn vào
            danh sách thành viên được phép đăng nhập.
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              type="button"
              onClick={onRecheck}
              disabled={rechecking}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition-colors disabled:opacity-50"
            >
              <RefreshCw
                className={`w-4 h-4 ${rechecking ? 'animate-spin' : ''}`}
              />
              Kiểm tra lại
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-xl transition-colors"
            >
              <LogOut className="w-4 h-4" />
              Đổi tài khoản
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="bg-white border border-slate-200 rounded-2xl p-7 sm:p-9 max-w-md w-full shadow-xs space-y-6">
        <div className="flex items-center justify-between">
          <span className="text-xl font-extrabold tracking-tight text-emerald-600">
            LingoStep
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-lg">
            <Lock className="w-3.5 h-3.5" />
            Chỉ dành cho thành viên
          </span>
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-extrabold text-slate-900">
            Đăng nhập thành viên
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Không gian học tiếng Anh nội bộ. Vui lòng đăng nhập bằng tài khoản
            Google đã được quản trị viên cấp quyền để vào học.
          </p>
        </div>

        {previewMode ? (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-950 rounded-xl px-4 py-3 text-xs leading-relaxed">
            Đang ở chế độ <strong>Preview Sandbox (AI Studio / Dev)</strong>. Bạn
            có thể vào thẳng app bằng vai trò thử nghiệm mà không cần Google OAuth.
          </div>
        ) : (
          !oauthConfigured && (
            <div
              role="alert"
              className="bg-amber-50 border border-amber-200 text-amber-950 rounded-xl px-4 py-3 text-xs leading-relaxed"
            >
              Máy chủ chưa cấu hình{' '}
              <code className="font-mono font-semibold">GOOGLE_CLIENT_ID</code> và{' '}
              <code className="font-mono font-semibold">GOOGLE_CLIENT_SECRET</code>.
              Quản trị viên vui lòng thiết lập trong biến môi trường để bật đăng
              nhập Google.
            </div>
          )
        )}

        {previewMode && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => void switchPreviewRole('admin')}
              className="px-4 py-2.5 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors cursor-pointer"
            >
              Vào nhanh Preview (Admin)
            </button>
            <button
              type="button"
              onClick={() => void switchPreviewRole('member')}
              className="px-4 py-2.5 text-sm font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition-colors cursor-pointer"
            >
              Vào nhanh Preview (Học viên)
            </button>
          </div>
        )}

        {authError && (
          <div
            role="alert"
            className="bg-red-50 border border-red-200 text-red-900 rounded-xl px-4 py-3 text-xs font-medium"
          >
            {authError}
          </div>
        )}

        <button
          type="button"
          onClick={onSignIn}
          disabled={signingIn || !oauthConfigured}
          className="w-full inline-flex items-center justify-center gap-3 px-5 py-3 text-sm font-bold text-slate-900 bg-white hover:bg-slate-50 border border-slate-300 rounded-xl shadow-xs transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
        >
          <GoogleMark />
          <span>
            {signingIn ? 'Đang mở cửa sổ đăng nhập...' : 'Đăng nhập bằng Google'}
          </span>
        </button>

        <p className="text-xs text-slate-500 text-center leading-relaxed pt-1 border-t border-slate-100">
          Chưa có quyền truy cập? Hãy liên hệ quản trị viên (Admin) để được thêm
          vào danh sách thành viên.
        </p>
      </div>
    </div>
  );
}
