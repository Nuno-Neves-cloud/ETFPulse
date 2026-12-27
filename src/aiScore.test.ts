import { fetchAIScore, AIScoreInput } from './aiScore';

const scoreInput: AIScoreInput = {
  fund: { symbol: 'SXR8.DE', name: 'S&P 500 UCITS ETF', issuer: 'iShares' },
  snapshot: {
    symbol: 'SXR8.DE',
    currency: 'EUR',
    latestClose: 500,
    latestDateLabel: 'Dec 27, 2026',
    returns: [
      { days: 1, value: 0.2 },
      { days: 5, value: 1.1 },
      { days: 20, value: 2.4 },
    ],
  },
};

describe('fetchAIScore', () => {
  const originalBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL;

  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_BASE_URL = 'https://etfpulse.example/';
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalBaseUrl === undefined) {
      delete process.env.EXPO_PUBLIC_API_BASE_URL;
    } else {
      process.env.EXPO_PUBLIC_API_BASE_URL = originalBaseUrl;
    }
  });

  test('posts ETF data to the configured scoring endpoint and accepts a 0-to-5 score', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ score: 0, rationale: 'Recent returns are weak.' }), {
        status: 200,
      }),
    );

    await expect(fetchAIScore(scoreInput)).resolves.toEqual({
      score: 0,
      rationale: 'Recent returns are weak.',
    });
    expect(fetch).toHaveBeenCalledWith(
      'https://etfpulse.example/api/ai-score',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  test('rejects a service response outside the 0-to-5 range', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ score: 6, rationale: 'Out of range.' }), {
        status: 200,
      }),
    );

    await expect(fetchAIScore(scoreInput)).rejects.toThrow('returned an invalid score');
  });

  test('surfaces scoring service errors', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'AI scoring is not configured on the server.' }), {
        status: 503,
      }),
    );

    await expect(fetchAIScore(scoreInput)).rejects.toThrow(
      'AI scoring is not configured on the server.',
    );
  });
});
