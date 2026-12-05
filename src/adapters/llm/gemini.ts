import type { DraftPromptInput, GeneratedDraft, LlmProvider } from './interface.js';
import { GeneratedDraftSchema, buildDraftPrompt } from './interface.js';

/** Google Gemini generateContent with JSON output; the reply is zod-validated. */
export class GeminiProvider implements LlmProvider {
  readonly id = 'gemini' as const;

  constructor(
    private readonly apiKey: string,
    private readonly model: string = 'gemini-2.0-flash',
    private readonly fetchFn: typeof fetch = fetch,
  ) {
    if (!apiKey) throw new Error('Gemini provider requires GEMINI_API_KEY in .env');
  }

  async generateDraft(input: DraftPromptInput): Promise<GeneratedDraft> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent?key=${this.apiKey}`;
    const res = await this.fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: buildDraftPrompt(input) }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
    });
    if (!res.ok) throw new Error(`Gemini API ${res.status}: ${await res.text()}`);
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('');
    if (!text) throw new Error('Gemini API returned no content');
    return GeneratedDraftSchema.parse(JSON.parse(text));
  }
}
