# HOTNET — Portal do Cliente

Portal web (PWA) do assinante HOTNET em `cliente.hotnet.net.br`. Usa o mesmo backend
Controllr/BRbyte (`controllr.hotnet.net.br`) do app Android e segue o visual, os textos e
as regras do app, sem compartilhar código com ele.

## Stack

- Vite + React + TypeScript; `react-router-dom` com uma tela por chunk (`React.lazy`).
- `vite-plugin-pwa`: manifest e service worker (só arquivos estáticos; `/api` nunca entra no cache).
- `jsPDF` para o recibo e a declaração de quitação, carregado só ao gerar um PDF.
- Ícones: vetores do app Android em `src/components/IconesApp.tsx` e `react-icons/md`.
- Fonte Manrope local (`src/assets/fonts`); tokens de cor, raio e sombra em `src/index.css`
  (espelhados em `src/utils/cores.ts`), com tema claro e escuro por `data-theme`.

## Rodando localmente

```bash
npm install
npm run dev
```

Abre em `http://localhost:5173` e também pelo IP da máquina na rede local (`server.host`),
para testar no celular. O proxy do Vite leva `/api`, `/public`, `/common` e `/assets` ao
Controllr de produção e reescreve o domínio do cookie de sessão para o host usado.

## Telas

Barra inferior: Início, Boletos, Pagar (Pix, ao centro), Suporte e Perfil.

| Rota | Tela |
|---|---|
| `/login` | CPF/CNPJ e senha, contas salvas neste aparelho (sem senha), ajuda e instalação do app |
| `/` | Início: conexão do contrato, próximo boleto com Pix, atalhos, diagnóstico e WhatsApp |
| `/boletos` | Abas Em aberto, Atrasado e Pago; Pix, código de barras, QR Code, PDF, "Já paguei" e recibo |
| `/contratos` | Um contrato por vez: plano, situação, itens e contrato completo |
| `/consumo` | Uso diário por mês e conexão atual (IP, MAC, tempo conectado) |
| `/suporte`, `/suporte/:id` | Chamados abertos e resolvidos, novo chamado e chat com anexos e localização |
| `/perfil` | Meus dados, contratos, consumo, quitação, tema, segurança, instalar, ajuda e sair |
| `/cadastro`, `/quitacao`, `/velocidade`, `/seguranca`, `/alterar-senha`, `/faq`, `/sobre` | Telas abertas pelo Perfil e pela Início |

Avisos não confirmados (bloqueio, alerta, cancelamento) cobrem o app até "Estou ciente",
registrado no servidor (`AvisoGate`). Com PIN ativo, o PIN vem antes dos avisos.

## Backend e sessão

- Todas as chamadas são `POST` `x-www-form-urlencoded` em `/api/...` (`src/api/client.ts`).
- A sessão é o cookie `BRBOSCookie`; ao abrir, o app confere com `controllrctl/cadastre/info`
  se ela ainda vale. O Controllr encerra a sessão por inatividade.
- 401, ou 200 com "Login Failure", fora de `/login` significa sessão expirada: o app avisa e
  volta ao login. Em `/login`, é só senha incorreta.
- Dados do cliente e contratos ficam 60 s em cache na memória (`src/utils/cacheSessao.ts`),
  limpo ao entrar, ao sair e ao puxar para atualizar.

### Guardado no aparelho

Nunca a senha. `localStorage`: contas usadas (documento e nome), foto de perfil, hash do PIN
(SHA-256 com o documento), lembrete de senha padrão, tema e guia visto. Todo acesso passa
por `src/utils/armazenamento.ts`, que não falha com o armazenamento bloqueado.

## Atualização do app

- O service worker novo assume sozinho (`skipWaiting` + `clientsClaim`).
- A página recarrega na próxima troca de tela ou ao voltar ao app, nunca no meio do uso
  (`src/utils/atualizacaoApp.ts`, `onNeedReload` em `StatusBanners.tsx`).
- Ao abrir e ao voltar ao app, `/version.json` é comparado ao build em uso. Se o service
  worker ficou preso numa versão antiga, o app limpa o cache e recarrega, uma vez por build.
- Tela que falha ao carregar (arquivo de versão anterior) recarrega na hora.
- Depende do servidor enviar `Cache-Control: no-cache` no `index.html`, no `sw.js` e no
  manifest (já configurado nos exemplos de `deploy/`).

## Produção

Site estático + proxy reverso no Apache ou Nginx. O proxy precisa:

- repassar `/api/*` ao Controllr sem o prefixo, e `/public/*`, `/common/*` como estão;
- servir `/assets/*` do build e só cair no Controllr se o arquivo não existir (logo do contrato);
- reescrever o domínio do `Set-Cookie` para o domínio do portal;
- enviar o IP do cliente (`X-Real-IP`/`X-Forwarded-For`);
- aplicar os cabeçalhos de segurança (CSP, HSTS e outros) só ao build, não às páginas do Controllr.

Instalação e atualização em Debian: `deploy/install.sh`. Rodar de novo atualiza o portal sem
tirá-lo do ar. Passo a passo manual e checklist em [`deploy/DEPLOY.md`](deploy/DEPLOY.md).

## Testes e CI

```bash
npm test         # vitest run
npm run lint     # oxlint
npm run build    # tsc -b + vite build
```

Testes ao lado dos arquivos (`*.test.ts(x)`). `.github/workflows/ci.yml` roda
`npm audit --audit-level=high`, lint, testes e build a cada push e PR na `master`.

Versões e mudanças: [`CHANGELOG.md`](CHANGELOG.md). Porte para o portal SUPERSONIC:
[`docs/PORTE_SUPERSONIC.md`](docs/PORTE_SUPERSONIC.md).
