/** localStorage/sessionStorage sem lançar erro (janela anônima ou armazenamento bloqueado). */

function area(sessao: boolean): Storage {
  return sessao ? sessionStorage : localStorage
}

export function lerArmazenado(chave: string, sessao = false): string | null {
  try {
    return area(sessao).getItem(chave)
  } catch {
    return null
  }
}

/** null apaga a chave. */
export function gravarArmazenado(chave: string, valor: string | null, sessao = false): void {
  try {
    if (valor == null) area(sessao).removeItem(chave)
    else area(sessao).setItem(chave, valor)
  } catch {
    // Sem armazenamento: segue sem lembrar.
  }
}
