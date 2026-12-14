import { EsimFinanceVatService } from './esim-finance-vat.service';

describe('EsimFinanceVatService', () => {
  const repository = {
    findB2cCompletedEsimOrderItemsForFinance: jest.fn(),
  };
  const settingsStore = {
    getRawStored: jest.fn(),
  };

  const service = new EsimFinanceVatService(
    repository as never,
    settingsStore as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    settingsStore.getRawStored.mockResolvedValue(null);
  });

  it('groups Airalo supplier costs by product code and skips MOCK', async () => {
    repository.findB2cCompletedEsimOrderItemsForFinance.mockResolvedValue([
      {
        quantity: 1,
        unitPrice: 250000,
        order: {
          createdAt: new Date('2026-12-10T10:00:00+07:00'),
          providerCost: 200000,
          customerPaid: 250000,
          costCurrency: 'USD',
          costAmount: 5.5,
          chargeCurrency: 'VND',
          chargeAmount: 250000,
        },
        variant: { sku: 'ESIM-JP-1', name: 'eSIM Nhật' },
        esimQuote: {
          providerProductCode: 'jp-1gb',
          providerMode: 'LIVE',
          costCurrency: 'USD',
          costAmount: 5.5,
        },
      },
      {
        quantity: 1,
        unitPrice: 100000,
        order: {
          createdAt: new Date('2026-12-10T11:00:00+07:00'),
          providerCost: 0,
          customerPaid: 100000,
          costCurrency: 'USD',
          costAmount: 1,
          chargeCurrency: 'VND',
          chargeAmount: 100000,
        },
        variant: { sku: 'ESIM-MOCK', name: 'Mock' },
        esimQuote: {
          providerProductCode: 'mock-pkg',
          providerMode: 'MOCK',
          costCurrency: 'USD',
          costAmount: 1,
        },
      },
    ]);

    const pack = await service.getAiraloSupplierPack({
      dateFrom: '2026-12-10',
      dateTo: '2026-12-10',
    });

    expect(pack.kind).toBe('AIRALO_SUPPLIER');
    expect(pack.rows).toHaveLength(1);
    expect(pack.rows[0].providerProductCode).toBe('jp-1gb');
    expect(pack.totals.costUsd).toBe(5.5);
    expect(pack.totals.costVnd).toBe(200000);
    expect(pack.totals.chargeVnd).toBe(250000);
    expect(pack.totals.quantity).toBe(1);
  });

  it('builds eSIM retail output using ESIM e-invoice rate', async () => {
    repository.findB2cCompletedEsimOrderItemsForFinance.mockResolvedValue([
      {
        quantity: 2,
        unitPrice: 110000,
        order: {
          createdAt: new Date('2026-12-10T10:00:00+07:00'),
          customerPaid: 220000,
          chargeAmount: 220000,
          chargeCurrency: 'VND',
        },
        variant: { sku: 'ESIM-JP-1', name: 'eSIM Nhật 1GB' },
        esimQuote: { providerMode: 'LIVE', providerProductCode: 'jp-1gb' },
      },
    ]);

    const pack = await service.getEsimRetailOutputPack({
      dateFrom: '2026-12-10',
      dateTo: '2026-12-10',
    });

    expect(pack.kind).toBe('ESIM_RETAIL_OUTPUT');
    expect(pack.rows).toHaveLength(1);
    expect(pack.rows[0].quantity).toBe(2);
    expect(pack.rows[0].productLine).toBe('ESIM');
    expect(pack.totals.amountInclVat).toBe(220000);
    expect(pack.totals.vatAmount).toBeGreaterThan(0);
    expect(pack.amountInWords.length).toBeGreaterThan(0);
  });
});
