import { EsimController } from './esim.controller';

describe('GET /esim/offers response contract', () => {
  it('returns salesOpen plus the offer array so the interceptor wraps it once', async () => {
    const catalog = {
      listStorefront: jest.fn(async () => ({ salesOpen: false, offers: [] })),
      getStorefrontOffer: jest.fn(),
    };
    const controller = new EsimController(
      {} as never,
      catalog as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const body = await controller.offers();

    expect(catalog.listStorefront).toHaveBeenCalledWith(undefined, 'shelf');
    expect(body).toEqual({ salesOpen: false, offers: [] });
    expect(body).not.toEqual({ data: { salesOpen: false, offers: [] } });
  });

  it('passes view=full through to the catalogue service', async () => {
    const catalog = {
      listStorefront: jest.fn(async () => ({ salesOpen: true, offers: [{ id: 'x' }] })),
    };
    const controller = new EsimController(
      {} as never,
      catalog as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await controller.offers('en', 'full');
    expect(catalog.listStorefront).toHaveBeenCalledWith('en', 'full');
  });
});
