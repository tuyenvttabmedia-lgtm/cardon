import { toShelfOffer, toShelfOffers } from './esim-storefront-shelf';

describe('esim-storefront-shelf', () => {
  it('strips long prose while keeping shelf identity/price fields', () => {
    const full = {
      id: 'ba-lan-2gb-15-ngay',
      title: 'Poland',
      sellPriceVnd: 99000,
      photo: '/images/esim/dest/pl.jpg',
      countryImageUrl: 'https://cdn.example/pl.png',
      providerDescription: 'long',
      summary: 'long summary',
      shortInfo: 'Albania, … 100 countries',
      otherInfo: 'notes',
      operatorInfo: ['a', 'b'],
      fairUsagePolicy: 'fup',
      activationPolicy: 'first-use',
      apnType: 'automatic',
      apnValue: '',
      networks: ['Orange'],
      operatorImageUrl: 'https://cdn.example/op.png',
    };
    const shelf = toShelfOffer(full);
    expect(shelf.id).toBe(full.id);
    expect(shelf.sellPriceVnd).toBe(99000);
    expect(shelf.photo).toBe(full.photo);
    expect(shelf.shortInfo).toBe('');
    expect(shelf.operatorInfo).toEqual([]);
    expect(shelf.networks).toEqual([]);
    expect(shelf.countryImageUrl).toBe('');
    expect(toShelfOffers([full])).toHaveLength(1);
  });
});
