import { z } from 'zod';

export const GeneratedDraftSchema = z.object({
  caption: z.string().min(1).max(2200),
  hashtags: z.array(z.string()).max(30),
  promotional: z.boolean(),
  rationale: z.string().default(''),
});
export type GeneratedDraft = z.infer<typeof GeneratedDraftSchema>;

export interface DraftPromptInput {
  brandName: string;
  tone: string;
  topic: string;
  rationale: string;
  maxHashtags: number;
  productNames: string[];
}

export interface LlmProvider {
  readonly id: 'openai' | 'gemini' | 'mock';
  generateDraft(input: DraftPromptInput): Promise<GeneratedDraft>;
}

export function buildDraftPrompt(input: DraftPromptInput): string {
  return [
    `You write Instagram captions for ${input.brandName}, a small clothing brand.`,
    `Brand tone: ${input.tone}.`,
    `Topic: ${input.topic}`,
    input.rationale ? `Why now: ${input.rationale}` : '',
    input.productNames.length ? `Products you may reference: ${input.productNames.slice(0, 8).join('; ')}` : '',
    `Rules: at most ${input.maxHashtags} hashtags; plain confident voice; no hype, no fake urgency,`,
    `no medical/political/religious content; if the caption promotes a product or offer set`,
    `"promotional": true and include "#ad" in the caption.`,
    `Reply with JSON only: {"caption": string, "hashtags": string[], "promotional": boolean, "rationale": string}`,
  ]
    .filter(Boolean)
    .join('\n');
}
