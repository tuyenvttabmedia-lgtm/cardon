import {
  exactInsensitiveFilter,
  isExactInsensitiveMatch,
} from '../../../common/utils/exact-insensitive-match.util';
import { OrderRepository } from './order.repository';

describe('guest order lookup exact matching', () => {
  const stored = { id: 'o1', orderCode: 'ORD-20261229-ABC123', guestEmail: 'Buyer_1@Example.com' };

  function repoReturning(row: unknown) {
    const findFirst = jest.fn().mockResolvedValue(row);
    return { repo: new OrderRepository({ order: { findFirst } } as never), findFirst };
  }

  it('escapes LIKE wildcards in the database filter', () => {
    expect(exactInsensitiveFilter(' a%b_c\\d ').equals).toBe('a\\%b\\_c\\\\d');
  });

  it('matches case-insensitively and rejects empty values', () => {
    expect(isExactInsensitiveMatch('A@b.c', ' a@B.C ')).toBe(true);
    expect(isExactInsensitiveMatch(null, '')).toBe(false);
    expect(isExactInsensitiveMatch('', '')).toBe(false);
  });

  it('returns the order for the exact code and email', async () => {
    const { repo } = repoReturning(stored);
    await expect(
      repo.findByCodeForGuestWithDelivery('ord-20261229-abc123', 'buyer_1@example.com'),
    ).resolves.toBe(stored);
    await expect(repo.findByIdForGuestWithDelivery('o1', 'buyer_1@example.com')).resolves.toBe(
      stored,
    );
  });

  it('drops a row whose code or email is not an exact match', async () => {
    const { repo } = repoReturning(stored);
    await expect(repo.findByCodeForGuest('ORD-%', 'buyer_1@example.com')).resolves.toBeNull();
    await expect(
      repo.findByCodeForGuestWithCards(stored.orderCode, 'buyer%@example.com'),
    ).resolves.toBeNull();
    await expect(repo.findByIdForGuestWithDelivery('o1', 'buyer%@example.com')).resolves.toBeNull();
  });
});
