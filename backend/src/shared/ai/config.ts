import type { Bindings } from '../types/env';

export interface AiConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
}

const DEFAULT_BASE_URL = 'https://api.inferhub.dev';
// Model yang tersedia dan mendukung input gambar di InferHub. `cb/...`
// pernah tidak punya provider aktif (`no_capacity`), jadi default-nya cbcn.
const DEFAULT_MODEL = 'cbcn/deepseek-v4.1-flash';

export function getAiConfig(env: Bindings): AiConfig | null {
  const apiKey = env.AI_API_KEY?.trim();
  if (!apiKey) return null;
  const configuredModel = env.AI_MODEL?.trim();
  // Model lama `cb/...` sedang tanpa provider aktif; pakai alias cbcn yang
  // mendukung gambar dan tetap kompatibel dengan konfigurasi yang ada.
  const model =
    !configuredModel || configuredModel === 'cb/deepseek-v4.1-flash'
      ? DEFAULT_MODEL
      : configuredModel;
  return {
    apiKey,
    baseUrl: (env.AI_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, ''),
    model,
  };
}
