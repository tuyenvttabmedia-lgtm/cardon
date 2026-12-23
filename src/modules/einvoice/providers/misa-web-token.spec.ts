import { describeWebToken, normalizeWebToken } from './misa-meinvoice.client';

const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln';

describe('normalizeWebToken', () => {
  it('keeps a bare token', () => {
    expect(normalizeWebToken(`  ${jwt}  `)).toBe(jwt);
  });

  it('unwraps a JSON-encoded string (extra quotes)', () => {
    expect(normalizeWebToken(JSON.stringify(jwt))).toBe(jwt);
  });

  it('reads the token out of a JSON object string', () => {
    expect(normalizeWebToken(JSON.stringify({ Token: jwt }))).toBe(jwt);
    expect(normalizeWebToken({ access_token: jwt })).toBe(jwt);
  });

  it('drops a Bearer prefix already present in the value', () => {
    expect(normalizeWebToken(`Bearer ${jwt}`)).toBe(jwt);
  });

  it('returns null for empty data', () => {
    expect(normalizeWebToken('')).toBeNull();
    expect(normalizeWebToken(null)).toBeNull();
  });
});

describe('describeWebToken', () => {
  it('never includes the token value', () => {
    const text = describeWebToken(JSON.stringify(jwt), jwt);
    expect(text).not.toContain(jwt);
    expect(text).toContain('dạng JWT');
    expect(text).toContain('dấu nháy');
  });
});