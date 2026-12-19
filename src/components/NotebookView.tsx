import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Plus,
  Search,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { CATEGORY_LABELS, type TopicCategory } from '../data/curriculum';
import {
  useLearning,
  type SavedWordEntry,
} from '../context/LearningContext';
import { speakEnglish } from '../lib/speech';

const MASTERY_LABELS: Record<number, { label: string; textClass: string }> = {
  0: { label: 'Mới lưu', textClass: 'text-slate-600' },
  1: { label: 'Đang học', textClass: 'text-amber-700' },
  2: { label: 'Khá nhớ', textClass: 'text-sky-700' },
  3: { label: 'Thành thạo', textClass: 'text-emerald-700' },
};

const CATEGORY_OPTIONS: TopicCategory[] = [
  'custom',
  'greetings',
  'numbers',
  'family',
  'food',
  'travel',
  'daily',
];

export function NotebookView() {
  const {
    user,
    isSyncing,
    profile,
    savedWords,
    handleGoogleSignIn,
    addCustomWord,
    updateSavedWord,
    cycleWordMastery,
    deleteSavedWord,
  } = useLearning();

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | TopicCategory>(
    'all'
  );
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Form state enforcing blueprint maxLengths verbatim:
  // term <= 80, ipa <= 80, meaning <= 160, example <= 240
  const [term, setTerm] = useState('');
  const [ipa, setIpa] = useState('');
  const [meaning, setMeaning] = useState('');
  const [example, setExample] = useState('');
  const [category, setCategory] = useState<TopicCategory>('custom');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const filteredWords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return savedWords.filter((w) => {
      const matchesCat =
        categoryFilter === 'all' || w.category === categoryFilter;
      const matchesQuery =
        !q ||
        w.term.toLowerCase().includes(q) ||
        w.meaning.toLowerCase().includes(q) ||
        w.example.toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });
  }, [savedWords, searchQuery, categoryFilter]);

  const resetForm = () => {
    setTerm('');
    setIpa('');
    setMeaning('');
    setExample('');
    setCategory('custom');
    setEditingId(null);
    setFormError(null);
    setShowForm(false);
  };

  const handleOpenAdd = () => {
    resetForm();
    setShowForm(true);
  };

  const handleStartEdit = (entry: SavedWordEntry) => {
    setEditingId(entry.id);
    setTerm(entry.term);
    setIpa(entry.ipa);
    setMeaning(entry.meaning);
    setExample(entry.example);
    setCategory(entry.category);
    setFormError(null);
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTerm = term.trim();
    const cleanMeaning = meaning.trim();

    if (!cleanTerm) {
      setFormError('Vui lòng nhập từ hoặc cụm từ tiếng Anh.');
      return;
    }
    if (!cleanMeaning) {
      setFormError('Vui lòng nhập nghĩa tiếng Việt.');
      return;
    }
    if (cleanTerm.length > 80 || cleanMeaning.length > 160) {
      setFormError('Độ dài vượt quá giới hạn cho phép.');
      return;
    }

    setFormError(null);
    setIsSubmitting(true);
    try {
      const payload = {
        term: cleanTerm.slice(0, 80),
        ipa: ipa.trim().slice(0, 80),
        meaning: cleanMeaning.slice(0, 160),
        example: example.trim().slice(0, 240),
        category,
      };
      if (editingId) {
        await updateSavedWord(editingId, payload);
      } else {
        await addCustomWord(payload);
      }
      resetForm();
    } finally {
      setIsSubmitting(false);
    }
  };

  const masteredSavedCount = savedWords.filter(
    (w) => w.masteryLevel === 3
  ).length;

  return (
    <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-8 sm:py-10 space-y-8">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">
            Sổ tay từ vựng cá nhân
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Lưu lại những từ mới bạn gặp trong bài học hoặc ngoài đời sống để ôn
            tập và nghe phát âm bất cứ lúc nào.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenAdd}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-xl transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Thêm từ mới
        </button>
      </div>

      {/* Sync Notice for Guest Users */}
      {!user && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-slate-900">
              Sổ tay hiện đang lưu trên trình duyệt này
            </p>
            <p className="text-xs text-slate-600">
              Đăng nhập bằng Google để đồng bộ toàn bộ từ vựng đã lưu lên đám
              mây và học tiếp trên điện thoại hoặc máy tính khác.
            </p>
          </div>
          <button
            type="button"
            onClick={handleGoogleSignIn}
            className="px-4 py-2 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Đăng nhập Google
          </button>
        </div>
      )}

      {/* Inline Add / Edit Form */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-sky-200 rounded-2xl p-6 sm:p-8 space-y-5"
        >
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-lg font-bold text-slate-900">
              {editingId ? 'Chỉnh sửa thẻ từ vựng' : 'Thêm từ mới vào sổ tay'}
            </h2>
            <button
              type="button"
              onClick={resetForm}
              aria-label="Đóng biểu mẫu"
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {formError && (
            <p role="alert" className="text-sm text-red-600 font-medium">
              {formError}
            </p>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <label
                  htmlFor="word-term"
                  className="font-semibold text-slate-700"
                >
                  Từ / Cụm từ tiếng Anh *
                </label>
                <span className="text-slate-400 font-mono tabular-nums">
                  {term.length}/80
                </span>
              </div>
              <input
                id="word-term"
                type="text"
                maxLength={80}
                required
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                placeholder="Ví dụ: Coffee shop"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <label
                  htmlFor="word-ipa"
                  className="font-semibold text-slate-700"
                >
                  Phiên âm IPA (không bắt buộc)
                </label>
                <span className="text-slate-400 font-mono tabular-nums">
                  {ipa.length}/80
                </span>
              </div>
              <input
                id="word-ipa"
                type="text"
                maxLength={80}
                value={ipa}
                onChange={(e) => setIpa(e.target.value)}
                placeholder="Ví dụ: /ˈkɔː.fi ʃɑːp/"
                className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <label
                  htmlFor="word-meaning"
                  className="font-semibold text-slate-700"
                >
                  Nghĩa tiếng Việt *
                </label>
                <span className="text-slate-400 font-mono tabular-nums">
                  {meaning.length}/160
                </span>
              </div>
              <input
                id="word-meaning"
                type="text"
                maxLength={160}
                required
                value={meaning}
                onChange={(e) => setMeaning(e.target.value)}
                placeholder="Ví dụ: Quán cà phê"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="word-category"
                className="block text-xs font-semibold text-slate-700"
              >
                Chủ đề
              </label>
              <select
                id="word-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as TopicCategory)}
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              >
                {CATEGORY_OPTIONS.map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <label
                htmlFor="word-example"
                className="font-semibold text-slate-700"
              >
                Câu ví dụ (không bắt buộc)
              </label>
              <span className="text-slate-400 font-mono tabular-nums">
                {example.length}/240
              </span>
            </div>
            <input
              id="word-example"
              type="text"
              maxLength={240}
              value={example}
              onChange={(e) => setExample(e.target.value)}
              placeholder="Ví dụ: Let’s meet at the coffee shop."
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={resetForm}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-xl transition-colors"
            >
              {editingId ? 'Lưu thay đổi' : 'Lưu vào sổ tay'}
            </button>
          </div>
        </form>
      )}

      {/* Search + Category Filter Row */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm từ tiếng Anh hoặc nghĩa tiếng Việt..."
            aria-label="Tìm từ trong sổ tay"
            className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-sky-600"
          />
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-500 font-mono tabular-nums">
          <span>Tổng: {savedWords.length} từ</span>
          <span aria-hidden="true">·</span>
          <span>Thành thạo: {masteredSavedCount}</span>
          {isSyncing && (
            <>
              <span aria-hidden="true">·</span>
              <span>Đang đồng bộ...</span>
            </>
          )}
        </div>
      </div>

      {/* Category Filter Buttons */}
      <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-slate-100 rounded-xl w-fit">
        <button
          type="button"
          onClick={() => setCategoryFilter('all')}
          className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
            categoryFilter === 'all'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Tất cả
        </button>
        {CATEGORY_OPTIONS.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategoryFilter(cat)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              categoryFilter === cat
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {CATEGORY_LABELS[cat]}
          </button>
        ))}
      </div>

      {/* Saved Words List */}
      {filteredWords.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
          <p className="text-base font-semibold text-slate-900">
            {savedWords.length === 0
              ? 'Sổ tay của bạn chưa có từ nào'
              : 'Không tìm thấy từ phù hợp'}
          </p>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            {savedWords.length === 0
              ? 'Bạn có thể nhấn nút "Lưu sổ tay" trong bài học hoặc nhấn "Thêm từ mới" để tự tạo bộ từ vựng của riêng mình.'
              : 'Hãy thử từ khóa tìm kiếm khác hoặc chọn lại mục "Tất cả".'}
          </p>
          {savedWords.length === 0 && (
            <button
              type="button"
              onClick={handleOpenAdd}
              className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-xl transition-colors"
            >
              <Plus className="w-4 h-4" />
              Thêm từ đầu tiên
            </button>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-200">
          {filteredWords.map((word) => {
            const masteryInfo =
              MASTERY_LABELS[word.masteryLevel] || MASTERY_LABELS[0];
            const nextLevel = (word.masteryLevel + 1) % 4;

            return (
              <div
                key={word.id}
                className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="text-lg font-bold text-slate-900">
                      {word.term}
                    </span>
                    {word.ipa && (
                      <span className="text-xs font-mono text-slate-500">
                        {word.ipa}
                      </span>
                    )}
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className="text-xs text-slate-500">
                      {CATEGORY_LABELS[word.category]}
                    </span>
                  </div>
                  <p className="text-sm font-medium text-sky-700">
                    {word.meaning}
                  </p>
                  {word.example && (
                    <p className="text-xs text-slate-600 pt-0.5">
                      Ví dụ: “{word.example}”
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => speakEnglish(word.term, profile.speechRate)}
                    aria-label={`Nghe phát âm ${word.term}`}
                    className="p-2 text-slate-600 hover:text-sky-700 hover:bg-sky-50 rounded-lg transition-colors"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => cycleWordMastery(word.id, nextLevel)}
                    title="Nhấn để cập nhật mức độ thuộc từ"
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap ${masteryInfo.textClass}`}
                  >
                    {word.masteryLevel === 3 && (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    {masteryInfo.label}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleStartEdit(word)}
                    aria-label={`Sửa ${word.term}`}
                    className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => deleteSavedWord(word.id)}
                    aria-label={`Xóa ${word.term}`}
                    className="p-2 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
