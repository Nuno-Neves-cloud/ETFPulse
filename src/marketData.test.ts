import { fetchMarketSnapshot, formatReturn } from './marketData';

describe('fetchMarketSnapshot', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('returns the latest close and 1-, 5-, and 20-day changes for AI scoring', async () => {
    const closes = Array<number>(21).fill(100);
    closes[20] = 102;
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(createChartResponse(closes));

    const snapshot = await fetchMarketSnapshot({ symbol: 'SXR8.DE', name: 'S&P 500 ETF' });

    expect(snapshot.currency).toBe('EUR');
    expect(snapshot.latestClose).toBe(102);
    expect(snapshot.returns.map((item) => item.days)).toEqual([1, 5, 20]);
    snapshot.returns.forEach((item) => {
      expect(item.value).toBeCloseTo(2);
      expect(item.previousClose).toBe(100);
      expect(item.previousDateLabel).toBeTruthy();
    });
  });

  test('rejects history that is too short to calculate the 20-day change', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          chart: {
            result: [
              {
                meta: { currency: 'EUR' },
                timestamp: [1, 2, 3],
                indicators: { quote: [{ close: [100, 101, 102] }] },
              },
            ],
          },
        }),
        { status: 200 },
      ),
    );

    await expect(
      fetchMarketSnapshot({ symbol: 'SXR8.DE', name: 'S&P 500 ETF' }),
    ).rejects.toThrow('Not enough daily price history');
  });
});

describe('market-data formatting', () => {
  test.each([
    [1.234, '+1.23%'],
    [0, '0.00%'],
    [-1.234, '-1.23%'],
    [null, '—'],
  ])('formats return %s as %s', (value, expected) => {
    expect(formatReturn(value)).toBe(expected);
  });
});

function createChartResponse(closes: number[]): Response {
  const firstTimestamp = Date.UTC(2025, 0, 1) / 1000;

  return new Response(
    JSON.stringify({
      chart: {
        result: [
          {
            meta: { currency: 'EUR', exchangeTimezoneName: 'UTC' },
            timestamp: closes.map((_, index) => firstTimestamp + index * 86400),
            indicators: { quote: [{ close: closes }] },
          },
        ],
      },
    }),
    { status: 200 },
  );
}
