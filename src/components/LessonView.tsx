'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Loader2, Pause, Play, RotateCcw, Send, Volume2, VolumeX, Wand2,
} from 'lucide-react';
import BoardCanvas, { type BoardHandle } from './BoardCanvas';
import { t } from '@/lib/i18n';
import type { BoardElement, Lang, LessonScript, LessonStep } from '@/lib/types';

interface Props {
  uiLang: Lang;
  script: LessonScript;
  lessonId: string | null;
  sourceName?: string | null;
  onHome: () => void;
}

type Phase = 'playing' | 'paused' | 'done';

const SPEEDS = [0.75, 1, 1.25, 1.5];
const VOICE_BY_LANG: Record<Lang, string> = { ar: 'tongtong', en: 'jam' };

export default function LessonView({ uiLang, script: script0, lessonId, sourceName, onHome }: Props) {
  const tr = t(uiLang);
  const lessonLang = useMemo<Lang>(() => (script0.steps.some((s) => /[\u0600-\u06FF]/.test(s.narration)) ? 'ar' : 'en'), [script0]);

  const [script, setScript] = useState<LessonScript>(script0);
  const [curIdx, setCurIdx] = useState(0);
  const [phase, setPhase] = useState<Phase>('playing');
  const [speed, setSpeed] = useState(1);
  const [muted, setMuted] = useState(false);
  // default to the device voice: it pronounces Arabic properly on all major browsers,
  // while the AI TTS voices are Chinese/English-only
  const [voiceMode, setVoiceMode] = useState<'ai' | 'device'>('device');
  const [boardStyle, setBoardStyle] = useState<'paper' | 'dark'>('paper');
  const [captionP, setCaptionP] = useState(0);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [qa, setQa] = useState<{ q: string; a: string }[]>([]);
  const [activeKey, setActiveKey] = useState(0);
  const [autoPlayFlag, setAutoPlayFlag] = useState(true);

  const boardRef = useRef<BoardHandle>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioDoneRef = useRef(false);
  const drawDoneRef = useRef(false);
  const finishedRef = useRef(false);
  const silentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const captionIvRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioCacheRef = useRef<Map<string, string>>(new Map());
  const speedRef = useRef(1);
  const phaseRef = useRef<Phase>('playing');
  const mutedRef = useRef(false);
  const voiceModeRef = useRef<'ai' | 'device'>('device');
  const scriptRef = useRef(script);
  useEffect(() => {
    scriptRef.current = script;
    speedRef.current = speed;
    phaseRef.current = phase;
    mutedRef.current = muted;
    voiceModeRef.current = voiceMode;
  }, [script, speed, phase, muted, voiceMode]);

  const steps = script.steps;
  const step: LessonStep | undefined = steps[curIdx];

  const clearSilentTimer = () => {
    if (silentTimerRef.current) {
      clearTimeout(silentTimerRef.current);
      silentTimerRef.current = null;
    }
  };

  const stopAudio = useCallback(() => {
    const a = audioRef.current;
    if (a) {
      a.pause();
      a.onended = null;
      a.ontimeupdate = null;
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch { /* noop */ }
    }
    if (captionIvRef.current) {
      clearInterval(captionIvRef.current);
      captionIvRef.current = null;
    }
    clearSilentTimer();
  }, []);

  const maybeFinish = useCallback(() => {
    if (finishedRef.current) return;
    if (audioDoneRef.current && drawDoneRef.current) {
      finishedRef.current = true;
      setTimeout(() => {
        const nextIdx = curRef.current + 1;
        if (nextIdx < scriptRef.current.steps.length) {
          playStep(nextIdx);
        } else {
          setPhase('done');
          setCaptionP(1);
        }
      }, 420);
    }
  }, []);

  const curRef = useRef(0);
  useEffect(() => {
    curRef.current = curIdx;
  }, [curIdx]);

  /** device speech synthesis: proper Arabic pronunciation on all major browsers */
  const speakWithDevice = useCallback((text: string) => {
    try {
      const synth = window.speechSynthesis;
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lessonLang === 'ar' ? 'ar-SA' : 'en-US';
      u.rate = Math.min(2, Math.max(0.6, speedRef.current));
      const v = synth.getVoices().find((vv) => vv.lang.startsWith(lessonLang));
      if (v) u.voice = v;
      const words = text.split(/\s+/).filter(Boolean).length || 1;
      const est = (words * 400) / Math.max(0.6, speedRef.current);
      // estimate-driven caption fallback (word boundary events are not universal)
      if (captionIvRef.current) clearInterval(captionIvRef.current);
      captionIvRef.current = setInterval(() => {
        setCaptionP((p) => Math.min(0.98, p + 100 / est));
      }, 100);
      const finish = () => {
        if (captionIvRef.current) {
          clearInterval(captionIvRef.current);
          captionIvRef.current = null;
        }
        setCaptionP(1);
        audioDoneRef.current = true;
        maybeFinish();
      };
      u.onboundary = (e) => {
        if (e.name === 'word' || e.charLength !== undefined) {
          setCaptionP((p) => Math.min(1, p + 1 / words));
        }
      };
      u.onend = finish;
      u.onerror = finish;
      synth.speak(u);
    } catch {
      audioDoneRef.current = true;
      maybeFinish();
    }
  }, [lessonLang, maybeFinish]);

  const fetchTTS = useCallback(async (text: string, lang: Lang): Promise<string> => {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, lang, voice: VOICE_BY_LANG[lang] }),
    });
    if (!res.ok) throw new Error('tts failed');
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  }, []);

  const playStep = useCallback(async (idx: number, replay = false) => {
    const s = scriptRef.current.steps[idx];
    if (!s) return;
    stopAudio();
    finishedRef.current = false;
    audioDoneRef.current = false;
    drawDoneRef.current = !(s.elements.length > 0);
    curRef.current = idx;
    setCurIdx(idx);
    setCaptionP(0);
    setPhase('playing');
    phaseRef.current = 'playing';
    setAutoPlayFlag(true);

    const stepKey = `s${idx}@${s.narration.slice(0, 24)}`;
    // force animator remount
    setActiveKey((k) => k + 1);

    // audio path
    if (mutedRef.current) {
      const est = estimateSilentMs(s) / speedRef.current;
      clearSilentTimer();
      silentTimerRef.current = setTimeout(() => {
        audioDoneRef.current = true;
        maybeFinish();
      }, est);
      return;
    }
    if (voiceModeRef.current === 'device') {
      // small delay so drawing starts first
      setTimeout(() => speakWithDevice(s.narration), 250);
      return;
    }
    try {
      let url = audioCacheRef.current.get(stepKey);
      if (!url) {
        url = await fetchTTS(s.narration, lessonLang);
        audioCacheRef.current.set(stepKey, url);
      }
      if (curRef.current !== idx) return; // user moved on meanwhile
      const audio = new Audio(url);
      audio.playbackRate = speedRef.current;
      audio.onended = () => {
        audioDoneRef.current = true;
        maybeFinish();
      };
      audio.ontimeupdate = () => {
        if (audio.duration && Number.isFinite(audio.duration)) {
          setCaptionP(Math.min(1, audio.currentTime / audio.duration));
        }
      };
      audioRef.current = audio;
      await audio.play();
    } catch {
      // AI TTS failed → device fallback → else silent timer
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        speakWithDevice(s.narration);
      } else {
        const est = estimateSilentMs(s) / speedRef.current;
        clearSilentTimer();
        silentTimerRef.current = setTimeout(() => {
          audioDoneRef.current = true;
          maybeFinish();
        }, est);
      }
    }
  }, [fetchTTS, lessonLang, maybeFinish, speakWithDevice, stopAudio]);

  // start the first step on mount
  useEffect(() => {
    playStep(0);
    return () => {
      stopAudio();
    };
     
  }, []);

  // prefetch next step audio
  useEffect(() => {
    const next = script.steps[curIdx + 1];
    if (!next || muted || voiceMode !== 'ai') return;
    const key = `s${curIdx + 1}@${next.narration.slice(0, 24)}`;
    if (!audioCacheRef.current.has(key)) {
      fetchTTS(next.narration, lessonLang)
        .then((url) => audioCacheRef.current.set(key, url))
        .catch(() => { /* ignore */ });
    }
  }, [curIdx, script, muted, voiceMode, fetchTTS, lessonLang]);

  const handleToggle = () => {
    if (phase === 'playing') {
      boardRef.current?.pause();
      audioRef.current?.pause();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try { window.speechSynthesis.pause(); } catch { /* noop */ }
      }
      clearSilentTimer();
      setPhase('paused');
    } else if (phase === 'paused') {
      boardRef.current?.resume();
      audioRef.current?.play().catch(() => { /* noop */ });
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try { window.speechSynthesis.resume(); } catch { /* noop */ }
      }
      // re-arm silent timer if we are on the muted path and audio wait is still pending
      if (mutedRef.current && !audioDoneRef.current) {
        const st = scriptRef.current.steps[curRef.current];
        if (st) {
          clearSilentTimer();
          silentTimerRef.current = setTimeout(() => {
            audioDoneRef.current = true;
            maybeFinish();
          }, (estimateSilentMs(st) / speedRef.current) * 0.6);
        }
      }
      setPhase('playing');
    } else {
      playStep(curIdx, true);
    }
  };

  const jumpTo = (idx: number) => {
    if (idx < 0 || idx >= script.steps.length) return;
    playStep(idx);
  };

  const handleSpeed = (s: number) => {
    setSpeed(s);
    boardRef.current?.setSpeed(s);
    if (audioRef.current) audioRef.current.playbackRate = s;
    // silent path timing: recompute remaining
    if (mutedRef.current && !audioDoneRef.current) {
      const st = scriptRef.current.steps[curRef.current];
      if (st) {
        clearSilentTimer();
        silentTimerRef.current = setTimeout(() => {
          audioDoneRef.current = true;
          maybeFinish();
        }, estimateSilentMs(st) / s * 0.6);
      }
    }
  };

  const handleMute = () => {
    const next = !muted;
    setMuted(next);
    mutedRef.current = next;
    if (next) {
      stopAudio();
      // release audio wait immediately
      audioDoneRef.current = true;
      maybeFinish();
    } else {
      const s = scriptRef.current.steps[curRef.current];
      if (s && !audioDoneRef.current) {
        if (voiceModeRef.current === 'device') speakWithDevice(s.narration);
        else
          fetchTTS(s.narration, lessonLang)
            .then((url) => {
              const audio = new Audio(url);
              audio.playbackRate = speedRef.current;
              audio.onended = () => { audioDoneRef.current = true; maybeFinish(); };
              audio.ontimeupdate = () => {
                if (audio.duration && Number.isFinite(audio.duration)) {
                  setCaptionP(Math.min(1, audio.currentTime / audio.duration));
                }
              };
              audioRef.current = audio;
              return audio.play();
            })
            .catch(() => speakWithDevice(s.narration));
      }
    }
  };

  const handleAsk = async () => {
    const q = question.trim();
    if (!q || asking) return;
    setQuestion('');
    setAsking(true);
    stopAudio();
    try {
      const res = await fetch(`/api/lessons/${lessonId}/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q }),
      });
      if (!res.ok) throw new Error('ask failed');
      const data = await res.json();
      const step = data.step as LessonStep;
      setQa((prev) => [...prev, { q, a: step.narration }]);
      setScript((prev) => ({
        ...prev,
        steps: [...prev.steps, { narration: step.narration, elements: step.elements, clear: step.clear }],
      }));
      // play the appended step
      setTimeout(() => playStep(scriptRef.current.steps.length - 1), 60);
    } catch {
      setQa((prev) => [...prev, { q, a: tr.errorGeneric }]);
    } finally {
      setAsking(false);
    }
  };

  // committed elements for the board (steps before current, respecting clear)
  const committed = useMemo(() => {
    const acc: BoardElement[][] = [];
    for (let i = 0; i < curIdx && i < steps.length; i++) {
      const st = steps[i];
      if (st.clear) acc.length = 0;
      if (st.elements.length) acc.push(st.elements);
    }
    return acc;
  }, [curIdx, steps]);

  const captionWords = useMemo(() => (step?.narration || '').split(/\s+/).filter(Boolean), [step]);
  const revealed = Math.max(1, Math.ceil(captionP * captionWords.length));

  const progress = steps.length > 0 ? ((curIdx + (phase === 'done' ? 1 : 0)) / steps.length) * 100 : 0;

  return (
    <div className="flex flex-col gap-4" dir={tr.dir}>
      {/* header row */}
      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        <Button variant="outline" size="sm" onClick={onHome} aria-label={tr.backHome}>
          {tr.dir === 'rtl' ? <ArrowRight className="size-4" /> : <ArrowLeft className="size-4" />}
          <span className="hidden sm:inline">{tr.backHome}</span>
        </Button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-bold sm:text-lg">{script.title}</h2>
          <p className="text-xs text-muted-foreground">
            {tr.step} {Math.min(curIdx + 1, steps.length)} {tr.of} {steps.length}
            {sourceName ? ` · ${tr.sourceLabel}: ${sourceName}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button variant="ghost" size="icon" onClick={handleMute} aria-label={muted ? tr.unmute : tr.mute}>
            {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
          </Button>
          <select
            className="h-9 rounded-md border bg-background px-2 text-xs"
            value={speed}
            onChange={(e) => handleSpeed(Number(e.target.value))}
            aria-label={tr.speed}
          >
            {SPEEDS.map((s) => (
              <option key={s} value={s}>{s}x</option>
            ))}
          </select>
          <select
            className="h-9 rounded-md border bg-background px-2 text-xs"
            value={voiceMode}
            onChange={(e) => setVoiceMode(e.target.value as 'ai' | 'device')}
            aria-label={tr.voiceAI}
          >
            <option value="ai">{tr.voiceAI}</option>
            <option value="device">{tr.voiceDevice}</option>
          </select>
          <Button
            variant="ghost"
            size="sm"
            className="text-xs"
            onClick={() => setBoardStyle((b) => (b === 'paper' ? 'dark' : 'paper'))}
          >
            {boardStyle === 'paper' ? '🌙' : '📄'}
          </Button>
        </div>
      </div>

      {/* progress */}
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-emerald-600 transition-all duration-500" style={{ width: `${progress}%` }} />
      </div>

      {/* board */}
      <BoardCanvas
        ref={boardRef}
        committed={committed}
        active={step?.elements ?? null}
        activeKey={`${activeKey}`}
        lang={lessonLang}
        speed={speed}
        boardStyle={boardStyle}
        autoPlay={autoPlayFlag}
        onDrawDone={() => {
          drawDoneRef.current = true;
          maybeFinish();
        }}
      />

      {/* caption */}
      <div className="rounded-xl border bg-card p-4 text-sm leading-7 sm:text-base" dir={lessonLang === 'ar' ? 'rtl' : 'ltr'} aria-live="polite">
        {captionWords.slice(0, revealed).join(' ')}
        {phase === 'done' && (
          <p className="mt-2 text-xs font-medium text-emerald-600">{tr.endOfLesson}</p>
        )}
      </div>

      {/* controls */}
      <div className="flex items-center justify-center gap-2 sm:gap-3">
        <Button variant="outline" size="icon" onClick={() => jumpTo(curIdx - 1)} disabled={curIdx === 0} aria-label={tr.prev}>
          {tr.dir === 'rtl' ? <ChevronRight className="size-4" /> : <ChevronLeft className="size-4" />}
        </Button>
        <Button variant="outline" size="icon" onClick={() => playStep(curIdx, true)} aria-label={tr.replay}>
          <RotateCcw className="size-4" />
        </Button>
        <Button onClick={handleToggle} size="lg" className="min-w-28" aria-label={phase === 'playing' ? tr.pause : tr.play}>
          {phase === 'playing' ? (
            <>
              <Pause className="size-4" /> {tr.pause}
            </>
          ) : (
            <>
              <Play className="size-4" /> {phase === 'paused' ? tr.play : tr.replay}
            </>
          )}
        </Button>
        <Button variant="outline" size="icon" onClick={() => jumpTo(curIdx + 1)} disabled={curIdx >= steps.length - 1} aria-label={tr.next}>
          {tr.dir === 'rtl' ? <ChevronLeft className="size-4" /> : <ChevronRight className="size-4" />}
        </Button>
      </div>

      {/* ask the tutor */}
      <div className="rounded-xl border bg-card p-3 sm:p-4">
        {qa.length > 0 && (
          <div className="mb-3 max-h-40 space-y-2 overflow-y-auto pe-1">
            {qa.map((item, i) => (
              <div key={i} className="rounded-lg bg-muted/60 p-2.5 text-xs leading-6" dir={lessonLang === 'ar' ? 'rtl' : 'ltr'}>
                <span className="font-bold text-emerald-700">Q: {item.q}</span>
                <br />
                <span className="text-muted-foreground">{item.a}</span>
              </div>
            ))}
          </div>
        )}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            handleAsk();
          }}
        >
          <Input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={tr.askPlaceholder}
            disabled={asking || !lessonId}
            aria-label={tr.ask}
          />
          <Button type="submit" disabled={asking || !question.trim() || !lessonId}>
            {asking ? <Loader2 className="size-4 animate-spin" /> : lessonId ? <Send className="size-4" /> : <Wand2 className="size-4" />}
            <span className="hidden sm:inline">{asking ? tr.thinking : tr.ask}</span>
          </Button>
        </form>
        {!lessonId && <p className="mt-2 text-xs text-muted-foreground">{tr.aiNotice}</p>}
      </div>
    </div>
  );
}

function estimateSilentMs(s: LessonStep): number {
  const words = s.narration.split(/\s+/).filter(Boolean).length;
  return Math.max(3000, words * 400 + 900);
}
