import { describe, expect, it } from 'vitest';
import { explainProviderAttempt } from './provider-error-explain';

describe('explainProviderAttempt', () => {
  it('explains eSale out of stock in Vietnamese', () => {
    const result = explainProviderAttempt({
      status: 'FAILED',
      action: 'BUY_CARD',
      errorCode: 'OUT_OF_STOCK',
      errorMessage: 'Out Of Stock',
      responsePayload: { retCode: -3004, retMsg: 'Out Of Stock' },
    });

    expect(result.title).toBe('Hết hàng phía nhà cung cấp');
    expect(result.meaning).toContain('hết hàng');
    expect(result.nextStep).toContain('không tự hoàn tiền');
    expect(result.codes).toEqual(
      expect.arrayContaining([
        { label: 'Mã nội bộ', value: 'OUT_OF_STOCK' },
        { label: 'Mã NCC (retCode)', value: '-3004' },
        { label: 'Thông báo NCC', value: 'Hết hàng phía nhà cung cấp. (Out Of Stock)' },
      ]),
    );
  });

  it('still explains out of stock from payload when API has not sent errorCode', () => {
    const result = explainProviderAttempt({
      status: 'FAILED',
      action: 'BUY_CARD',
      responsePayload: { retCode: -3004, retMsg: 'Out Of Stock' },
    });
    expect(result.title).toBe('Hết hàng phía nhà cung cấp');
    expect(result.meaning).toContain('hết hàng');
  });

  it('explains low balance and timeout without asking for a rebuy', () => {
    expect(
      explainProviderAttempt({
        status: 'FAILED',
        action: 'BUY_CARD',
        errorCode: 'LOW_BALANCE',
        responsePayload: { retCode: -3000, retMsg: 'Balance not enough' },
      }).title,
    ).toBe('Số dư nhà cung cấp không đủ');

    const pending = explainProviderAttempt({
      status: 'TIMEOUT',
      action: 'BUY_CARD',
      errorCode: 'TIMEOUT',
      responsePayload: { retCode: 2, retMsg: 'Processing' },
    });
    expect(pending.nextStep).toContain('Không mua lại ngay');
    expect(pending.meaning).toContain('đang xử lý');
  });

  it('explains topup carrier failure without calling it a card purchase', () => {
    const result = explainProviderAttempt({
      status: 'FAILED',
      action: 'TOPUP',
      errorCode: 'UNKNOWN',
      responsePayload: {
        retCode: 1,
        retMsg: 'OK',
        data: { providerCode: 3, providerMessage: 'Thue bao khong ton tai' },
      },
    });
    expect(result.meaning).toContain('eSale đã nhận lệnh nạp');
    expect(result.meaning).toContain('Thuê bao không tồn tại');
    expect(result.meaning).not.toContain('Mua thẻ thành công');
  });

  it('explains invalid eSale request instead of only showing the code', () => {
    const result = explainProviderAttempt({
      status: 'FAILED',
      action: 'BUY_CARD',
      errorCode: 'UNKNOWN',
      errorMessage: 'Invalid Request',
      responsePayload: { retCode: -1000, retMsg: 'Invalid Request' },
    });
    expect(result.title).toBe('Request gửi sang eSale không hợp lệ');
    expect(result.meaning).toContain('không hợp lệ');
    expect(result.codes).toEqual(
      expect.arrayContaining([
        {
          label: 'Thông báo NCC',
          value: 'Request gửi sang nhà cung cấp không hợp lệ. (Invalid Request)',
        },
      ]),
    );
  });
});
