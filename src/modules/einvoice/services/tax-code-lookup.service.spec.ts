import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { MisaTt86Error } from '../providers/misa-tt86.client';
import { PublicTaxCodeClient } from '../providers/public-tax-code.client';
import { TaxCodeLookupService } from './tax-code-lookup.service';

const company = {
  taxCode: '0101243150',
  companyName: 'Công ty A',
  address: 'Hà Nội',
  activeStatus: 'NNT đang hoạt động',
  status: null,
  owner: null,
};

function setup() {
  const tt86 = { lookup: jest.fn().mockRejectedValue(new MisaTt86Error('NETWORK_ERROR', 'reset')) };
  const fallback = { lookup: jest.fn().mockResolvedValue({ source: 'VIETQR', company }) };
  const service = new TaxCodeLookupService(
    { resolve: jest.fn().mockResolvedValue({}) } as never,
    tt86 as never,
    fallback as never,
  );
  return { service, tt86, fallback };
}

afterEach(() => jest.restoreAllMocks());

describe('TaxCodeLookupService', () => {
  it('falls back to a public source when MISA is unreachable', async () => {
    const { service, tt86 } = setup();
    await expect(service.lookup('0101243150')).resolves.toMatchObject({
      companyName: 'Công ty A',
      isActive: true,
      source: 'VIETQR',
    });
    await service.lookup('012345678901');
    expect(tt86.lookup).toHaveBeenCalledTimes(1);
  });

  it('reports not found and outages', async () => {
    const { service, fallback } = setup();
    fallback.lookup.mockRejectedValueOnce(new MisaTt86Error('NOT_FOUND', 'x'));
    await expect(service.lookup('0101243150')).rejects.toBeInstanceOf(BadRequestException);
    fallback.lookup.mockRejectedValueOnce(new MisaTt86Error('NETWORK_ERROR', 'x'));
    await expect(service.lookup('0101243150')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});

describe('PublicTaxCodeClient', () => {
  it('tries XInvoice when VietQR fails', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: '429' }), { status: 429 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ taxID: '0101243150', name: 'B', address: 'HN', status: 'Đang hoạt động' })),
      );
    await expect(new PublicTaxCodeClient().lookup('0101243150')).resolves.toMatchObject({
      source: 'XINVOICE',
      company: { companyName: 'B' },
    });
  });
});
