import { describe, expect, it, vi } from 'vitest';
import { PRELOADED_BOOKS } from '@/data/catalog';
import { loadInitialBooks, loadRecentIds, saveRecentIds, MAX_RECENT } from './storage';


describe('armazenamento da biblioteca', () => {
  it('usa só o catálogo, na ordem do código, ignorando livros salvos no navegador', () => {
    localStorage.setItem('estante_books_v2', '[{"id":"x"}]');
    expect(loadInitialBooks()).toEqual(PRELOADED_BOOKS);
  });

  it('remove entradas inválidas e repetidas do histórico e limita seu tamanho', () => {
    localStorage.setItem('estante_recent_v1', JSON.stringify([null, 'a', 'a', ...Array.from({ length: 20 }, (_, i) => String(i))]));
    expect(loadRecentIds()).toHaveLength(MAX_RECENT);
    expect(loadRecentIds().slice(0, 2)).toEqual(['a', '0']);
  });

  it('funciona quando o armazenamento está bloqueado ou cheio', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('bloqueado'); });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('cheio'); });
    try {
      expect(loadInitialBooks()).toEqual(PRELOADED_BOOKS);
      expect(loadRecentIds()).toEqual([]);
      expect(() => saveRecentIds(['a'])).not.toThrow();
    } finally {
      get.mockRestore();
      set.mockRestore();
    }
  });
});
