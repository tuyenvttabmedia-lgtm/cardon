import { mergeReusedEsimInvoice, resolveEsimInvoice } from './esim-invoice-input';

const company = {
  invoiceRequired: true,
  companyName: ' ACME ',
  taxCode: '0101 243150',
  address: 'Hà Nội',
  invoiceEmail: 'KT@Acme.test',
};

describe('eSIM invoice input', () => {
  it('defaults to a consumer invoice', () => {
    expect(resolveEsimInvoice(undefined)).toEqual({ invoiceRequired: false, invoiceMetadata: {} });
  });

  it('normalizes company details', () => {
    expect(resolveEsimInvoice(company).invoiceMetadata).toEqual({
      companyName: 'ACME',
      taxCode: '0101243150',
      address: 'Hà Nội',
      invoiceEmail: 'kt@acme.test',
    });
  });

  it('rejects incomplete or invalid company details', () => {
    expect(() => resolveEsimInvoice({ ...company, address: ' ' })).toThrow('required');
    expect(() => resolveEsimInvoice({ ...company, taxCode: '12' })).toThrow('MST');
  });

  it('only rewrites a reused order when the details changed', () => {
    const next = resolveEsimInvoice(company);
    expect(mergeReusedEsimInvoice(next, next)).toBeNull();
    expect(mergeReusedEsimInvoice(next, resolveEsimInvoice(undefined))).toEqual({});
  });
});
