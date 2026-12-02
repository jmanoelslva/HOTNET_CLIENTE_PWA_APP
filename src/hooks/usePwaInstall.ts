import { useCallback, useState, useSyncExternalStore } from 'react'
import { useToast } from '../components/Toast/useToast'

/** beforeinstallprompt (Chrome/Edge); o iOS não tem e recebe o passo a passo manual. */
interface EventoInstalarPwa extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

function ehIos(): boolean {
  if (/iphone|ipad|ipod/i.test(navigator.userAgent)) return true
  // iPadOS 13+ se apresenta como Mac; só ele tem toque.
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
}

function jaInstalado(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

/** Estado em módulo: o evento dispara uma vez por carregamento e não pode se perder ao desmontar. */
let eventoCapturado: EventoInstalarPwa | null = null
let instaladoCompartilhado = typeof window === 'undefined' ? false : jaInstalado()
const ouvintesMudanca = new Set<() => void>()

function notificarMudanca() {
  ouvintesMudanca.forEach((ouvir) => ouvir())
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    eventoCapturado = e as EventoInstalarPwa
    notificarMudanca()
  })
  window.addEventListener('appinstalled', () => {
    instaladoCompartilhado = true
    eventoCapturado = null
    notificarMudanca()
  })
}

function inscrever(ouvir: () => void): () => void {
  ouvintesMudanca.add(ouvir)
  return () => ouvintesMudanca.delete(ouvir)
}

export function usePwaInstall() {
  const evento = useSyncExternalStore(inscrever, () => eventoCapturado)
  const instalado = useSyncExternalStore(inscrever, () => instaladoCompartilhado)
  const [modalIosAberto, setModalIosAberto] = useState(false)
  const { toast } = useToast()

  const podeInstalarNativo = evento != null && !instalado
  const podeInstalarIos = ehIos() && !instalado
  const podeInstalar = podeInstalarNativo || podeInstalarIos

  const instalar = useCallback(async (): Promise<'accepted' | 'dismissed' | 'indisponivel'> => {
    if (!eventoCapturado) return 'indisponivel'
    await eventoCapturado.prompt()
    const escolha = await eventoCapturado.userChoice
    eventoCapturado = null
    notificarMudanca()
    return escolha.outcome
  }, [])

  // Prompt nativo quando houver; senão, o passo a passo do iOS.
  const aoClicarInstalar = useCallback(async () => {
    if (podeInstalarNativo) {
      const resultado = await instalar()
      if (resultado === 'accepted') toast('App instalado!', 'sucesso')
      return
    }
    setModalIosAberto(true)
  }, [podeInstalarNativo, instalar, toast])

  return {
    podeInstalarNativo,
    podeInstalarIos,
    podeInstalar,
    instalado,
    instalar,
    aoClicarInstalar,
    modalIosAberto,
    fecharModalIos: () => setModalIosAberto(false),
  }
}
