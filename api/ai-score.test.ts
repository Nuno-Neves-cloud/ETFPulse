import handler from './ai-score';

const validInput = {
  fund: {
    symbol: 'SXR8.DE',
    name: 'S&P 500 UCITS ETF',
    issuer: 'iShares',
    ucits: true,
  },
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

describe('Vercel AI score endpoint', () => {
  const originalApiKey = process.env.OPENAI_API_KEY;
  const originalModel = process.env.OPENAI_MODEL;

  beforeEach(() => {
    process.env.OPENAI_API_KEY = 'test-key';
    delete process.env.OPENAI_MODEL;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalApiKey === undefined) {
      delete process.env.OPENAI_API_KEY;
    } else {
      process.env.OPENAI_API_KEY = originalApiKey;
    }
    if (originalModel === undefined) {
      delete process.env.OPENAI_MODEL;
    } else {
      process.env.OPENAI_MODEL = originalModel;
    }
  });

  test('rejects an invalid ETF request without calling OpenAI', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch');

    const response = await handler.fetch(
      new Request('https://etfpulse.example/api/ai-score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...validInput, snapshot: { ...validInput.snapshot, symbol: 'OTHER' } }),
      }),
    );

    expect(response.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  test('allows browser preflight requests', async () => {
    const response = await handler.fetch(
      new Request('https://etfpulse.example/api/ai-score', { method: 'OPTIONS' }),
    );

    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Methods')).toBe('POST, OPTIONS');
  });

  test('returns a validated score and limits the model to supplied data', async () => {
    process.env.OPENAI_MODEL = 'gpt-test-model';
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          output: [
            {
              content: [
                {
                  type: 'output_text',
                  text: JSON.stringify({ score: 5, rationale: 'Recent returns are positive.' }),
                },
              ],
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const response = await handler.fetch(
      new Request('https://etfpulse.example/api/ai-score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(validInput),
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      score: 5,
      rationale: 'Recent returns are positive.',
    });
    const [, options] = fetch.mock.calls[0];
    expect(options?.headers).toMatchObject({ Authorization: 'Bearer test-key' });
    expect(JSON.parse(String(options?.body))).toMatchObject({
      model: 'gpt-test-model',
      text: { format: { type: 'json_schema' } },
    });
  });

  test('rejects out-of-range scores from the model', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          output: [
            {
              content: [
                {
                  type: 'output_text',
                  text: JSON.stringify({ score: 6, rationale: 'Out of range.' }),
                },
              ],
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const response = await handler.fetch(
      new Request('https://etfpulse.example/api/ai-score', {
        method: 'POST',
        body: JSON.stringify(validInput),
      }),
    );

    expect(response.status).toBe(502);
  });
});
