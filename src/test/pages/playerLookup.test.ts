import { describe, expect, it, vi } from 'vitest';
import { getStaticProps } from '@/pages/players/[id]';
import { SportmonksHttpError } from '@/services/sportmonks/httpClient';
import { fetchPlayerProfile } from '@/services/playerProfile';

vi.mock('@/services/playerProfile', () => ({ fetchPlayerProfile: vi.fn() }));

describe('oyuncu ISR', () => {
  it('sağlayıcı 404 gönderirse notFound döner', async () => {
    vi.mocked(fetchPlayerProfile).mockRejectedValueOnce(new SportmonksHttpError('missing', 404, {}));
    expect(await getStaticProps({ params: { id: '123' } })).toMatchObject({ notFound: true });
  });
  it('geçici hatada son başarılı ISR sayfası korunabilir', async () => {
    vi.mocked(fetchPlayerProfile).mockRejectedValueOnce(new Error('timeout'));
    await expect(getStaticProps({ params: { id: '123' } })).rejects.toThrow('timeout');
  });
});
