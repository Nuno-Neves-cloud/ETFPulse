type ScoreInput = {
  fund: {
    symbol: string;
    name: string;
    issuer?: string;
    ucits?: boolean;
    distributionPolicy?: string;
    fundCurrency?: string;
  };
  snapshot: {
    symbol: string;
    currency: string;
    latestClose: number;
    latestDateLabel: string;
    returns: { days: number; value: number | null }[];
  };
};

type OpenAIResponse = {
  output?: {
    content?: { type?: string; text?: string }[];
  }[];
};

const SCORE_SCHEMA = {
  type: 'object',
  properties: {
    score: { type: 'integer', minimum: 0, maximum: 5 },
    rationale: { type: 'string', minLength: 1, maxLength: 320 },
  },
  required: ['score', 'rationale'],
  additionalProperties: false,
};

function jsonResponse(body: object, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isScoreInput(value: unknown): value is ScoreInput {
  if (!isRecord(value) || !isRecord(value.fund) || !isRecord(value.snapshot)) {
    return false;
  }

  const { fund, snapshot } = value;
  const returns = snapshot.returns;
  return (
    typeof fund.symbol === 'string' &&
    fund.symbol.length > 0 &&
    fund.symbol.length <= 30 &&
    typeof fund.name === 'string' &&
    fund.name.length > 0 &&
    fund.name.length <= 160 &&
    (fund.issuer === undefined ||
      (typeof fund.issuer === 'string' && fund.issuer.length <= 80)) &&
    (fund.ucits === undefined || typeof fund.ucits === 'boolean') &&
    (fund.distributionPolicy === undefined ||
      (typeof fund.distributionPolicy === 'string' &&
        fund.distributionPolicy.length <= 30)) &&
    (fund.fundCurrency === undefined ||
      (typeof fund.fundCurrency === 'string' && fund.fundCurrency.length <= 8)) &&
    snapshot.symbol === fund.symbol &&
    typeof snapshot.currency === 'string' &&
    snapshot.currency.length <= 8 &&
    typeof snapshot.latestClose === 'number' &&
    Number.isFinite(snapshot.latestClose) &&
    snapshot.latestClose > 0 &&
    typeof snapshot.latestDateLabel === 'string' &&
    snapshot.latestDateLabel.length <= 40 &&
    Array.isArray(returns) &&
    returns.length === 3 &&
    [1, 5, 20].every(
      (days, index) =>
        isRecord(returns[index]) &&
        returns[index].days === days &&
        typeof returns[index].value === 'number' &&
        Number.isFinite(returns[index].value) &&
        returns[index].value >= -100 &&
        returns[index].value <= 1000,
    )
  );
}

function extractScore(payload: OpenAIResponse): unknown {
  for (const item of payload.output ?? []) {
    for (const content of item.content ?? []) {
      if (content.type === 'output_text' && typeof content.text === 'string') {
        try {
          return JSON.parse(content.text);
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Cache-Control': 'no-store',
        },
      });
    }

    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Use POST to request an AI score.' }, 405);
    }

    if (!process.env.OPENAI_API_KEY) {
      return jsonResponse({ error: 'AI scoring is not configured on the server.' }, 503);
    }

    let input: unknown;
    try {
      const body = await request.text();
      if (body.length > 12_000) {
        return jsonResponse({ error: 'The score request is too large.' }, 413);
      }
      input = JSON.parse(body);
    } catch {
      return jsonResponse({ error: 'The request body must be valid JSON.' }, 400);
    }

    if (!isScoreInput(input)) {
      return jsonResponse({ error: 'The ETF data is incomplete or invalid.' }, 400);
    }

    let response: Response;
    try {
      response = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || 'gpt-6-luna',
          store: false,
          max_output_tokens: 300,
          input: [
            {
              role: 'system',
              content:
                'Assess only the ETF metadata and recent price returns provided by the user. Return a 0 to 5 integer score for how favorable the observed data looks: 0 very unfavorable, 1 unfavorable, 2 somewhat weak, 3 mixed, 4 favorable, 5 very favorable. Do not infer holdings, fees, risk, performance history beyond these supplied returns, or future returns. Do not make a buy/sell recommendation. Explain the score briefly using only supplied facts.',
            },
            { role: 'user', content: JSON.stringify(input) },
          ],
          text: {
            format: {
              type: 'json_schema',
              name: 'etf_score',
              strict: true,
              schema: SCORE_SCHEMA,
            },
          },
        }),
      });
    } catch {
      return jsonResponse({ error: 'Could not reach the OpenAI scoring service.' }, 502);
    }

    if (!response.ok) {
      return jsonResponse(
        { error: 'OpenAI could not score this ETF. Try again later.' },
        502,
      );
    }

    let payload: OpenAIResponse;
    try {
      payload = (await response.json()) as OpenAIResponse;
    } catch {
      return jsonResponse({ error: 'OpenAI returned an unreadable score.' }, 502);
    }

    const result = extractScore(payload);
    if (
      !isRecord(result) ||
      typeof result.score !== 'number' ||
      !Number.isInteger(result.score) ||
      result.score < 0 ||
      result.score > 5 ||
      typeof result.rationale !== 'string' ||
      result.rationale.length === 0 ||
      result.rationale.length > 320
    ) {
      return jsonResponse({ error: 'OpenAI returned an invalid score.' }, 502);
    }

    return jsonResponse({ score: result.score, rationale: result.rationale });
  },
};
