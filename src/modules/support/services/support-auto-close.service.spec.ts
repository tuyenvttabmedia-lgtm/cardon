import { SupportAutoCloseService } from './support-auto-close.service';

describe('SupportAutoCloseService', () => {
  function build(opts?: {
    enabled?: boolean;
    idleDays?: number;
    batchSize?: number;
    candidates?: Array<{ id: string; ticketCode: string }>;
  }) {
    const candidates = opts?.candidates ?? [
      { id: 't1', ticketCode: 'TK-1' },
      { id: 't2', ticketCode: 'TK-2' },
    ];
    const repository = {
      findIdleOpenTickets: jest.fn().mockResolvedValue(candidates),
      autoCloseIdleTicket: jest
        .fn()
        .mockImplementation(async (id: string) => ({ closed: id === 't1' || id === 't2' })),
    };
    const configService = {
      get: jest.fn((key: string) => {
        if (key === 'supportAutoClose.enabled') return opts?.enabled ?? false;
        if (key === 'supportAutoClose.idleDays') return opts?.idleDays ?? 14;
        if (key === 'supportAutoClose.batchSize') return opts?.batchSize ?? 50;
        return undefined;
      }),
    };
    const service = new SupportAutoCloseService(
      repository as never,
      configService as never,
    );
    return { service, repository };
  }

  it('no-ops when flag is OFF', async () => {
    const { service, repository } = build({ enabled: false });
    const result = await service.sweep();
    expect(result).toEqual({
      enabled: false,
      idleDays: 14,
      scanned: 0,
      closed: 0,
      dryRun: false,
    });
    expect(repository.findIdleOpenTickets).not.toHaveBeenCalled();
  });

  it('closes idle tickets when flag is ON', async () => {
    const { service, repository } = build({ enabled: true, idleDays: 14 });
    const result = await service.sweep();
    expect(result.enabled).toBe(true);
    expect(result.scanned).toBe(2);
    expect(result.closed).toBe(2);
    expect(repository.findIdleOpenTickets).toHaveBeenCalled();
    expect(repository.autoCloseIdleTicket).toHaveBeenCalledTimes(2);
    const note = (repository.autoCloseIdleTicket as jest.Mock).mock.calls[0][1] as string;
    expect(note).toContain('14 ngày');
  });

  it('dryRun scans without closing even when disabled', async () => {
    const { service, repository } = build({ enabled: false });
    const result = await service.sweep({ dryRun: true });
    expect(result.dryRun).toBe(true);
    expect(result.scanned).toBe(2);
    expect(repository.autoCloseIdleTicket).not.toHaveBeenCalled();
  });
});
