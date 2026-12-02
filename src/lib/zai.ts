import ZAI from 'z-ai-web-dev-sdk';

type ZAIClient = Awaited<ReturnType<typeof ZAI.create>>;
type ChatBody = Parameters<ZAIClient['chat']['completions']['create']>[0];

let instance: ZAIClient | null = null;

/**
 * Get a shared ZAI SDK instance (server-side only).
 *
 * Two ways to configure:
 * 1. Sandbox: a `.z-ai-config` file exists → ZAI.create() reads it (default).
 * 2. External deployment (Vercel etc.): set ZAI_BASE_URL + ZAI_API_KEY env vars
 *    (any OpenAI-compatible endpoint, e.g. https://api.z.ai/api/paas/v4).
 *    Optional: ZAI_MODEL (default glm-4.6), ZAI_VISION_MODEL (default glm-4.6v).
 */
export async function getZAI(): Promise<ZAIClient> {
  if (!instance) {
    const baseUrl = process.env.ZAI_BASE_URL?.replace(/\/+$/, '');
    const apiKey = process.env.ZAI_API_KEY;

    if (baseUrl && apiKey) {
      // External hosting: build the client from env vars and adapt it to a
      // standard OpenAI-compatible API (the SDK's sandbox-only paths don't
      // apply: /chat/completions/vision and the implicit sandbox model).
      const Ctor = ZAI as unknown as new (
        config: Record<string, string>,
      ) => ZAIClient;
      const client = new Ctor({
        baseUrl,
        apiKey,
        chatId: '',
        userId: '',
        token: '',
      });

      const model = process.env.ZAI_MODEL || 'glm-4.6';
      const visionModel = process.env.ZAI_VISION_MODEL || 'glm-4.6v';
      const origCreate = client.chat.completions.create.bind(client);

      const withModel = (body: ChatBody, fallback: string) =>
        origCreate({ ...body, model: body.model || fallback } as ChatBody);

      client.chat.completions.create = (body: ChatBody) =>
        withModel(body, model);
      // Vision: same endpoint, vision-capable model (OpenAI-style image parts).
      client.chat.completions.createVision = (body: ChatBody) =>
        withModel(body, visionModel);

      instance = client;
    } else {
      instance = await ZAI.create();
    }
  }
  return instance;
}
