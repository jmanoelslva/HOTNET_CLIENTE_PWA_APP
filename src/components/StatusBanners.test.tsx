import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import StatusBanners from './StatusBanners'

let opcoesRegistro: { onNeedReload?: () => void } = {}

// Módulo virtual do vite-plugin-pwa: só existe no build.
vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: (opcoes: { onNeedReload?: () => void }) => {
    opcoesRegistro = opcoes
    return { needRefresh: [false, vi.fn()], offlineReady: [false, vi.fn()], updateServiceWorker: vi.fn() }
  },
}))

const marcarVersaoNova = vi.fn()
vi.mock('../utils/atualizacaoApp', () => ({ marcarVersaoNova: () => marcarVersaoNova() }))

function definirOnline(valor: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { value: valor, configurable: true })
  act(() => window.dispatchEvent(new Event(valor ? 'online' : 'offline')))
}

afterEach(() => {
  definirOnline(true)
  vi.clearAllMocks()
})

describe('StatusBanners', () => {
  it('não mostra nada quando está online', () => {
    const { container } = render(<StatusBanners />)
    expect(container).toBeEmptyDOMElement()
  })

  it('avisa que está sem conexão quando o navegador fica offline', () => {
    render(<StatusBanners />)
    definirOnline(false)
    expect(screen.getByText('Sem conexão com a internet')).toBeInTheDocument()
  })

  it('versão nova ativada não recarrega na hora: fica para a troca de tela', () => {
    render(<StatusBanners />)
    opcoesRegistro.onNeedReload?.()
    expect(marcarVersaoNova).toHaveBeenCalledOnce()
  })
})
