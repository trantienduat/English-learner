import { useEffect, useMemo, useState } from 'react';
import { AccessGate } from './components/AccessGate';
import { AdminTelemetryView } from './components/AdminTelemetryView';
import { ChangelogModal, WhatsNewBanner } from './components/ChangelogModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GrammarView } from './components/GrammarView';
import { GroupsView } from './components/GroupsView';
import { LessonPlayer } from './components/LessonPlayer';
import { PreviewSandboxBar } from './components/PreviewSandboxBar';
import { ReadingView } from './components/ReadingView';
import { RoadmapView } from './components/RoadmapView';
import { TopBar, type NavSection } from './components/TopBar';
import { LearningProvider, useLearning } from './context/LearningContext';
import {
  getLastSeenVersion,
  getUnseenReleases,
  LATEST_VERSION,
  markVersionSeen,
} from './data/changelog';
import { LESSONS, type Lesson } from './data/curriculum';
import {
  installGlobalErrorTelemetry,
  isAdminAccount,
  trackTelemetry,
} from './lib/telemetry';

function MainApp() {
  const { user, accessStatus, selectedLevel } = useLearning();
  const [activeSection, setActiveSection] = useState<NavSection>('learn');
  const [activeLesson, setActiveLesson] = useState<Lesson | null>(null);
  const [adminOpen, setAdminOpen] = useState(false);

  const [initialLastSeen] = useState<string | null>(() => getLastSeenVersion());
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [changelogOpen, setChangelogOpen] = useState(false);

  const showAdminEntry = isAdminAccount(user);

  useEffect(() => {
    if (accessStatus !== 'allowed') return;
    installGlobalErrorTelemetry();
    trackTelemetry('session_ping', { level: selectedLevel, section: 'learn' });
  }, [accessStatus]);

  useEffect(() => {
    if (!showAdminEntry && adminOpen) {
      setAdminOpen(false);
    }
  }, [showAdminEntry, adminOpen]);

  const unseenReleases = useMemo(
    () => (bannerDismissed ? [] : getUnseenReleases(initialLastSeen)),
    [bannerDismissed, initialLastSeen]
  );

  const handleDismissWhatsNew = () => {
    setBannerDismissed(true);
    markVersionSeen(LATEST_VERSION);
  };

  const handleOpenChangelog = () => {
    setChangelogOpen(true);
  };

  const handleCloseChangelog = () => {
    setChangelogOpen(false);
    setBannerDismissed(true);
    markVersionSeen(LATEST_VERSION);
  };

  const handleSelectSection = (section: NavSection) => {
    setActiveLesson(null);
    setAdminOpen(false);
    setActiveSection(section);
    trackTelemetry('nav_view', { section, level: selectedLevel });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleStartLesson = (lesson: Lesson) => {
    setAdminOpen(false);
    setActiveLesson(lesson);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const nextLesson = activeLesson
    ? LESSONS[LESSONS.findIndex((l) => l.id === activeLesson.id) + 1]
    : undefined;

  if (accessStatus !== 'allowed') {
    return (
      <>
        <PreviewSandboxBar />
        <AccessGate />
      </>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <PreviewSandboxBar />
      <TopBar
        activeSection={activeSection}
        onSelectSection={handleSelectSection}
      />

      {!activeLesson && !adminOpen && unseenReleases.length > 0 && (
        <WhatsNewBanner
          unseenReleases={unseenReleases}
          isReturningUser={initialLastSeen !== null}
          onOpenChangelog={handleOpenChangelog}
          onDismiss={handleDismissWhatsNew}
        />
      )}

      <main className="flex-1">
        {adminOpen && showAdminEntry ? (
          <AdminTelemetryView onBack={() => setAdminOpen(false)} />
        ) : activeLesson ? (
          <LessonPlayer
            lesson={activeLesson}
            onExit={() => setActiveLesson(null)}
            nextLesson={nextLesson}
            onNextLesson={(next) => handleStartLesson(next)}
          />
        ) : activeSection === 'learn' ? (
          <RoadmapView
            onStartLesson={handleStartLesson}
            onNavigate={handleSelectSection}
          />
        ) : activeSection === 'reading' ? (
          <ReadingView />
        ) : activeSection === 'grammar' ? (
          <GrammarView />
        ) : (
          <GroupsView />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-[1040px] mx-auto px-5 sm:px-8 py-5 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-3 flex-wrap">
            <p>LingoStep — Học tiếng Anh gọn nhẹ mỗi ngày.</p>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={handleOpenChangelog}
              className="font-semibold text-emerald-700 hover:text-emerald-800 transition-colors"
            >
              Cập nhật v{LATEST_VERSION}
            </button>
            {showAdminEntry && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveLesson(null);
                    setAdminOpen(true);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="font-semibold text-slate-700 hover:text-slate-950 transition-colors"
                >
                  Admin
                </button>
              </>
            )}
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => handleSelectSection('learn')}
              className="hover:text-slate-900 transition-colors"
            >
              Học
            </button>
            <button
              type="button"
              onClick={() => handleSelectSection('reading')}
              className="hover:text-slate-900 transition-colors"
            >
              Luyện đọc
            </button>
            <button
              type="button"
              onClick={() => handleSelectSection('grammar')}
              className="hover:text-slate-900 transition-colors"
            >
              Ngữ pháp
            </button>
            <button
              type="button"
              onClick={() => handleSelectSection('groups')}
              className="hover:text-slate-900 transition-colors"
            >
              Bạn bè
            </button>
          </div>
        </div>
      </footer>

      <ChangelogModal
        open={changelogOpen}
        lastSeenVersion={initialLastSeen}
        onClose={handleCloseChangelog}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <LearningProvider>
        <MainApp />
      </LearningProvider>
    </ErrorBoundary>
  );
}
