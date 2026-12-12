import {
  allocateSubstituteLineTotals,
  sumFaceValue,
} from './substitute-fulfillment';

describe('substitute-fulfillment allocation', () => {
  it('allocates plan A to exact customer_paid', () => {
    const lines = [
      { faceValue: 50_000, quantity: 114 },
      { faceValue: 20_000, quantity: 1 },
    ];
    expect(sumFaceValue(lines)).toBe(5_720_000);

    const totals = allocateSubstituteLineTotals(5_713_000, lines);
    expect(totals.reduce((a, b) => a + b, 0)).toBe(5_713_000);
    expect(totals[0]).toBeGreaterThan(totals[1]);
    expect(totals[1]).toBeGreaterThan(0);
  });

  it('rejects empty lines', () => {
    expect(() => allocateSubstituteLineTotals(1000, [])).toThrow(/required/);
  });
});
