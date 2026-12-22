import { MisaTt86Client } from './misa-tt86.client';

describe('MisaTt86Client data parsing (integration-shaped)', () => {
  it('parses TT86 data JSON string like production MISA responses', async () => {
    const client = new MisaTt86Client();
    const settings = {
      taxCode: '0101243150-731',
      username: 'u',
      password: 'p',
      clientId: 'c',
      clientSecret: 's',
      baseUrl: 'https://developer.misa.vn/apis/itg/meinvoice',
      enabled: true,
      dryRun: true,
      issueMode: 'DRAFT' as const,
      signType: 2 as const,
      invSeries: '1C26TNT',
      invTemplateNo: '1',
      sendEmail: true,
      buyerFullName: 'Bán cho người tiêu dùng',
      paymentMethodName: 'TM/CK',
      startFrom: '2026-01-01T00:00:00Z',
      lines: {} as never,
    };

    const fetchMock = jest.fn(async (url: string) => {
      if (String(url).includes('/oauth')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ access_token: 'tok' }),
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            success: true,
            data: JSON.stringify([
              {
                taxCode: '0111555889',
                companyName: 'CÔNG TY TNHH GIẢI PHÁP KEYON',
                address: 'Hà Nội',
                activeStatus: 'NNT đang hoạt động',
                status: '00',
                owner: 'A',
              },
            ]),
          }),
      };
    });
    global.fetch = fetchMock as never;

    const row = await client.lookup(settings as never, '0111555889');
    expect(row).toMatchObject({
      taxCode: '0111555889',
      companyName: 'CÔNG TY TNHH GIẢI PHÁP KEYON',
      address: 'Hà Nội',
      status: '00',
    });
    expect(fetchMock).toHaveBeenCalled();
  });
});
