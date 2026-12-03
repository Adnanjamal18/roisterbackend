import OpenAI from 'openai';
import { env } from '../config/env';
import { GeneratedPrompts, LlmFitDecision } from '../types/qualification';

export interface CompanyEvaluationInput {
  key: string;
  companyName: string;
  industry: string;
  employeeCount: string;
  location: string;
  description: string;
}

export interface TitleEvaluationInput {
  key: string;
  title: string;
}

export interface ILlmService {
  generatePromptsFromIcp(icpText: string): Promise<GeneratedPrompts>;
  evaluateCompanyFitBatch(
    companyFitPrompt: string,
    companies: CompanyEvaluationInput[]
  ): Promise<LlmFitDecision[]>;
  evaluateTitleFitBatch(
    titleFitPrompt: string,
    titles: TitleEvaluationInput[]
  ): Promise<LlmFitDecision[]>;
}

export class LlmService implements ILlmService {
  private client: OpenAI | null = null;

  private getClient(): OpenAI {
    if (!env.llmApiKey) {
      throw new Error(
        'LLM_API_KEY is not configured in backend/.env. Please add your Groq, xAI Grok, or OpenAI API key.'
      );
    }
    if (!this.client) {
      this.client = new OpenAI({
        apiKey: env.llmApiKey,
        baseURL: env.llmBaseUrl,
      });
    }
    return this.client;
  }

