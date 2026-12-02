import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// Build (UTC, ex.: 20261105.1931): embutido no app e em /version.json (src/utils/atualizacaoApp.ts).
const BUILD_ID = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '.')

const CONTROLLR = 'https://controllr.hotnet.net.br'

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? ''),
    __BUILD_ID__: JSON.stringify(BUILD_ID),
  },
  plugins: [
    react(),
    {
      // Fora do precache (globPatterns sem json): sempre vem do servidor.
      name: 'versao-publicada',
      apply: 'build',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD_ID }) })
      },
    },
    VitePWA({
      registerType: 'autoUpdate',
      // Registro em StatusBanners.tsx (useRegisterSW), com o recarregamento adiado.
      injectRegister: false,
      workbox: {
        navigateFallbackDenylist: [/^\/api\//],
        // App instalado raramente fecha de verdade: o SW novo assume sem esperar as abas antigas.
        skipWaiting: true,
        clientsClaim: true,
        globPatterns: ['**/*.{js,css,html,woff2}'],
        // jsPDF e dependências só baixam ao gerar um PDF.
        globIgnores: ['**/jspdf*.js', '**/index.es-*.js', '**/html2canvas*.js', '**/purify*.js'],
      },
      manifest: {
        name: 'HOTNET — Portal do Cliente',
        short_name: 'HOTNET',
        description: 'Acompanhe boletos, contratos, consumo e suporte da HOTNET.',
        lang: 'pt-BR',
        start_url: '/',
        display: 'standalone',
        background_color: '#f7f8fa',
        theme_color: '#f7f8fa',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  server: {
    // Acessível pelo IP da rede local (teste no celular).
    host: true,
    proxy: {
      '/api': {
        target: CONTROLLR,
        changeOrigin: true,
        secure: true,
        xfwd: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
        configure: (proxy) => {
          // Cookie no domínio que o navegador usou (localhost, 127.0.0.1 ou IP da rede).
          proxy.on('proxyRes', (proxyRes, req) => {
            const setCookie = proxyRes.headers['set-cookie']
            if (!setCookie) return
            const host = (req.headers.host ?? 'localhost').split(':')[0]
            proxyRes.headers['set-cookie'] = setCookie.map((cookie) => cookie.replace(/Domain=[^;]+/i, `Domain=${host}`))
          })
        },
      },
      // Logos e ícones das páginas de impressão do Controllr (boleto e contrato).
      '/public': { target: CONTROLLR, changeOrigin: true, secure: true, xfwd: true },
      '/common': { target: CONTROLLR, changeOrigin: true, secure: true, xfwd: true },
      '/assets': { target: CONTROLLR, changeOrigin: true, secure: true, xfwd: true },
    },
  },
})
