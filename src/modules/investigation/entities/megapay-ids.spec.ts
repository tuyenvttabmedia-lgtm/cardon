import { readMegapayMerchantTrxId, readMegapayTransactionId } from './megapay-ids';

describe('megapay investigation ids', () => {
  it('reads Merchant trx Id from paymentReference', () => {
    expect(
      readMegapayMerchantTrxId({
        paymentReference: 'PAY-ABC',
        gatewayResponse: { merTrxId: 'PAY-OTHER' },
      }),
    ).toBe('PAY-ABC');
  });

  it('reads Transaction ID from gateway_response.trxId when column empty', () => {
    expect(
      readMegapayTransactionId({
        gatewayTransactionId: null,
        gatewayResponse: { trxId: 'CARDON0001VA202612092155522669', merTrxId: 'PAY-ABC' },
      }),
    ).toBe('CARDON0001VA202612092155522669');
  });

  it('prefers column gatewayTransactionId when present', () => {
    expect(
      readMegapayTransactionId({
        gatewayTransactionId: 'COL-1',
        gatewayResponse: { trxId: 'JSON-1' },
      }),
    ).toBe('COL-1');
  });
});
