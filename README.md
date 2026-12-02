# سبورة | Saboura — AI Whiteboard Tutor

**The AI tutor that draws while it explains** — inspired by [PenPal](https://penpal-learn.com/learn), built as an open, self-hostable version.

Ask about anything (or upload a PDF / a photo of a lesson) and Saboura plans a lesson, then **draws it stroke-by-stroke on a live whiteboard** while narrating every part out loud — labelled diagrams, processes, step-by-step math and graphs, in **Arabic and English**.

## Features

- **Live whiteboard**: every step is drawn incrementally (animated SVG strokes with a moving pen), exactly like a teacher writing on a board
- **Voice narration**: synced with the drawing (device voice by default for proper Arabic pronunciation; optional AI voice)
- **File upload**: PDFs (text extraction) and images (vision model reads the material) become full lessons
- **Ask the tutor**: interrupt anytime with follow-up questions — the tutor answers and draws on the same board
- **Arabic + English**: RTL/LTR interface, Arabic board labels and narration
- **Playback controls**: play/pause, step navigation, replay, speed (0.75x–1.5x), mute
- **Board styles**: paper (light) and chalkboard (dark)
- **Saved lessons**: every lesson is stored and can be reopened from "Your recent lessons"

## How it works

1. **Plan** — an LLM turns your topic/file into a lesson plan (title + narration for 6–9 steps + a spatial layout plan per step)
2. **Draw** — each step's board elements are generated in parallel as a small JSON "drawing program" (line/arrow/circle/ellipse/rect/path/text on a 900×560 canvas), validated and sanitized
3. **Play** — the frontend animates strokes progressively (stroke-dash technique), narrates with TTS, and advances when both finish

## Tech stack

- Next.js 16 (App Router) + TypeScript
- Tailwind CSS 4 + shadcn/ui
- Prisma ORM + SQLite (lessons storage)
- z-ai-web-dev-sdk (server-side): LLM planning/drawing, Vision for images, TTS for narration

## Getting started

```bash
bun install
# set DATABASE_URL in .env
echo 'DATABASE_URL=file:./db/custom.db' > .env
bun run db:push
bun run dev
```

Open http://localhost:3000

## Deploying to Vercel

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fabc-pharma-yahya%2Fsaboura-ai-tutor&env=ZAI_BASE_URL,ZAI_API_KEY,DATABASE_URL&project-name=saboura&repository-name=saboura-ai-tutor)

Or import the repo into Vercel manually, then set these environment variables:

| Variable | Value | Notes |
| --- | --- | --- |
| `DATABASE_URL` | `file:/tmp/dev.db` | SQLite on `/tmp` — **ephemeral**: saved lessons reset on redeploy/cold start. For persistence switch the Prisma datasource to Turso/libSQL or Postgres. |
| `ZAI_BASE_URL` | e.g. `https://api.z.ai/api/paas/v4` | Any OpenAI-compatible chat endpoint (`{base}/chat/completions`). |
| `ZAI_API_KEY` | your API key | Key for the endpoint above (e.g. a [Z.ai API key](https://z.ai/manage-api-key/api-key-list)). |
| `ZAI_MODEL` | `glm-4.6` | Optional — chat model override. |
| `ZAI_VISION_MODEL` | `glm-4.6v` | Optional — vision model override (used for image uploads). |

Notes:

- `prisma generate` runs automatically on install (`postinstall`), and the SQLite tables are created on first use (`ensureSchema` in `src/lib/db.ts`) — no migration step needed on the host.
- Chat + vision go to the configured endpoint. The optional AI TTS voice is z.ai-specific; **device voice (browser `speechSynthesis`) is the default** and works everywhere, so Arabic narration is unaffected.
- Inside the z.ai sandbox (or any host with a `.z-ai-config` file), no env vars are needed — the SDK picks up the local config automatically.

## Project structure

```
src/
  app/
    page.tsx                 # single-page app: home + lesson views
    api/lessons/             # create/list/get lessons, follow-up ask
    api/tts/                 # text-to-speech endpoint (cached)
  components/
    BoardCanvas.tsx          # the whiteboard (committed + animated layers)
    HomeView.tsx             # topic input, upload, recent lessons
    LessonView.tsx           # playback engine + controls + ask bar
  lib/
    board-anim.ts            # stroke-by-stroke animation engine
    lesson-prompt.ts         # two-phase LLM prompts + JSON repair
    script-guard.ts          # sanitize/validate generated drawings
    extract.ts               # PDF text + image understanding
```

## Notes

- AI-generated explanations can contain mistakes — always double-check important facts.
- Max upload size: 8 MB per file.
