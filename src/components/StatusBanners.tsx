import { useRegisterSW } from 'virtual:pwa-register/react'
import { useOnline } from '../hooks/useOnline'
import { marcarVersaoNova } from '../utils/atualizacaoApp'
import './StatusBanners.css'

/** Faixa de sem conexão e registro do service worker. */
export default function StatusBanners() {
  const online = useOnline()
  useRegisterSW({
    // Sem isto o plugin recarrega na hora; atualizacaoApp.ts recarrega só na troca de tela.
    onNeedReload: marcarVersaoNova,
    onRegisteredSW(_url, registration) {
      if (!registration) return
      // O navegador só confere o sw.js a cada navegação (máx. 1x/24h): confere ao voltar ao app.
      registration.update()
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') registration.update()
      })
    },
  })

  if (online) return null
  return <div className="status-banner status-banner-offline">Sem conexão com a internet</div>
}
