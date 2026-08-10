/**
 * وُصلة — AI Gateway
 * بوابة الذكاء الاصطناعي الموحدة — تدعم OpenAI, Lovable, وأي مزود آخر
 */

export interface AIConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  maxTokens: number;
  temperature: number;
}

export const DEFAULT_AI_CONFIG: AIConfig = {
  apiKey: process.env.AI_API_KEY || "",
  baseUrl: process.env.AI_API_URL || "https://api.openai.com/v1",
  model: "gpt-4o",
  maxTokens: 2048,
  temperature: 0.3,
};

export interface AIMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface AICompletionOptions {
  messages: AIMessage[];
  temperature?: number;
  maxTokens?: number;
  responseFormat?: "text" | "json";
}

export interface AICompletionResult {
  content: string;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
}

export class AIGateway {
  private config: AIConfig;

  constructor(config: Partial<AIConfig> = {}) {
    this.config = { ...DEFAULT_AI_CONFIG, ...config };
  }

  async complete(options: AICompletionOptions): Promise<AICompletionResult> {
    const { messages, temperature, maxTokens, responseFormat } = options;

    const body: Record<string, unknown> = {
      model: this.config.model,
      messages,
      temperature: temperature ?? this.config.temperature,
      max_tokens: maxTokens ?? this.config.maxTokens,
    };

    if (responseFormat === "json") {
      body.response_format = { type: "json_object" };
    }

    try {
      const res = await fetch(`${this.config.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.config.apiKey}`,
        },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const err = await res.text();
        console.error("[AI Gateway] API error:", err);
        return { content: "", usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 } };
      }

      const data = await res.json();
      return {
        content: data.choices?.[0]?.message?.content || "",
        usage: {
          promptTokens: data.usage?.prompt_tokens || 0,
          completionTokens: data.usage?.completion_tokens || 0,
          totalTokens: data.usage?.total_tokens || 0,
        },
      };
    } catch (error) {
      console.error("[AI Gateway] Request failed:", error);
      return { content: "", usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 } };
    }
  }

  /** Quick helper for single-turn prompts */
  async ask(systemPrompt: string, userPrompt: string): Promise<string> {
    const result = await this.complete({
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    });
    return result.content;
  }

  /** Parse structured JSON response */
  async askJSON<T>(systemPrompt: string, userPrompt: string): Promise<T | null> {
    const result = await this.complete({
      messages: [
        { role: "system", content: `${systemPrompt}\n\nRespond in JSON format only.` },
        { role: "user", content: userPrompt },
      ],
      responseFormat: "json",
      temperature: 0.1,
    });
    try {
      return JSON.parse(result.content) as T;
    } catch {
      console.error("[AI Gateway] Failed to parse JSON response:", result.content);
      return null;
    }
  }
}

export const defaultAI = new AIGateway();