  async generatePromptsFromIcp(icpText: string): Promise<GeneratedPrompts> {
    if (!env.llmApiKey) {
      return this.buildFallbackPrompts(icpText);
    }

    const systemPrompt = `You are a B2B outbound sales strategist. Given an Ideal Customer Profile (ICP) document, write two clear, practical evaluation prompts:
1. "companyFitPrompt": Criteria to classify whether a company is a "fit" or "no_fit" based on industry/niche, employee count/headcount, target geography/location, and company description. IMPORTANT: CSV data uses LinkedIn-style industry tags (e.g., "it services and it consulting", "market research", "management consulting", "software development", "marketing and advertising") and ranges like "51-200". Instruct the evaluator to match semantically (including equivalent/related industries and overlapping headcount ranges like "51-200" for "51-100, 101-200"), rather than requiring exact literal string matches.
2. "titleFitPrompt": Criteria to classify whether a lead's job title is a "fit" or "no_fit" based on the target buyer / decision-maker titles and seniority in the ICP (including equivalent or closely related leadership/decision-maker titles).

Return ONLY valid JSON with keys "companyFitPrompt" and "titleFitPrompt" (strings).`;

    const response = await this.callWithRetry(async () => {
      const completion = await this.getClient().chat.completions.create({
        model: env.llmModel,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: `ICP Document:\n\n${icpText.slice(0, 12000)}` },
        ],
      });
      return completion.choices[0]?.message?.content || '{}';
    });

    const parsed = this.safeJsonParse<{ companyFitPrompt?: string; titleFitPrompt?: string }>(response);
    if (!parsed?.companyFitPrompt || !parsed?.titleFitPrompt) {
      return this.buildFallbackPrompts(icpText);
    }

    return {
      companyFitPrompt: parsed.companyFitPrompt.trim(),
      titleFitPrompt: parsed.titleFitPrompt.trim(),
    };
  }

  async evaluateCompanyFitBatch(
    companyFitPrompt: string,
    companies: CompanyEvaluationInput[]
  ): Promise<LlmFitDecision[]> {
    if (companies.length === 0) return [];

    const systemPrompt = `You are a lead qualification engine. Evaluate each company against the Company Fit criteria below.

Company Fit Criteria:
${companyFitPrompt}

For each company item, decide "fit" or "no_fit" and give a brief 1-sentence reason.
Return ONLY valid JSON in this exact shape:
{
  "results": [
    { "key": "<exact key from input>", "fit": "fit" | "no_fit", "reason": "<short reason>" }
  ]
}`;

    const payload = companies.map((c) => ({
      key: c.key,
      companyName: c.companyName,
      industry: c.industry,
      employeeCount: c.employeeCount,
      location: c.location,
      description: c.description.slice(0, 400),
    }));

    const raw = await this.callWithRetry(async () => {
      const completion = await this.getClient().chat.completions.create({
        model: env.llmModel,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: JSON.stringify({ companies: payload }) },
        ],
      });
      return completion.choices[0]?.message?.content || '{"results":[]}';
    });

    const parsed = this.safeJsonParse<{ results?: Array<{ key: string; fit: string; reason?: string }> }>(raw);
    const map = new Map<string, LlmFitDecision>();

    for (const item of parsed?.results || []) {
      if (item && item.key) {
        map.set(item.key, {
          key: item.key,
          fit: item.fit === 'fit' ? 'fit' : 'no_fit',
          reason: item.reason || '',
        });
      }
    }

    return companies.map(
      (c) =>
        map.get(c.key) || {
          key: c.key,
          fit: 'no_fit',
          reason: 'No classification returned by model',
        }
    );
  }

  async evaluateTitleFitBatch(
    titleFitPrompt: string,
    titles: TitleEvaluationInput[]
  ): Promise<LlmFitDecision[]> {
    if (titles.length === 0) return [];

    const systemPrompt = `You are a lead qualification engine. Evaluate each job title against the Title Fit criteria below.

Title Fit Criteria:
${titleFitPrompt}

For each job title item, decide "fit" or "no_fit" and give a brief 1-sentence reason.
Return ONLY valid JSON in this exact shape:
{
  "results": [
    { "key": "<exact key from input>", "fit": "fit" | "no_fit", "reason": "<short reason>" }
  ]
}`;

    const raw = await this.callWithRetry(async () => {
      const completion = await this.getClient().chat.completions.create({
        model: env.llmModel,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: JSON.stringify({ titles }) },
        ],
      });
      return completion.choices[0]?.message?.content || '{"results":[]}';
    });

    const parsed = this.safeJsonParse<{ results?: Array<{ key: string; fit: string; reason?: string }> }>(raw);
    const map = new Map<string, LlmFitDecision>();

    for (const item of parsed?.results || []) {
      if (item && item.key) {
        map.set(item.key, {
          key: item.key,
          fit: item.fit === 'fit' ? 'fit' : 'no_fit',
          reason: item.reason || '',
        });
      }
    }

    return titles.map(
      (t) =>
        map.get(t.key) || {
          key: t.key,
          fit: 'no_fit',
          reason: 'No classification returned by model',
        }
    );
  }

  private buildFallbackPrompts(icpText: string): GeneratedPrompts {
    const snippet = icpText.slice(0, 1200);
    return {
      companyFitPrompt: `Evaluate whether the company matches the Ideal Customer Profile (industry, niche, headcount/employee count, target location, and business description). Mark as "fit" only if the company aligns with the ICP.\n\nICP Reference:\n${snippet}`,
      titleFitPrompt: `Evaluate whether the lead's job title matches the target decision-makers / buyer titles in the Ideal Customer Profile. Mark as "fit" for matching or equivalent decision-maker roles, and "no_fit" otherwise.\n\nICP Reference:\n${snippet}`,
    };
  }

  private safeJsonParse<T>(raw: string): T | null {
    try {
      return JSON.parse(raw) as T;
    } catch {
      const match = raw.match(/\{[\s\S]*\}/);
      if (!match) return null;
      try {
        return JSON.parse(match[0]) as T;
      } catch {
        return null;
      }
    }
  }

  private async callWithRetry<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await fn();
      } catch (err: unknown) {
        lastError = err;
        if (attempt === maxRetries) break;
        const delayMs = 1000 * Math.pow(2, attempt);
        await new Promise((res) => setTimeout(res, delayMs));
      }
    }
    throw lastError;
  }
}

