import { buildCardDeliveryRows } from './investigation-card-delivery';

const decrypt = (payload: string) => payload.replace(/^enc:/, '');

describe('investigation card delivery rows', () => {
  const items = [
    {
      quantity: 2,
      unitPrice: '100500.00',
      variant: {
        sku: 'VIETTEL-100K',
        name: 'Viettel 100.000',
        type: 'CARD',
        faceValue: '100000.00',
        product: { name: 'Viettel Card', homeService: 'PHONE_CARD' },
      },
      cardRecords: [
        {
          id: 'c1',
          encryptedSerial: 'enc:SERIAL-0001',
          providerResponse: { expiredAt: '2027-12-29T16:59:59.000Z', gatewayTransactionId: 'g1' },
          status: 'DELIVERED',
          createdAt: new Date('2026-12-21T10:00:00Z'),
          firstViewedAt: new Date('2026-12-21T10:05:00Z'),
        },
        {
          id: 'c2',
          encryptedSerial: 'enc:SERIAL-0002',
          providerResponse: {},
          status: 'DELIVERED',
          createdAt: new Date('2026-12-21T10:00:01Z'),
          firstViewedAt: null,
        },
      ],
    },
  ];

  it('returns serial, face value, type and expiry per card', () => {
    const { rows, omitted } = buildCardDeliveryRows(items, decrypt);
    expect(omitted).toBe(0);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual(
      expect.objectContaining({
        index: 1,
        category: 'Thẻ điện thoại',
        brandName: 'Viettel Card',
        sku: 'VIETTEL-100K',
        faceValue: '100000.00',
        serial: 'SERIAL-0001',
        expiredAt: '2027-12-29T16:59:59.000Z',
        status: 'DELIVERED',
      }),
    );
    expect(rows[1].serial).toBe('SERIAL-0002');
    expect(rows[1].expiredAt).toBeNull();
  });

  it('never exposes PIN / card code fields', () => {
    const withPin = [
      {
        ...items[0],
        cardRecords: items[0].cardRecords.map((c) => ({
          ...c,
          encryptedPin: 'enc:SECRET-PIN-1234',
        })),
      },
    ];
    const { rows } = buildCardDeliveryRows(withPin as never, decrypt);
    const json = JSON.stringify(rows);
    expect(json).not.toMatch(/SECRET-PIN|encryptedPin|"pin"|cardCode/i);
    expect(Object.keys(rows[0])).not.toContain('pin');
    expect(Object.keys(rows[0])).not.toContain('cardCode');
  });

  it('marks undecryptable serial without throwing', () => {
    const { rows } = buildCardDeliveryRows(items, () => {
      throw new Error('bad key');
    });
    expect(rows[0].serial).toBe('(không giải mã được)');
  });

  it('caps very large orders', () => {
    const many = [
      {
        ...items[0],
        cardRecords: Array.from({ length: 90 }, (_, i) => ({
          id: `c${i}`,
          encryptedSerial: `enc:S${i}`,
          providerResponse: {},
          status: 'DELIVERED',
          createdAt: new Date(),
        })),
      },
    ];
    const { rows, omitted } = buildCardDeliveryRows(many, decrypt);
    expect(rows).toHaveLength(80);
    expect(omitted).toBe(10);
  });
});
