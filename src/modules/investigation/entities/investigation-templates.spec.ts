import {
  buildMegapayEpayRequestBody,
  MEGAPAY_EPAY_DEFAULT_REASON,
} from './investigation-templates';

describe('investigation EPAY templates', () => {
  it('builds request body with MegaPay ids', () => {
    const body = buildMegapayEpayRequestBody({
      merchantTrxId: 'PAY-1',
      transactionId: 'CARDON0001VA1',
      orderCode: 'ORD-1',
      amount: '100000',
      currency: 'VND',
    });
    expect(body).toContain('lừa đảo/gian lận');
    expect(body).toContain('PAY-1');
    expect(body).toContain('CARDON0001VA1');
    expect(body).toContain('ORD-1');
    expect(MEGAPAY_EPAY_DEFAULT_REASON).toContain('EPAY');
  });
});
