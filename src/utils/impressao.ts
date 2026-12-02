/**
 * Abre a página de impressão do Controllr (mesma origem via /api) em outra aba e chama
 * a impressão: o "Salvar como PDF" do sistema gera PDF com texto real.
 */
export function abrirEImprimir(url: string, aoFalhar?: () => void): void {
  const janela = window.open(url, '_blank')
  if (!janela) {
    // Aba bloqueada pelo navegador.
    aoFalhar?.()
    return
  }
  janela.addEventListener(
    'load',
    () => {
      // Sessão vencida ou erro carregam JSON ou outra página: não imprime.
      if (!paginaDeImpressaoValida(janela, url)) {
        janela.close()
        aoFalhar?.()
        return
      }
      janela.focus()
      janela.print()
    },
    { once: true },
  )
}

/** A aba ainda está no endereço pedido e não mostra uma resposta JSON (erro/sessão expirada). */
export function paginaDeImpressaoValida(janela: Window, urlPedida: string): boolean {
  try {
    const esperado = new URL(urlPedida, window.location.origin).pathname
    if (janela.location.pathname !== esperado) return false
    const documento = janela.document
    if (documento.contentType?.includes('json')) return false
    const texto = documento.body?.textContent?.trim() ?? ''
    return !(texto.startsWith('{') && texto.includes('"success"'))
  } catch {
    // Sem acesso ao conteúdo (não deveria acontecer: mesma origem via /api): não bloqueia.
    return true
  }
}
