import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Volume2, XCircle } from 'lucide-react';
import { LEVEL_INFO } from '../data/curriculum';
import { GRAMMAR_TOPICS, type GrammarTopic } from '../data/practiceData';
import { useLearning } from '../context/LearningContext';
import { speakEnglish } from '../lib/speech';

export function GrammarView() {
  const { profile, selectedLevel, setSelectedLevel, awardPracticeXp } =
    useLearning();

  const levelTopics = useMemo(
    () => GRAMMAR_TOPICS.filter((t) => t.level === selectedLevel),
    [selectedLevel]
  );

  const [selected, setSelected] = useState<GrammarTopic>(
    () => levelTopics[0] || GRAMMAR_TOPICS[0]
  );
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [rewarded, setRewarded] = useState(false);

  useEffect(() => {
    const first =
      GRAMMAR_TOPICS.find((t) => t.level === selectedLevel) || GRAMMAR_TOPICS[0];
    setSelected(first);
    setAnswers({});
    setRewarded(false);
  }, [selectedLevel]);

  const handleSelectTopic = (topic: GrammarTopic) => {
    setSelected(topic);
    setAnswers({});
    setRewarded(false);
  };

  const handleChooseOption = async (qIdx: number, opt: string) => {
    const next = { ...answers, [qIdx]: opt };
    setAnswers(next);

    const allCorrect = selected.questions.every(
      (q, idx) => next[idx] === q.answer
    );
    if (allCorrect && !rewarded) {
      setRewarded(true);
      await awardPracticeXp(selected.xpReward, selected.id);
    }
  };

  return (
    <div className="max-w-[920px] mx-auto px-5 sm:px-8 py-6 sm:py-8 space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
          Ngữ pháp đơn giản
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Mỗi chủ điểm chia theo từng trình độ — gói gọn trong 1 công thức dễ nhớ,
          3 ví dụ có giọng đọc và 3 câu thực hành ngay lập tức.
        </p>
      </div>

      {/* Level Switcher (A0 / A1 / A2) */}
      <div
        role="group"
        aria-label="Chọn trình độ ngữ pháp"
        className="flex flex-wrap items-center gap-2"
      >
        {LEVEL_INFO.map((lv) => {
          const active = selectedLevel === lv.id;
          const count = GRAMMAR_TOPICS.filter((t) => t.level === lv.id).length;
          return (
            <button
              key={lv.id}
              type="button"
              onClick={() => setSelectedLevel(lv.id)}
              className={`px-4 py-2 text-xs sm:text-sm font-bold rounded-xl border-2 transition-colors whitespace-nowrap ${
                active
                  ? 'bg-emerald-50 border-emerald-600 text-emerald-800'
                  : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
              }`}
            >
              {lv.badge} · {lv.name} ({count})
            </button>
          );
        })}
      </div>

      {/* Clean 2-Column Compact Layout: Topic List + Active Visual Card */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
        {/* Left Compact Selector */}
        <div className="md:col-span-4 space-y-2">
          {levelTopics.map((topic) => {
            const active = topic.id === selected.id;
            const done = profile.masteredWordIds.includes(topic.id);
            return (
              <button
                key={topic.id}
                type="button"
                onClick={() => handleSelectTopic(topic)}
                className={`w-full text-left px-4 py-3 rounded-xl border-2 transition-colors flex items-center justify-between gap-2 ${
                  active
                    ? 'bg-emerald-50 border-emerald-500 text-slate-900'
                    : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-[11px] text-slate-500 font-mono">
                    Bài {topic.number} · {topic.level}
                  </p>
                  <p className="text-sm font-bold text-slate-900 truncate">
                    {topic.title}
                  </p>
                </div>
                {done && (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                )}
              </button>
            );
          })}
        </div>

        {/* Right Visual Formula & 3-Question Drill */}
        <section className="md:col-span-8 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
          <div>
            <p className="text-xs font-semibold text-emerald-700">
              Bài ngữ pháp {selected.number} · Trình độ {selected.level}
            </p>
            <h2 className="text-2xl font-extrabold text-slate-900 mt-1">
              {selected.title}
            </h2>
            <p className="text-sm text-slate-600 mt-1">{selected.shortDesc}</p>
          </div>

          {/* 1-Line Formula Highlight */}
          <div className="p-4 rounded-xl bg-sky-50 border border-sky-200">
            <p className="text-xs font-bold text-sky-800 mb-1">
              Công thức nhớ nhanh
            </p>
            <p className="text-base font-bold font-mono text-slate-900 leading-relaxed">
              {selected.formula}
            </p>
          </div>

          {/* 3 Audio-Enabled Examples */}
          <div className="space-y-2">
            <p className="text-xs font-bold text-slate-500">Ví dụ dễ hiểu</p>
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
              {selected.examples.map((ex) => (
                <button
                  key={ex.en}
                  type="button"
                  onClick={() => speakEnglish(ex.en, profile.speechRate)}
                  className="w-full text-left px-4 py-3 bg-white hover:bg-slate-50 transition-colors flex items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-base font-bold text-slate-900">{ex.en}</p>
                    <p className="text-xs text-slate-600 mt-0.5">{ex.vi}</p>
                  </div>
                  <Volume2 className="w-4 h-4 text-sky-600 shrink-0" />
                </button>
              ))}
            </div>
          </div>

          {/* 10-Second Tip */}
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-950">
            <strong className="font-bold">Mẹo nhớ 10 giây: </strong>
            {selected.tipVi}
          </div>

          {/* Instant 3-Question Practice Drill */}
          <div className="pt-5 border-t border-slate-200 space-y-5">
            <h3 className="text-base font-extrabold text-slate-900">
              Thực hành nhanh 3 câu (+{selected.xpReward} XP)
            </h3>

            {selected.questions.map((q, qIdx) => {
              const chosen = answers[qIdx];
              const isCorrect = chosen === q.answer;
              return (
                <div key={q.sentence} className="space-y-2.5">
                  <p className="text-base font-bold text-slate-900">
                    {qIdx + 1}.{' '}
                    {q.sentence.replace(
                      '_____',
                      chosen ? `[ ${chosen} ]` : '_____'
                    )}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {q.options.map((opt) => {
                      const active = chosen === opt;
                      let btnStyle =
                        'bg-white border-slate-300 text-slate-800 hover:border-sky-500';
                      if (active && opt === q.answer) {
                        btnStyle =
                          'bg-emerald-600 border-emerald-700 text-white font-bold';
                      } else if (active && opt !== q.answer) {
                        btnStyle =
                          'bg-red-50 border-red-400 text-red-800 font-bold';
                      }

                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => handleChooseOption(qIdx, opt)}
                          className={`px-4 py-2 text-sm font-semibold rounded-xl border-2 transition-colors ${btnStyle}`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>

                  {chosen && (
                    <p
                      className={`text-xs font-medium flex items-center gap-1.5 ${
                        isCorrect ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {isCorrect ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>
                        {isCorrect
                          ? `Đúng rồi! ${q.explainVi}`
                          : `Chưa đúng — Thử chọn lại nhé (${q.explainVi})`}
                      </span>
                    </p>
                  )}
                </div>
              );
            })}

            {rewarded && (
              <div
                role="status"
                className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-4 py-3 text-sm font-bold flex items-center gap-2"
              >
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <span>
                  Hoàn thành chủ điểm ngữ pháp! +{selected.xpReward} XP đã được
                  cộng.
                </span>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
