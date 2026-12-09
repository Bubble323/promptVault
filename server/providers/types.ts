export const PROVIDER_IDS = ['gemini', 'groq', 'openai', 'deepseek'] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

export interface AiProvider {
  /** Wire-safe provider label; never a key slot. */
  readonly id: string;
  /** Internal slot labels, one per key. */
  readonly slots: readonly string[];
  isConfigured(): boolean;
  /** Returns model text or throws ProviderError. */
  request(slot: string, promptText: string, schema: unknown): Promise<string>;
  readonly model: string;
}
