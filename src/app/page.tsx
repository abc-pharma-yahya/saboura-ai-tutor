'use client';

import { useCallback, useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import HomeView from '@/components/HomeView';
import LessonView from '@/components/LessonView';
import { t } from '@/lib/i18n';
import type { Lang, LessonScript, LessonSummary } from '@/lib/types';

export default function Home() {
  const [uiLang, setUiLang] = useState<Lang>('ar');
  const [view, setView] = useState<'home' | 'lesson' | 'loading'>('home');
  const [lesson, setLesson] = useState<{
    title: string;
    script: LessonScript;
    id: string | null;
    sourceName: string | null;
  } | null>(null);
  const [recent, setRecent] = useState<LessonSummary[]>([]);

  const tr = t(uiLang);

  // apply dir/lang on the document
  useEffect(() => {
    document.documentElement.lang = uiLang;
    document.documentElement.dir = tr.dir;
  }, [uiLang, tr.dir]);

  const loadRecent = useCallback(async () => {
    try {
      const res = await fetch('/api/lessons');
      const data = await res.json();
      setRecent(data.lessons || []);
    } catch {
      setRecent([]);
    }
  }, []);

  useEffect(() => {
    loadRecent();
  }, [loadRecent]);

  const openLesson = useCallback(async (id: string) => {
    setView('loading');
    try {
      const res = await fetch(`/api/lessons/${id}`);
      if (!res.ok) throw new Error('not found');
      const data = await res.json();
      setLesson({ title: data.title, script: data.script, id: data.id, sourceName: data.sourceName ?? null });
      setView('lesson');
    } catch {
      setView('home');
    }
  }, []);

  const startLesson = useCallback(
    (title: string, script: LessonScript, id: string | null, sourceName: string | null) => {
      setLesson({ title, script, id, sourceName });
      setView('lesson');
      loadRecent();
    },
    [loadRecent]
  );

  const goHome = useCallback(() => {
    setView('home');
    setLesson(null);
    loadRecent();
  }, [loadRecent]);

  return (
    <div className="flex min-h-screen flex-col">
      {/* header */}
      <header className="sticky top-0 z-10 border-b bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <button type="button" onClick={goHome} className="flex items-center gap-2.5 text-start">
            <span className="flex size-9 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
              <BookOpen className="size-5" />
            </span>
            <span>
              <span className="block text-lg font-extrabold leading-none">{tr.brand}</span>
              <span className="hidden text-xs text-muted-foreground sm:block">{tr.brandSub}</span>
            </span>
          </button>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-600/20">
              βeta
            </span>
            <div className="flex overflow-hidden rounded-lg border" role="group" aria-label={tr.language}>
              <button
                type="button"
                onClick={() => setUiLang('ar')}
                className={`px-3 py-1.5 text-xs font-semibold transition-colors ${uiLang === 'ar' ? 'bg-emerald-600 text-white' : 'bg-background hover:bg-muted'}`}
              >
                عربي
              </button>
              <button
                type="button"
                onClick={() => setUiLang('en')}
                className={`px-3 py-1.5 text-xs font-semibold transition-colors ${uiLang === 'en' ? 'bg-emerald-600 text-white' : 'bg-background hover:bg-muted'}`}
              >
                EN
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* main */}
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:py-10">
        {view === 'home' && (
          <HomeView uiLang={uiLang} recent={recent} onOpenLesson={openLesson} onLessonReady={startLesson} />
        )}
        {view === 'loading' && (
          <div className="flex min-h-64 items-center justify-center text-sm text-muted-foreground">{tr.loadingLesson}</div>
        )}
        {view === 'lesson' && lesson && (
          <LessonView
            uiLang={uiLang}
            script={lesson.script}
            lessonId={lesson.id}
            sourceName={lesson.sourceName}
            onHome={goHome}
          />
        )}
      </main>

      {/* footer */}
      <footer className="mt-auto border-t bg-muted/30">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs text-muted-foreground">
          <span>
            {tr.brand} · {tr.brandSub}
          </span>
          <span>{tr.aiNotice}</span>
        </div>
      </footer>
    </div>
  );
}
