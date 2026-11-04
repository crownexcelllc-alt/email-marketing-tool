import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { AppException } from '../../../common/exceptions/app.exception';
import { AI_CONFIG, isAiEnabled } from '../constants/inbox.enums';

/** One turn of the conversation handed to the model for context. */
export interface AiThreadTurn {
  role: 'prospect' | 'us';
  text: string;
}

/**
 * Drafts reply suggestions through any OpenAI-compatible Chat Completions API.
 * Groq is the default (fast, free tier); switching to Gemini/OpenAI/etc. is just
 * a matter of changing AI_BASE_URL / AI_MODEL / AI_API_KEY — no code change.
 */
@Injectable()
export class AiReplyService {
  private readonly logger = new Logger(AiReplyService.name);

  get enabled(): boolean {
    return isAiEnabled();
  }

  /**
   * Returns a suggested reply body for a prospect thread. Throws a clear,
   * human-readable error when AI is not configured or the provider fails.
   */
  async suggestReply(params: {
    subject: string;
    turns: AiThreadTurn[];
    instruction?: string;
  }): Promise<string> {
    if (!this.enabled) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'AI_NOT_CONFIGURED',
        'AI replies are not set up yet. Add an AI_API_KEY to enable suggestions.',
      );
    }

    const transcript = params.turns
      .map((turn) => `${turn.role === 'prospect' ? 'Prospect' : 'Us'}: ${turn.text}`)
      .join('\n\n');

    const systemPrompt =
      `You are a sales rep for ${AI_CONFIG.brandName} replying to a prospect who ` +
      `answered a cold outreach email. Write a concise, friendly, professional ` +
      `reply that moves the conversation forward (answer their question, propose a ` +
      `next step such as a quick call). Plain text only, no subject line, no ` +
      `placeholders like [Name]. Keep it under 120 words and sign off as ${AI_CONFIG.brandName}.`;

    const userPrompt =
      `Email subject: ${params.subject || '(no subject)'}\n\n` +
      `Conversation so far:\n${transcript}\n\n` +
      `${params.instruction ? `Extra instruction: ${params.instruction}\n\n` : ''}` +
      `Write only the reply body.`;

    const content = await this.chat([
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ]);

    const reply = content.trim();
    if (!reply) {
      throw new AppException(
        HttpStatus.BAD_GATEWAY,
        'AI_EMPTY_RESPONSE',
        'The AI did not return a suggestion. Please try again.',
      );
    }
    return reply;
  }

  /** Low-level call to the OpenAI-compatible chat completions endpoint. */
  private async chat(
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  ): Promise<string> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), AI_CONFIG.timeoutMs);

    try {
      const response = await fetch(`${AI_CONFIG.baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${AI_CONFIG.apiKey}`,
        },
        body: JSON.stringify({
          model: AI_CONFIG.model,
          messages,
          temperature: 0.6,
          max_tokens: AI_CONFIG.maxTokens,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        this.logger.warn(`AI provider ${response.status}: ${detail.slice(0, 300)}`);
        throw new AppException(
          HttpStatus.BAD_GATEWAY,
          'AI_PROVIDER_ERROR',
          'The AI service could not be reached. Please try again in a moment.',
        );
      }

      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return data.choices?.[0]?.message?.content ?? '';
    } catch (error) {
      if (error instanceof AppException) {
        throw error;
      }
      const aborted = error instanceof Error && error.name === 'AbortError';
      throw new AppException(
        HttpStatus.BAD_GATEWAY,
        aborted ? 'AI_TIMEOUT' : 'AI_PROVIDER_ERROR',
        aborted
          ? 'The AI service took too long to respond. Please try again.'
          : 'The AI service could not be reached. Please try again in a moment.',
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
