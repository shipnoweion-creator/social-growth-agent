import type { DraftPromptInput, GeneratedDraft, LlmProvider } from './interface.js';
import { GeneratedDraftSchema, buildDraftPrompt } from './interface.js';

/** OpenAI chat completions with JSON mode; the reply is zod-validated. */
export class OpenAiProvider implements LlmProvider {
  readonly id = 'openai' as const;

  constructor(
    private readonly apiKey: string,
    private readonly model: string = 'gpt-4o-mini',
    private readonly fetchFn: typeof fetch = fetch,
  ) {
    if (!apiKey) throw new Error('OpenAI provider requires OPENAI_API_KEY in .env');
  }

  async generateDraft(input: DraftPromptInput): Promise<GeneratedDraft> {
    const res = await this.fetchFn('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({
        model: this.model,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: 'You are a careful social copywriter. Output JSON only.' },
          { role: 'user', content: buildDraftPrompt(input) },
        ],
      }),
    });
    if (!res.ok) throw new Error(`OpenAI API ${res.status}: ${await res.text()}`);
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new Error('OpenAI API returned no content');
    return GeneratedDraftSchema.parse(JSON.parse(content));
  }
}
