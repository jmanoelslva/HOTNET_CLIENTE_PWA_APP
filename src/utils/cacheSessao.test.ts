import { afterEach, describe, expect, it, vi } from 'vitest'
import { emCache, limparCacheSessao } from './cacheSessao'

afterEach(() => limparCacheSessao())

describe('emCache', () => {
  it('reaproveita a mesma busca dentro da validade', async () => {
    const buscar = vi.fn().mockResolvedValue(1)
    await emCache('a', buscar, 0)
    await emCache('a', buscar, 59_000)
    expect(buscar).toHaveBeenCalledOnce()
  })

  it('busca de novo depois da validade ou ao limpar', async () => {
    const buscar = vi.fn().mockResolvedValue(1)
    await emCache('a', buscar, 0)
    await emCache('a', buscar, 61_000)
    limparCacheSessao()
    await emCache('a', buscar, 61_000)
    expect(buscar).toHaveBeenCalledTimes(3)
  })

  it('não guarda falha', async () => {
    const buscar = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue(2)
    await expect(emCache('a', buscar, 0)).rejects.toThrow()
    await expect(emCache('a', buscar, 0)).resolves.toBe(2)
  })
})
