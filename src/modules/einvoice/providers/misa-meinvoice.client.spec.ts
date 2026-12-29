import { parseDraftResponse, parsePublishResponse, parseStatusResponse, pickField } from './misa-meinvoice.client';

describe('MISA response parsing', () => {
  it('reads draft API error arrays and ErrorDescription', () => {
    expect(
      parseDraftResponse({ Success: false, ErrorCode: ['DuplicateRefID'], ErrorDescription: 'Trùng', Error: ['x'] }),
    ).toMatchObject({ success: false, errorCode: 'DuplicateRefID', description: 'Trùng', errors: ['x'] });
    expect(parseDraftResponse({ Success: true, ErrorCode: [], ErrorDescription: null, Error: null })).toMatchObject({
      success: true,
      errorCode: null,
      errors: [],
    });
  });

  it('reads per-invoice draft errors returned as a JSON string', () => {
    expect(
      parseDraftResponse({
        Success: true,
        Data: '[]',
        Error: '[{"RefID":"abc","ErrorMessage":"DuplicateRefID"}]',
        ErrorDescription: null,
        ErrorCode: [],
      }),
    ).toMatchObject({ success: true, errorCode: 'DuplicateRefID', errors: ['DuplicateRefID'] });
  });

  it('parses PublishInvoiceResult when MISA returns it as a JSON string', () => {
    const parsed = parsePublishResponse({
      Success: true,
      ErrorCode: null,
      PublishInvoiceResult: JSON.stringify([
        { RefID: 'abc', TransactionID: 'TX1', InvNo: '00000012', InvDate: '2026-12-08T00:00:00', ErrorCode: null },
        { RefID: 'def', ErrorCode: 'DuplicateInvoiceRefID', DescriptionErrorCode: 'Trùng RefID' },
      ]),
    });
    expect(parsed.success).toBe(true);
    expect(parsed.items).toEqual([
      {
        refId: 'abc',
        transactionId: 'TX1',
        invNo: '00000012',
        invSeries: null,
        invDate: '2026-12-08',
        errorCode: null,
        description: null,
      },
      {
        refId: 'def',
        transactionId: null,
        invNo: null,
        invSeries: null,
        invDate: null,
        errorCode: 'DuplicateInvoiceRefID',
        description: 'Trùng RefID',
      },
    ]);
  });

  it('accepts camelCase and arrays', () => {
    const parsed = parsePublishResponse({
      success: false,
      errorCode: 'APINotSupportTypeInvoice',
      publishInvoiceResult: null,
    });
    expect(parsed.success).toBe(false);
    expect(parsed.errorCode).toBe('APINotSupportTypeInvoice');
    expect(parsed.items).toEqual([]);
  });

  it('parses status rows', () => {
    const rows = parseStatusResponse({
      Success: true,
      Data: [{ TransactionID: 'TX1', PublishStatus: 1, SendTaxStatus: 2, InvNo: '12' }],
    });
    expect(rows[0]).toMatchObject({ transactionId: 'TX1', publishStatus: 1, sendTaxStatus: 2, invNo: '12' });
  });

  it('pickField is case-insensitive', () => {
    expect(pickField({ transactionid: 'x' }, 'TransactionID')).toBe('x');
  });
});
