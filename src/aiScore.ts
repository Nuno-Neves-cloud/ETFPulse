import { ETF, MarketSnapshot } from './marketData';

export type AIScoreInput = {
  fund: Pick<
    ETF,
    | 'symbol'
    | 'name'
    | 'issuer'
    | 'ucits'
    | 'distributionPolicy'
    | 'fundCurrency'
  >;
  snapshot: Pick<
    MarketSnapshot,
    'symbol' | 'currency' | 'latestClose' | 'latestDateLabel'
  > & {
    returns: { days: number; value: number | null }[];
  };
};

export type AIScore = {
  score: number;
  rationale: string;
};

export async function fetchAIScore(input: AIScoreInput): Promise<AIScore> {
  const apiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (!apiBaseUrl) {
    throw new Error('AI scoring is not configured for this app build.');
  }

  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl.replace(/\/$/, '')}/api/ai-score`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  } catch {
    throw new Error('Could not reach the AI scoring service. Check your connection and try again.');
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error('The AI scoring service returned an unreadable response.');
  }

  if (!response.ok) {
    const message =
      typeof payload === 'object' &&
      payload !== null &&
      'error' in payload &&
      typeof payload.error === 'string'
        ? payload.error
        : 'Could not score this ETF right now. Try again.';
    throw new Error(message);
  }

  if (
    typeof payload !== 'object' ||
    payload === null ||
    !('score' in payload) ||
    typeof payload.score !== 'number' ||
    !Number.isInteger(payload.score) ||
    payload.score < 0 ||
    payload.score > 5 ||
    !('rationale' in payload) ||
    typeof payload.rationale !== 'string' ||
    payload.rationale.length === 0
  ) {
    throw new Error('The AI scoring service returned an invalid score.');
  }

  return { score: payload.score, rationale: payload.rationale };
}
