import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { useLearning } from '../context/LearningContext';
import { apiRequest } from '../lib/api';
import { AdminMembersPanel } from './AdminMembersPanel';

interface TelemetryErrorRecord {
  id: string;
  ts: number;
  source: 'tts' | 'pronunciation' | 'client';
  message: string;
  context?: string;
}

interface DailyBucket {
  day: string;
  sessions: number;
  lessonsCompleted: number;
  ttsTotal: number;
  ttsApiCalls: number;
  ttsFallbackCalls?: number;
  pronLocal: number;
  pronCache: number;
  pronDeep: number;
  pronRateLimits?: number;
  errors: number;
}

interface ApiServiceUsageRow {
  id: string;
  label: string;
  endpoint: string;
  status: 'active' | 'offline' | 'unconfigured';
  callsToday: number;
  callsTotal: number;
  savedCount: number;
  avgLatencyMs: number;
  errors: number;
}

interface AdminTelemetrySnapshot {
  generatedAt: number;
  uptimeSeconds: number;
  trackingSince: number;
  activeSessions24h: number;
  sqlite?: {
    usersCount: number;
    allowedCount: number;
    activeSessionsCount: number;
    fileSizeBytes: number;
  };
  health: {
    totalApiCalls: number;
    totalServerErrors: number;
    clientErrors: number;
    serverErrorRate: number;
    avgTtsApiMs: number;
    avgPronDeepMs: number;
  };
  apiUsage?: {
    today: {
      localTtsCalls: number;
      localWhisperCalls: number;
      totalLocalAiCalls: number;
      ttsTotal: number;
    };
    totals: {
      localTtsCalls: number;
      localWhisperCalls: number;
      totalLocalAiCalls: number;
      totalServerRequests: number;
    };
    services: ApiServiceUsageRow[];
  };
  tts: {
    total: number;
    memHits: number;
    diskHits: number;
    apiCalls: number;
    fallbackCalls?: number;
    rateLimits?: number;
    errors: number;
    cacheHitRate: number;
    diskFileCount: number;
  };
  pronunciation: {
    total: number;
    local: number;
    cache: number;
    deep: number;
    quotaHits: number;
    rateLimits?: number;
    errors: number;
    savingsRate: number;
    patternCacheSize: number;
  };
  engagement: {
    lessonsCompleted: number;
    practiceActivities: number;
    friendActions: number;
    levels: { A0: number; A1: number; A2: number };
    sections: { learn: number; reading: number; grammar: number; groups: number };
  };
  dailySeries: DailyBucket[];
  recentErrors: TelemetryErrorRecord[];
  alerts: Array<{ severity: 'warn' | 'info'; message: string }>;
}

interface AdminTelemetryViewProps {
  onBack: () => void;
}

