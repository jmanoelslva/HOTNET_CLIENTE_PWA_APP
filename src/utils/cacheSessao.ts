/**
 * Cache curto em memória para dados que várias telas pedem (cadastro, contratos).
 * Limpo ao entrar, ao sair e ao puxar para atualizar; falha não fica guardada.
 */
const VALIDADE_MS = 60_000
const itens = new Map<string, { ate: number; valor: Promise<unknown> }>()

export function emCache<T>(chave: string, buscar: () => Promise<T>, agora = Date.now()): Promise<T> {
  const item = itens.get(chave)
  if (item && item.ate > agora) return item.valor as Promise<T>
  const valor = buscar()
  itens.set(chave, { ate: agora + VALIDADE_MS, valor })
  valor.catch(() => {
    if (itens.get(chave)?.valor === valor) itens.delete(chave)
  })
  return valor
}

export function limparCacheSessao(): void {
  itens.clear()
}
