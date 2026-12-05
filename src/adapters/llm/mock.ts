import type { DraftPromptInput, GeneratedDraft, LlmProvider } from './interface.js';

/** Deterministic LLM stand-in for tests and dry-runs. No network. */
export class MockLlmProvider implements LlmProvider {
  readonly id = 'mock' as const;
  failNext = false;

  async generateDraft(input: DraftPromptInput): Promise<GeneratedDraft> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('Mock LLM failure (injected)');
    }
    const product = input.productNames[0];
    const caption = product
      ? `${input.topic} — built around the ${product}. Cut clean, finished properly, made to be worn on repeat.`
      : `${input.topic} — considered pieces, honest fabric, nothing loud. The ${input.brandName} way.`;
    return {
      caption,
      hashtags: ['#streetwear', '#capsulewardrobe'],
      promotional: Boolean(product),
      rationale: `Mock draft for topic "${input.topic}"`,
    };
  }
}
