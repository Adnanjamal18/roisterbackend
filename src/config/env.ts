import dotenv from 'dotenv';

dotenv.config();

function resolveLlmBaseUrl(apiKey: string, explicitBaseUrl?: string): string {
  if (explicitBaseUrl && explicitBaseUrl.trim().length > 0) {
    return explicitBaseUrl.trim();
  }
  if (apiKey.startsWith('xai-')) {
    return 'https://api.x.ai/v1';
  }
  if (apiKey.startsWith('gsk_')) {
    return 'https://api.groq.com/openai/v1';
  }
  return 'https://api.openai.com/v1';
}

function resolveLlmModel(apiKey: string, explicitModel?: string): string {
  if (explicitModel && explicitModel.trim().length > 0) {
    return explicitModel.trim();
  }
  if (apiKey.startsWith('xai-')) {
    return 'grok-3-mini';
  }
  if (apiKey.startsWith('gsk_')) {
    return 'openai/gpt-oss-120b';
  }
  return 'gpt-4o-mini';
}

const llmApiKey = process.env.LLM_API_KEY?.trim() || '';

export const env = {
  port: Number(process.env.PORT || 4000),
  databaseUrl: process.env.DATABASE_URL || '',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:3000',
  llmApiKey,
  llmBaseUrl: resolveLlmBaseUrl(llmApiKey, process.env.LLM_BASE_URL),
  llmModel: resolveLlmModel(llmApiKey, process.env.LLM_MODEL),
};

