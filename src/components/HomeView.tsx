'use client';

import { useCallback, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { FileText, Image as ImageIcon, Loader2, Play, Upload, X } from 'lucide-react';
import { t } from '@/lib/i18n';
import type { Lang, LessonScript, LessonSummary } from '@/lib/types';

interface Props {
  uiLang: Lang;
  recent: LessonSummary[];
  onOpenLesson: (id: string) => void;
  onLessonReady: (title: string, script: LessonScript, id: string | null, sourceName: string | null) => void;
}

type Creating = null | { phase: number };

const EXAMPLES = {
  ar: ['الدورة الدموية في جسم الإنسان', 'حل معادلة من الدرجة الثانية', 'الدورة الكربونية في الطبيعة', 'قوانين نيوتن للحركة'],
  en: ['How blood flows through the heart', 'Solving quadratic equations', 'The carbon cycle', "Newton's laws of motion"],
};

const PHASE_KEYS = ['phaseReading', 'phasePlanning', 'phaseDrawing'] as const;

export default function HomeView({ uiLang, recent, onOpenLesson, onLessonReady }: Props) {
  const tr = t(uiLang);
  const [topic, setTopic] = useState('');
  const [file, setFile] = useState<{ name: string; kind: 'pdf' | 'image'; mime: string; base64: string } | null>(null);
  const [lessonLang, setLessonLang] = useState<Lang>(uiLang);
  const [creating, setCreating] = useState<Creating>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const phaseTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const pickFile = (f: File) => {
    setError(null);
    const isPdf = f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');
    const isImg = f.type.startsWith('image/');
    if (!isPdf && !isImg) {
      setError(tr.unsupported);
      return;
    }
    if (f.size > 8 * 1024 * 1024) {
      setError(tr.fileTooBig);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = (reader.result as string).split(',')[1] || '';
      setFile({ name: f.name, kind: isPdf ? 'pdf' : 'image', mime: f.type || (isPdf ? 'application/pdf' : 'image/jpeg'), base64 });
    };
    reader.readAsDataURL(f);
  };

  const start = async () => {
    if (creating) return;
    if (!topic.trim() && !file) {
      setError(uiLang === 'ar' ? 'اكتب موضوعاً أو ارفع ملفاً أولاً' : 'Type a topic or upload a file first');
      return;
    }
    setError(null);
    setCreating({ phase: 0 });
    phaseTimer.current = setInterval(() => {
      setCreating((c) => (c ? { phase: Math.min(2, c.phase + 1) } : c));
    }, 6000);
    try {
      const res = await fetch('/api/lessons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: topic.trim(),
          language: lessonLang,
          sourceKind: file?.kind ?? null,
          sourceName: file?.name ?? null,
          sourceMime: file?.mime ?? null,
          fileBase64: file?.base64 ?? null,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (res.status === 413 || data.error === 'file_too_large') setError(tr.fileTooBig);
        else if (data.error === 'lesson_generation_failed') setError(tr.errorGeneration);
        else setError(tr.errorGeneric);
        setCreating(null);
        return;
      }
      const data = await res.json();
      if (phaseTimer.current) clearInterval(phaseTimer.current);
      onLessonReady(data.title, data.script, data.id ?? null, file?.name ?? null);
    } catch {
      setError(tr.errorGeneric);
      setCreating(null);
    } finally {
      if (phaseTimer.current) clearInterval(phaseTimer.current);
    }
  };

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const f = e.dataTransfer.files?.[0];
      if (f) pickFile(f);
    },
     
    [tr]
  );

  const examples = EXAMPLES[uiLang];

  return (
    <div className="flex flex-col gap-8" dir={tr.dir}>
      {/* hero */}
      <section className="text-center">
        <h1 className="mx-auto max-w-2xl text-3xl font-extrabold leading-snug sm:text-4xl">{tr.heroTitle}</h1>
        <p className="mx-auto mt-3 max-w-xl text-sm leading-7 text-muted-foreground sm:text-base">{tr.heroSub}</p>
      </section>

      {/* composer */}
      <section className="mx-auto w-full max-w-2xl rounded-2xl border bg-card p-4 shadow-sm sm:p-6">
        <Textarea
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder={tr.topicPlaceholder}
          className="min-h-24 text-base"
          dir={uiLang === 'ar' ? 'rtl' : 'ltr'}
        />

        {/* example chips */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">{tr.examples}</span>
          {examples.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => setTopic(ex)}
              className="rounded-full border bg-background px-3 py-1 text-xs transition-colors hover:bg-muted"
            >
              {ex}
            </button>
          ))}
        </div>

        {/* upload zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          className={`mt-4 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-5 text-center transition-colors ${
            dragOver ? 'border-emerald-500 bg-emerald-50/50' : 'border-muted-foreground/25'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) pickFile(f);
              e.target.value = '';
            }}
          />
          {file ? (
            <div className="flex items-center gap-2 rounded-full border bg-background px-3 py-1.5 text-sm">
              {file.kind === 'pdf' ? <FileText className="size-4 text-emerald-600" /> : <ImageIcon className="size-4 text-emerald-600" />}
              <span className="max-w-48 truncate">{file.name}</span>
              <button type="button" onClick={() => setFile(null)} aria-label="remove file" className="rounded-full p-0.5 hover:bg-muted">
                <X className="size-3.5" />
              </button>
            </div>
          ) : (
            <>
              <Upload className="size-5 text-muted-foreground" />
              <p className="text-xs text-muted-foreground">{tr.uploadHint}</p>
            </>
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()}>
            <Upload className="size-3.5" /> {tr.uploadBtn}
          </Button>
        </div>

        {/* lesson language + start */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex overflow-hidden rounded-lg border" role="group" aria-label={tr.language}>
            <button
              type="button"
              onClick={() => setLessonLang('ar')}
              className={`px-4 py-2 text-sm font-medium transition-colors ${lessonLang === 'ar' ? 'bg-emerald-600 text-white' : 'bg-background hover:bg-muted'}`}
            >
              عربي
            </button>
            <button
              type="button"
              onClick={() => setLessonLang('en')}
              className={`px-4 py-2 text-sm font-medium transition-colors ${lessonLang === 'en' ? 'bg-emerald-600 text-white' : 'bg-background hover:bg-muted'}`}
            >
              English
            </button>
          </div>
          <Button onClick={start} disabled={!!creating} className="min-w-36" size="lg">
            {creating ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
            {creating ? tr.uploading : tr.startLesson}
          </Button>
        </div>

        {creating && (
          <div className="mt-3 flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
            <Loader2 className="size-4 animate-spin text-emerald-600" />
            {tr[PHASE_KEYS[creating.phase]]}
          </div>
        )}
        {error && (
          <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
            {error}
          </p>
        )}
      </section>

      {/* recent lessons */}
      {recent.length > 0 && (
        <section className="mx-auto w-full max-w-2xl">
          <h2 className="mb-3 text-sm font-bold text-muted-foreground">{tr.recent}</h2>
          <div className="grid gap-2">
            {recent.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => onOpenLesson(l.id)}
                className="flex items-center justify-between gap-3 rounded-xl border bg-card p-3 text-start transition-colors hover:bg-muted/50"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{l.title}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {l.language === 'ar' ? 'عربي' : 'English'}
                    {l.sourceName ? ` · ${l.sourceName}` : ''} · {new Date(l.createdAt).toLocaleDateString(uiLang === 'ar' ? 'ar-EG' : 'en-US')}
                  </p>
                </div>
                <Play className="size-4 shrink-0 text-emerald-600" />
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
