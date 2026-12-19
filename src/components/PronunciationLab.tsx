import { useState } from 'react';
import { CheckCircle2, Headphones, Volume2, XCircle } from 'lucide-react';
import {
  ALPHABET,
  MINIMAL_PAIRS,
  type AlphabetLetter,
  type MinimalPair,
} from '../data/curriculum';
import { useLearning } from '../context/LearningContext';
import { speakEnglish } from '../lib/speech';

type LabTab = 'alphabet' | 'pairs';

export function PronunciationLab() {
  const { profile, setSpeechRate } = useLearning();
  const [activeTab, setActiveTab] = useState<LabTab>('alphabet');
  const [selectedLetter, setSelectedLetter] = useState<AlphabetLetter>(
    ALPHABET[0]
  );
  const [selectedPair, setSelectedPair] = useState<MinimalPair>(
    MINIMAL_PAIRS[0]
  );

  // Listening discrimination test state for the active minimal pair
  const [quizTarget, setQuizTarget] = useState<'A' | 'B' | null>(null);
  const [quizResult, setQuizResult] = useState<'idle' | 'correct' | 'wrong'>(
    'idle'
  );

  const handleSelectLetter = (item: AlphabetLetter) => {
    setSelectedLetter(item);
    speakEnglish(item.letter, profile.speechRate);
  };

  const handleSelectPair = (pair: MinimalPair) => {
    setSelectedPair(pair);
    setQuizTarget(null);
    setQuizResult('idle');
  };

  const handleStartPairQuiz = () => {
    const pick: 'A' | 'B' = Math.random() < 0.5 ? 'A' : 'B';
    setQuizTarget(pick);
    setQuizResult('idle');
    const wordToSpeak = pick === 'A' ? selectedPair.wordA : selectedPair.wordB;
    speakEnglish(wordToSpeak, profile.speechRate);
  };

  const handleGuessPair = (choice: 'A' | 'B') => {
    if (!quizTarget) return;
    setQuizResult(choice === quizTarget ? 'correct' : 'wrong');
  };

  return (
    <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-8 sm:py-10 space-y-8">
      {/* Header & Mode Switcher */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">
            Phòng luyện phát âm IPA
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 max-w-[65ch]">
            Nhấn trực tiếp vào từng chữ cái hoặc cặp âm dễ nhầm để nghe giọng
            đọc chuẩn Mỹ và xem hướng dẫn đặt lưỡi, khẩu hình cho người Việt.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Chế độ luyện phát âm"
          className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'alphabet'}
            onClick={() => setActiveTab('alphabet')}
            className={`px-4 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'alphabet'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Bảng chữ cái A–Z
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'pairs'}
            onClick={() => setActiveTab('pairs')}
            className={`px-4 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'pairs'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Cặp âm dễ nhầm
          </button>
        </div>
      </div>

      {/* Two-Zone Educational Layout */}
      {activeTab === 'alphabet' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Interactive Stage: 26-Letter Soundboard */}
          <section className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl p-6">
            <div className="flex items-center justify-between gap-4 mb-5">
              <h2 className="text-base font-bold text-slate-900">
                26 chữ cái tiếng Anh (Nhấn để nghe)
              </h2>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                26 âm cơ bản
              </span>
            </div>

            <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-7 gap-2.5">
              {ALPHABET.map((item) => {
                const isSelected = selectedLetter.letter === item.letter;
                return (
                  <button
                    key={item.letter}
                    type="button"
                    onClick={() => handleSelectLetter(item)}
                    className={`p-3 rounded-xl border text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${
                      isSelected
                        ? 'bg-sky-600 border-sky-600 text-white'
                        : 'bg-slate-50/70 border-slate-200 text-slate-900 hover:border-sky-400 hover:bg-sky-50/50'
                    }`}
                  >
                    <span className="block text-xl font-extrabold leading-none">
                      {item.letter}
                    </span>
                    <span
                      className={`block text-[11px] font-mono mt-1.5 ${
                        isSelected ? 'text-sky-100' : 'text-slate-500'
                      }`}
                    >
                      {item.ipa}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Right Control & Concept Deck */}
          <aside className="lg:col-span-4 space-y-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-500">Chữ cái đang chọn</p>
                  <div className="flex items-baseline gap-3 mt-1">
                    <span className="text-5xl font-extrabold text-slate-900">
                      {selectedLetter.letter}
                    </span>
                    <span className="text-xl font-mono text-sky-700">
                      {selectedLetter.ipa}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    speakEnglish(selectedLetter.letter, profile.speechRate)
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-xl transition-colors whitespace-nowrap shrink-0"
                >
                  <Volume2 className="w-4 h-4" />
                  Đọc chữ
                </button>
              </div>

              <div className="pt-4 border-t border-slate-100 space-y-1">
                <p className="text-xs text-slate-500">Gợi ý đọc gần đúng</p>
                <p className="text-sm font-semibold text-slate-800">
                  “{selectedLetter.viGuide}”
                </p>
              </div>

              <div className="pt-4 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-slate-500">Từ ví dụ minh họa</p>
                  <button
                    type="button"
                    onClick={() =>
                      speakEnglish(selectedLetter.word, profile.speechRate)
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-800"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    Nghe từ
                  </button>
                </div>
                <p className="text-xl font-bold text-slate-900">
                  {selectedLetter.word}{' '}
                  <span className="text-sm font-mono font-normal text-slate-500">
                    {selectedLetter.wordIpa}
                  </span>
                </p>
                <p className="text-sm text-slate-600">
                  {selectedLetter.wordMeaning}
                </p>
              </div>
            </div>

            {/* Labeled Audio Speed Control */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <div className="flex items-center justify-between text-sm">
                <label
                  htmlFor="lab-speed-slider"
                  className="font-medium text-slate-700"
                >
                  Tốc độ đọc mẫu
                </label>
                <span className="font-mono tabular-nums text-sky-700 font-semibold">
                  {profile.speechRate.toFixed(2)}x
                </span>
              </div>
              <input
                id="lab-speed-slider"
                type="range"
                min={0.6}
                max={1.1}
                step={0.05}
                value={profile.speechRate}
                onChange={(e) => setSpeechRate(Number(e.target.value))}
                className="w-full accent-sky-600 cursor-pointer"
              />
              <div className="flex justify-between text-xs text-slate-500">
                <span>Chậm rãi (0.60x)</span>
                <span>Chuẩn (1.00x)</span>
              </div>
            </div>
          </aside>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: Minimal Pair Selector + Interactive A/B Stage */}
          <section className="lg:col-span-8 space-y-6">
            {/* Horizontal pair selector buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
              {MINIMAL_PAIRS.map((pair) => {
                const active = pair.id === selectedPair.id;
                return (
                  <button
                    key={pair.id}
                    type="button"
                    onClick={() => handleSelectPair(pair)}
                    className={`text-left p-4 rounded-xl border transition-colors ${
                      active
                        ? 'bg-sky-50 border-sky-600 text-slate-900'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <p className="text-sm font-bold text-slate-900">
                      {pair.wordA} / {pair.wordB}
                    </p>
                    <p className="text-xs font-mono text-slate-500 mt-1">
                      {pair.ipaA} · {pair.ipaB}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Active Pair Side-by-Side Comparison */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
              <div>
                <p className="text-xs text-slate-500 mb-1">
                  So sánh khẩu hình và độ dài âm
                </p>
                <h2 className="text-xl font-bold text-slate-900">
                  {selectedPair.title}
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-sky-700">
                      Âm A
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        speakEnglish(selectedPair.wordA, profile.speechRate)
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      Nghe
                    </button>
                  </div>
                  <div>
                    <p className="text-3xl font-extrabold text-slate-900">
                      {selectedPair.wordA}
                    </p>
                    <p className="text-base font-mono text-slate-500 mt-0.5">
                      {selectedPair.ipaA}
                    </p>
                    <p className="text-sm font-medium text-slate-700 mt-2">
                      {selectedPair.meaningA}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      speakEnglish(selectedPair.exampleA, profile.speechRate)
                    }
                    className="text-left text-xs text-slate-600 hover:text-sky-700 pt-2 border-t border-slate-200 w-full"
                  >
                    Ví dụ: “{selectedPair.exampleA}”
                  </button>
                </div>

                <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      Âm B
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        speakEnglish(selectedPair.wordB, profile.speechRate)
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      Nghe
                    </button>
                  </div>
                  <div>
                    <p className="text-3xl font-extrabold text-slate-900">
                      {selectedPair.wordB}
                    </p>
                    <p className="text-base font-mono text-slate-500 mt-0.5">
                      {selectedPair.ipaB}
                    </p>
                    <p className="text-sm font-medium text-slate-700 mt-2">
                      {selectedPair.meaningB}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      speakEnglish(selectedPair.exampleB, profile.speechRate)
                    }
                    className="text-left text-xs text-slate-600 hover:text-sky-700 pt-2 border-t border-slate-200 w-full"
                  >
                    Ví dụ: “{selectedPair.exampleB}”
                  </button>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100">
                <p className="text-xs font-semibold text-slate-900 mb-1">
                  Cách đặt lưỡi và môi
                </p>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {selectedPair.mouthTipVi}
                </p>
              </div>
            </div>
          </section>

          {/* Right: Listening Discrimination Mini-Test */}
          <aside className="lg:col-span-4 space-y-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-2.5">
                <Headphones className="w-5 h-5 text-sky-600" />
                <h2 className="text-base font-bold text-slate-900">
                  Thử tai phân biệt âm
                </h2>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">
                Hệ thống sẽ đọc ngẫu nhiên một trong hai từ{' '}
                <strong className="text-slate-900">{selectedPair.wordA}</strong>{' '}
                hoặc{' '}
                <strong className="text-slate-900">{selectedPair.wordB}</strong>
                . Hãy nghe kỹ và chọn đáp án bạn nghe được.
              </p>

              <button
                type="button"
                onClick={handleStartPairQuiz}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-xl transition-colors"
              >
                {quizTarget ? 'Đọc một từ ngẫu nhiên khác' : 'Phát âm thử ngay'}
              </button>

              {quizTarget && (
                <div className="space-y-3 pt-2">
                  <button
                    type="button"
                    onClick={() =>
                      speakEnglish(
                        quizTarget === 'A'
                          ? selectedPair.wordA
                          : selectedPair.wordB,
                        profile.speechRate
                      )
                    }
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-lg transition-colors"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    Nghe lại từ vừa đọc
                  </button>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleGuessPair('A')}
                      className="py-3 px-3 text-sm font-bold text-slate-900 bg-white border border-slate-300 hover:border-sky-600 rounded-xl transition-colors"
                    >
                      {selectedPair.wordA}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleGuessPair('B')}
                      className="py-3 px-3 text-sm font-bold text-slate-900 bg-white border border-slate-300 hover:border-sky-600 rounded-xl transition-colors"
                    >
                      {selectedPair.wordB}
                    </button>
                  </div>

                  {quizResult !== 'idle' && (
                    <div
                      role="status"
                      className={`p-3 rounded-xl border text-xs font-medium flex items-center gap-2 ${
                        quizResult === 'correct'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-red-50 border-red-200 text-red-900'
                      }`}
                    >
                      {quizResult === 'correct' ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          <span>
                            Chính xác! Đó là từ “
                            {quizTarget === 'A'
                              ? selectedPair.wordA
                              : selectedPair.wordB}
                            ”.
                          </span>
                        </>
                      ) : (
                        <>
                          <XCircle className="w-4 h-4 text-red-600 shrink-0" />
                          <span>
                            Chưa đúng — Từ vừa đọc là “
                            {quizTarget === 'A'
                              ? selectedPair.wordA
                              : selectedPair.wordB}
                            ”.
                          </span>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
