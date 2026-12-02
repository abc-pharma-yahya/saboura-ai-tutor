// File content extraction for uploaded material (server-side only)

/** Extract text from a PDF buffer, capped to the first ~20 pages of content. */
export async function extractPdfText(buffer: Buffer): Promise<string> {
  // unpdf is serverless-friendly (bundles pdfjs, no worker resolution issues)
  const { extractText, getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const { text } = await extractText(pdf, { mergePages: true });
  const merged = (typeof text === 'string' ? text : Array.isArray(text) ? text.join('\n\n') : '')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return merged;
}

/** Ask the vision model to transcribe/describe an uploaded image for teaching. */
export async function describeImage(
  base64: string,
  mimeType: string,
  language: 'ar' | 'en'
): Promise<string> {
  const { getZAI } = await import('./zai');
  const zai = await getZAI();
  const instruction =
    language === 'ar'
      ? 'هذه مادة دراسية رفعها طالب. اكتب وصفاً تفصيلياً منظم للمحتوى التعليمي في الصورة: كل النصوص الموجودة فيها حرفياً، والمخططات والأشكال وما تمثله، والأسئلة أو المسائل إن وجدت. اكتبه كنص مضغوط يصلح لتدريس منه.'
      : 'This is study material uploaded by a student. Write a detailed structured description of the educational content in the image: all text verbatim, diagrams and shapes and what they represent, any questions or problems. Output compact teaching-ready text.';
  const response = await zai.chat.completions.createVision({
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: instruction },
          { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64}` } },
        ],
      },
    ],
    thinking: { type: 'disabled' },
  });
  return response.choices[0]?.message?.content?.trim() || '';
}
