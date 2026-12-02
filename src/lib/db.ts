import { PrismaClient } from '@prisma/client'

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
  schemaReady: Promise<void> | undefined
}

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: ['query'],
  })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db

/**
 * Ensure the SQLite tables exist (no-op when they already exist).
 *
 * Needed on ephemeral hosts (e.g. Vercel with DATABASE_URL=file:/tmp/dev.db):
 * the file starts empty on every cold start, so we create the tables in code
 * instead of relying on a migration step. Errors are swallowed — the app
 * degrades gracefully when the database is unavailable.
 */
export async function ensureSchema(): Promise<void> {
  if (!globalForPrisma.schemaReady) {
    globalForPrisma.schemaReady = (async () => {
      try {
        await db.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS "Lesson" (
            "id" TEXT NOT NULL PRIMARY KEY,
            "title" TEXT NOT NULL,
            "topic" TEXT NOT NULL,
            "language" TEXT NOT NULL DEFAULT 'ar',
            "sourceKind" TEXT,
            "sourceName" TEXT,
            "sourceText" TEXT,
            "script" TEXT NOT NULL,
            "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
          )
        `)
        await db.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS "LessonMessage" (
            "id" TEXT NOT NULL PRIMARY KEY,
            "lessonId" TEXT NOT NULL,
            "role" TEXT NOT NULL,
            "text" TEXT NOT NULL,
            "stepJson" TEXT,
            "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY ("lessonId") REFERENCES "Lesson" ("id")
              ON DELETE CASCADE ON UPDATE CASCADE
          )
        `)
        await db.$executeRawUnsafe(
          `CREATE INDEX IF NOT EXISTS "LessonMessage_lessonId_idx" ON "LessonMessage"("lessonId")`,
        )
      } catch (err) {
        console.error('ensureSchema failed:', err)
      }
    })()
  }
  return globalForPrisma.schemaReady
}