function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}g ${m}p`;
  if (m > 0) return `${m}p ${s}s`;
  return `${s}s`;
}

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      day: '2-digit',
      month: '2-digit',
    });
  } catch {
    return '';
  }
}

export function AdminTelemetryView({ onBack }: AdminTelemetryViewProps) {
  const { user } = useLearning();
  const [activeTab, setActiveTab] = useState<'members' | 'telemetry'>('members');
  const [data, setData] = useState<AdminTelemetrySnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);

  const fetchSnapshot = useCallback(async () => {
    if (!user) {
      setError('Vui lòng đăng nhập bằng tài khoản quản trị.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const json = await apiRequest<AdminTelemetrySnapshot>('/api/admin/telemetry');
      setData(json);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Không thể tải dữ liệu hệ thống từ máy chủ.'
      );
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void fetchSnapshot();
  }, [fetchSnapshot]);

  const handleClearErrors = async () => {
    if (!user) return;
    setClearing(true);
    try {
      await apiRequest('/api/admin/telemetry/clear-errors', { method: 'POST' });
      await fetchSnapshot();
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="max-w-[960px] mx-auto px-5 sm:px-8 py-6 sm:py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl"
          >
            <ArrowLeft className="w-4 h-4" />
            Về app
          </button>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
              Quản trị hệ thống (Admin)
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Quản lý thành viên nội bộ (SQLite) và theo dõi dịch vụ AI local
              trên Mac mini
            </p>
          </div>
        </div>

        {activeTab === 'telemetry' && (
          <button
            type="button"
            onClick={fetchSnapshot}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Làm mới
          </button>
        )}
      </div>

      {/* Admin section tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('members')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-bold rounded-xl transition-colors ${
            activeTab === 'members'
              ? 'bg-emerald-600 text-white'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Users className="w-4 h-4" />
          Thành viên được phép
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('telemetry')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-bold rounded-xl transition-colors ${
            activeTab === 'telemetry'
              ? 'bg-emerald-600 text-white'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Activity className="w-4 h-4" />
          Hệ thống & AI Local
        </button>
      </div>

      {activeTab === 'members' ? (
        <AdminMembersPanel />
      ) : (
        <>
          {error && (
            <div
              role="alert"
              className="bg-red-50 border border-red-200 text-red-900 rounded-2xl p-5 text-sm font-medium"
            >
              {error}
            </div>
          )}

          {data && (
            <>
              {/* Alerts Strip */}
              {data.alerts.length > 0 ? (
                <div className="space-y-2">
                  {data.alerts.map((a, idx) => (
                    <div
                      key={idx}
                      className={`rounded-xl px-4 py-3 border text-sm flex items-center gap-2.5 ${
                        a.severity === 'warn'
                          ? 'bg-amber-50 border-amber-200 text-amber-950 font-semibold'
                          : 'bg-sky-50 border-sky-200 text-sky-950'
                      }`}
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{a.message}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-4 py-3 text-sm font-semibold flex items-center justify-between gap-4 flex-wrap">
                  <span className="inline-flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    Hệ thống tự vận hành ổn định (0đ chi phí cloud)
                  </span>
                  <span className="text-xs font-mono text-emerald-800">
                    Uptime: {formatDuration(data.uptimeSeconds)} · Cập nhật{' '}
                    {formatTime(data.generatedAt)}
                  </span>
                </div>
              )}

              {/* 4 Top-Level KPI Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <p className="text-xs text-slate-500">AI Local hôm nay (0đ)</p>
                  <p className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 mt-1">
                    {data.apiUsage?.today.totalLocalAiCalls ?? 0}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Tổng cộng: {data.apiUsage?.totals.totalLocalAiCalls ?? 0} lượt
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <p className="text-xs text-slate-500">Cache phát âm TTS</p>
                  <p className="text-2xl font-extrabold font-mono tabular-nums text-emerald-700 mt-1">
                    {data.tts.cacheHitRate}%
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {data.tts.diskFileCount} file WAV lưu trên ổ cứng
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <p className="text-xs text-slate-500">SQLite & Phiên (24h)</p>
                  <p className="text-2xl font-extrabold font-mono tabular-nums text-sky-700 mt-1">
                    {data.sqlite?.usersCount ?? 0} học viên
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {data.sqlite?.activeSessionsCount ?? 0} phiên đang mở ·{' '}
                    {Math.max(
                      1,
                      Math.round((data.sqlite?.fileSizeBytes ?? 0) / 1024)
                    )}{' '}
                    KB
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <p className="text-xs text-slate-500">Tỷ lệ lỗi máy chủ</p>
                  <p
                    className={`text-2xl font-extrabold font-mono tabular-nums mt-1 ${
                      data.health.serverErrorRate >= 5
                        ? 'text-red-600'
                        : 'text-slate-900'
                    }`}
                  >
                    {data.health.serverErrorRate}%
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {data.health.totalServerErrors} server ·{' '}
                    {data.health.clientErrors} client
                  </p>
                </div>
              </div>

              {/* Local Services Health Table */}
              {data.apiUsage && (
                <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 overflow-x-auto">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                      <Activity className="w-4 h-4 text-sky-600" />
                      Trạng thái dịch vụ nội bộ (Mac mini M4)
                    </h2>
                    <span className="text-xs font-mono text-slate-600">
                      Tổng request server:{' '}
                      <strong className="text-slate-900">
                        {data.apiUsage.totals.totalServerRequests}
                      </strong>
                    </span>
                  </div>

                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pr-3 font-semibold">Dịch vụ</th>
                        <th className="py-2 px-2 font-semibold">Trạng thái</th>
                        <th className="py-2 px-2 font-semibold text-right">
                          Hôm nay
                        </th>
                        <th className="py-2 px-2 font-semibold text-right">
                          Tổng gọi
                        </th>
                        <th className="py-2 px-2 font-semibold text-right">
                          Cache / KB
                        </th>
                        <th className="py-2 px-2 font-semibold text-right">
                          Độ trễ TB
                        </th>
                        <th className="py-2 pl-2 font-semibold text-right">
                          Lỗi
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.apiUsage.services.map((svc) => (
                        <tr key={svc.id}>
                          <td className="py-2.5 pr-3">
                            <p className="font-semibold text-slate-900">
                              {svc.label}
                            </p>
                            <p className="text-[11px] font-mono text-slate-400">
                              {svc.endpoint}
                            </p>
                          </td>
                          <td className="py-2.5 px-2 whitespace-nowrap">
                            {svc.status === 'active' && (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                Hoạt động
                              </span>
                            )}
                            {svc.status === 'offline' && (
                              <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                Chưa bật / Offline
                              </span>
                            )}
                            {svc.status === 'unconfigured' && (
                              <span className="inline-flex items-center gap-1 text-slate-500 font-semibold">
                                <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                                Dự phòng trình duyệt
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono font-bold tabular-nums text-slate-900">
                            {svc.callsToday}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700">
                            {svc.callsTotal}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono font-semibold tabular-nums text-emerald-700">
                            {svc.savedCount}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-600">
                            {svc.avgLatencyMs > 0 ? `${svc.avgLatencyMs} ms` : '—'}
                          </td>
                          <td
                            className={`py-2.5 pl-2 text-right font-mono font-bold tabular-nums ${
                              svc.errors > 0 ? 'text-red-600' : 'text-slate-400'
                            }`}
                          >
                            {svc.errors}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              )}

              {/* Usage by Level & 7-day table */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                <section className="md:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                  <h2 className="text-sm font-extrabold text-slate-900">
                    Mức độ sử dụng theo Level & Mục
                  </h2>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    {(['A0', 'A1', 'A2'] as const).map((lv) => (
                      <div
                        key={lv}
                        className="bg-slate-50 border border-slate-200 rounded-xl py-2.5"
                      >
                        <p className="text-xs font-bold text-slate-500">
                          Level {lv}
                        </p>
                        <p className="text-lg font-extrabold font-mono tabular-nums text-slate-900 mt-0.5">
                          {data.engagement.levels[lv]}
                        </p>
                      </div>
                    ))}
                  </div>
                  <dl className="divide-y divide-slate-100 text-xs pt-1">
                    <div className="py-1.5 flex justify-between">
                      <dt className="text-slate-600">Lượt mở Học / Luyện đọc</dt>
                      <dd className="font-mono font-bold tabular-nums">
                        {data.engagement.sections.learn} /{' '}
                        {data.engagement.sections.reading}
                      </dd>
                    </div>
                    <div className="py-1.5 flex justify-between">
                      <dt className="text-slate-600">
                        Lượt mở Ngữ pháp / Bạn bè
                      </dt>
                      <dd className="font-mono font-bold tabular-nums">
                        {data.engagement.sections.grammar} /{' '}
                        {data.engagement.sections.groups}
                      </dd>
                    </div>
                    <div className="py-1.5 flex justify-between">
                      <dt className="text-slate-600">
                        Bài hoàn thành / Luyện XP
                      </dt>
                      <dd className="font-mono font-bold tabular-nums">
                        {data.engagement.lessonsCompleted} /{' '}
                        {data.engagement.practiceActivities}
                      </dd>
                    </div>
                  </dl>
                </section>

                <section className="md:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 space-y-3 overflow-x-auto">
                  <h2 className="text-sm font-extrabold text-slate-900">
                    Hoạt động 7 ngày gần nhất
                  </h2>
                  {data.dailySeries.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Chưa có dữ liệu ngày nào.
                    </p>
                  ) : (
                    <table className="w-full text-xs text-left">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 pr-3 font-semibold">Ngày</th>
                          <th className="py-2 px-2 font-semibold text-right">
                            Phiên
                          </th>
                          <th className="py-2 px-2 font-semibold text-right">
                            Bài
                          </th>
                          <th className="py-2 px-2 font-semibold text-right">
                            Kokoro TTS
                          </th>
                          <th className="py-2 px-2 font-semibold text-right">
                            Đọc (0đ/Whisper)
                          </th>
                          <th className="py-2 pl-2 font-semibold text-right">
                            Lỗi
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                        {data.dailySeries.map((d) => (
                          <tr key={d.day}>
                            <td className="py-2 pr-3 text-slate-700">{d.day}</td>
                            <td className="py-2 px-2 text-right">{d.sessions}</td>
                            <td className="py-2 px-2 text-right">
                              {d.lessonsCompleted}
                            </td>
                            <td className="py-2 px-2 text-right">
                              {d.ttsApiCalls}
                            </td>
                            <td className="py-2 px-2 text-right">
                              {d.pronLocal + d.pronCache}/{d.pronDeep}
                            </td>
                            <td
                              className={`py-2 pl-2 text-right font-bold ${
                                d.errors > 0 ? 'text-red-600' : 'text-slate-400'
                              }`}
                            >
                              {d.errors}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </section>
              </div>

              {/* Recent Error Log */}
              <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-sm font-extrabold text-slate-900">
                      Nhật ký lỗi gần đây ({data.recentErrors.length})
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Tự động ghi nhận lỗi TTS, Whisper và lỗi trình duyệt
                    </p>
                  </div>
                  {data.recentErrors.length > 0 && (
                    <button
                      type="button"
                      disabled={clearing}
                      onClick={handleClearErrors}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-red-700 bg-slate-100 hover:bg-red-50 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Xóa nhật ký
                    </button>
                  )}
                </div>

                {data.recentErrors.length === 0 ? (
                  <div className="px-5 py-6 text-xs text-slate-500 text-center">
                    Chưa ghi nhận lỗi nào.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                    {data.recentErrors.map((err) => (
                      <div
                        key={err.id}
                        className="px-5 py-3 flex flex-wrap items-start justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="font-bold text-slate-900">
                            [{err.source.toUpperCase()}]
                            {err.context ? ` · ${err.context}` : ''}
                          </p>
                          <p className="text-slate-700 break-words">
                            {err.message}
                          </p>
                        </div>
                        <span className="font-mono text-slate-400 whitespace-nowrap shrink-0">
                          {formatTime(err.ts)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
