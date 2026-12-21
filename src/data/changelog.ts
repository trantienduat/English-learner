export interface ChangelogRelease {
  version: string;
  date: string;
  title: string;
  highlights: string[];
}

export const CHANGELOG_STORAGE_KEY = 'lingostep_last_seen_version_v1';

export const CHANGELOG_RELEASES: ChangelogRelease[] = [
  {
    version: '1.4.0',
    date: 'Hôm nay',
    title: 'Đọc lại & chấm điểm phát âm',
    highlights: [
      'Thu âm đọc lại và chấm điểm 0–100 ngay trong Bài học & Luyện đọc.',
      'Tô màu từng từ đúng/gần đúng, nghe lại giọng mình và nhận mẹo sửa ngắn.',
      'Tự động chấm nhanh 0đ ngay trên máy, cache mẫu lỗi & âm thanh mẫu.',
    ],
  },
  {
    version: '1.3.0',
    date: 'Gần đây',
    title: 'Giọng đọc Mỹ chuẩn',
    highlights: [
      'Phát âm tiếng Anh Mỹ chuẩn rõ ràng trên mọi trình duyệt.',
      'Hỗ trợ Nghe chậm giữ nguyên âm sắc tự nhiên.',
    ],
  },
  {
    version: '1.2.0',
    date: 'Trước đó',
    title: 'Chia 3 Level A0–A2 & Kết bạn',
    highlights: [
      'Chia lộ trình theo Level A0, A1, A2 ở Học, Luyện đọc và Ngữ pháp.',
      'Thêm Kết bạn (Add Fr) bằng mã riêng & nút Đăng nhập Google.',
    ],
  },
  {
    version: '1.1.0',
    date: 'Trước đó',
    title: 'Nhóm thi đua & Ngữ pháp gọn',
    highlights: [
      'Tối giản 4 mục chính và thêm Nhóm bạn thi đua XP mỗi tuần.',
      'Thêm truyện ngắn hội thoại và ngữ pháp 1 công thức dễ nhớ.',
    ],
  },
];

export const LATEST_VERSION = CHANGELOG_RELEASES[0].version;

function parseSemver(v: string): [number, number, number] {
  const parts = v.split('.').map((n) => Number.parseInt(n, 10) || 0);
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

export function isVersionNewer(candidate: string, baseline: string): boolean {
  const a = parseSemver(candidate);
  const b = parseSemver(baseline);
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

export function getLastSeenVersion(): string | null {
  try {
    return window.localStorage.getItem(CHANGELOG_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function markVersionSeen(version = LATEST_VERSION): void {
  try {
    window.localStorage.setItem(CHANGELOG_STORAGE_KEY, version);
  } catch {
    // Ignore storage errors
  }
}

export function getUnseenReleases(lastSeen: string | null): ChangelogRelease[] {
  if (!lastSeen) {
    return [CHANGELOG_RELEASES[0]];
  }
  return CHANGELOG_RELEASES.filter((r) => isVersionNewer(r.version, lastSeen));
}
