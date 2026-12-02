/**
 * Cliente do Controllr. Tudo passa por /api (proxy do Vite em dev, do Apache/Nginx em
 * produção): mesma origem, cookie de sessão BRBOSCookie sem CORS.
 */

const API_BASE = '/api'

export const MENSAGEM_SEM_CONEXAO = 'Sem conexão com a internet. Verifique seu Wi-Fi ou dados móveis e tente novamente.'

/** Mesmas mensagens de "não autenticado" que o app Android reconhece (SessionExpiredInterceptor). */
export function ehMensagemDeLoginRecusado(mensagem: string | undefined): boolean {
  return /login failure|unauthorized|authentication failed/i.test(mensagem ?? '')
}

/** Texto para o cliente a partir do status HTTP, como MensagemErro.deCodigoHttp no app Android. */
export function mensagemDeStatus(status: number): string {
  if (status === 401 || status === 403) return 'Sua sessão expirou. Faça login novamente.'
  if (status === 404) return 'Não encontramos essa informação no momento.'
  if (status >= 500) return 'Nosso sistema está com instabilidade no momento. Tente novamente em alguns minutos.'
  return 'Não foi possível completar essa ação. Tente novamente.'
}

export class SessaoExpiradaError extends Error {
  constructor() {
    super('Sessão expirada.')
    this.name = 'SessaoExpiradaError'
  }
}

export class ApiError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ApiError'
  }
}

/** SessionProvider registra aqui quem desloga e avisa quando a sessão cai. */
let ouvinteSessaoExpirada: (() => void) | null = null

export function aoExpirarSessao(ouvinte: (() => void) | null): void {
  ouvinteSessaoExpirada = ouvinte
}

/** fetch só lança em falha de rede: vira mensagem clara em vez de "Failed to fetch". */
async function requisitar(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(`${API_BASE}/${path}`, { method: 'POST', credentials: 'include', ...init })
  } catch {
    throw new ApiError(MENSAGEM_SEM_CONEXAO)
  }
}

/**
 * Lê o JSON (HTML de erro do proxy vira {}) e trata sessão expirada: 401 ou 200 com
 * "Login failure". Em /login isso é só senha errada; em session/logout, reagir de novo
 * entraria em ciclo (expirou → sai → logout 401 → expirou).
 */
async function lerResposta<T>(path: string, response: Response): Promise<T> {
  let json: { success?: boolean; message?: string }
  try {
    json = (await response.json()) as { success?: boolean; message?: string }
  } catch {
    json = {}
  }

  if (path !== 'login') {
    if (response.status === 401 || (json.success === false && ehMensagemDeLoginRecusado(json.message))) {
      if (path !== 'session/logout') ouvinteSessaoExpirada?.()
      throw new SessaoExpiradaError()
    }
    if (!response.ok) {
      throw new ApiError(json.message || mensagemDeStatus(response.status))
    }
  }

  return json as T
}

/** POST x-www-form-urlencoded, o formato de todos os endpoints do Controllr. */
async function post<T>(path: string, campos: Record<string, string | number | undefined>): Promise<T> {
  const corpo = new URLSearchParams()
  for (const [chave, valor] of Object.entries(campos)) {
    if (valor !== undefined) corpo.append(chave, String(valor))
  }
  const response = await requisitar(path, {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: corpo.toString(),
  })
  return lerResposta<T>(path, response)
}

export interface LoginResponse {
  success: boolean
  code?: number
  message?: string
}

export function login(username: string, password: string): Promise<LoginResponse> {
  return post<LoginResponse>('login', { username, password })
}

/**
 * Encerra a sessão do lado do servidor (invalida o BRBOSCookie) — sem
 * corpo, sem campos, confirmado inspecionando o painel web oficial.
 */
export function logout(): Promise<{ success: boolean }> {
  return post('session/logout', {})
}

export interface FaturaDto {
  invoice_pk: number
  contract_pk?: number
  contract_number?: number
  invoice_date_due?: string
  invoice_amount_document?: string
  days_late?: string
  invoice_barcode?: string
  invoice_qrcode?: string
  invoice_qrcode_image?: string
  invoice_date_credit?: string
  // Valor efetivamente pago (com multa/juros ou desconto) — usado no recibo.
  invoice_amount_paid?: string
  obs_pk?: number
  add_observation?: boolean
  // Taxas percentuais (não valor em R$) usadas para calcular o valor com
  // encargos no cliente — "invoice_amount_document" é sempre o valor
  // ORIGINAL, sem multa/juros (confirmado no painel do cliente).
  invoice_rate_fine?: string
  invoice_rate_interest?: string
}

export interface FaturaListResponse {
  success: boolean
  message?: string
  results?: FaturaDto[]
}

/**
 * Lista os boletos do cliente logado — mesmo endpoint do app Android
 * (invoice_ctl/invoice/list), mesma ordenação por vencimento decrescente.
 * `limit` é usado para descobrir todos os contratos do cliente a partir
 * das faturas (ver src/api/contratos.ts) — invoice/list nunca falha em
 * trazer todos os contract_pk, ao contrário do contract/list puro.
 */
export function listarBoletos(opcoes?: { limit?: number }): Promise<FaturaListResponse> {
  return post<FaturaListResponse>('invoice_ctl/invoice/list', {
    action: 'list',
    sort: 'invoice_date_due',
    dir: 'DESC',
    limit: opcoes?.limit,
  })
}

function whereJson(condicoes: Array<{ field: string; oper: number; value: string }>): string {
  return JSON.stringify(condicoes)
}

export interface ContratoDto {
  contract_pk: number
  contract_number?: number
  contract_status?: number
  contract_pay_day?: number
  contract_date_activation?: string
  contract_date_cad?: string
  contract_amount?: string
  contract_value?: string
  // Opções do contrato no Controllr: show = dados na tela Contratos; print = "Ver contrato
  // completo". Ausente permite; só false esconde (mesma regra do app Android).
  contract_client_show?: boolean
  contract_client_print?: boolean
}

/**
 * Detalhes de UM contrato específico (status, valor, dia de pagamento,
 * data de ativação) — controllrctl/contract/list SEM filtro pode voltar
 * vazio mesmo para clientes com contratos (bug do backend confirmado no
 * app Android), por isso sempre filtramos por contract_pk (oper 5 = "=").
 * `results` pode vir como array ou objeto único, dependendo do backend.
 */
export function buscarDetalhesContrato(
  contractPk: number,
): Promise<{ success?: boolean; message?: string; results?: ContratoDto | ContratoDto[] }> {
  return post('controllrctl/contract/list', {
    action: 'list',
    where: whereJson([{ field: 'contract_pk', oper: 5, value: String(contractPk) }]),
  })
}

export interface ItemServicoDto {
  item_pk?: number
  contract_pk?: number
  item_name?: string
  item_amount?: string
  item_type?: number
  item_rent?: boolean
  plan_name?: string
  plan_pk?: number
  // Conexão (CPE) do item: liga o consumo e a sessão, que só trazem cpe_pk, ao contrato.
  cpe_pk?: number
}

export interface ContractSvcListResponse {
  success: boolean
  message?: string
  results?: ItemServicoDto[]
}

/**
 * Itens/serviços de um contrato (plano, equipamentos alugados) —
 * controllrctl/contract/svclist, mesmo filtro/ordenação do app Android.
 */
export function listarItensContrato(contractPk: number): Promise<ContractSvcListResponse> {
  return post<ContractSvcListResponse>('controllrctl/contract/svclist', {
    where: whereJson([{ field: 'item.contract_pk', oper: 5, value: String(contractPk) }]),
    sort: 'contract_pk',
    dir: 'ASC',
  })
}

export interface DetalheFaturaDto {
  invoice_details_name?: string
  invoice_details_amount?: string
  invoice_details_discount?: string
  invoice_details_others?: string
}

/**
 * Itens da cobrança (plano, juros por atraso, desconto…) — invoice_ctl/invoice/list_details,
 * os mesmos do painel do cliente; usado no recibo.
 */
export function listarDetalhesFatura(
  invoicePk: number,
): Promise<{ success?: boolean; message?: string; results?: DetalheFaturaDto[] }> {
  return post('invoice_ctl/invoice/list_details', {
    where: whereJson([{ field: 'invoice_pk', oper: 5, value: String(invoicePk) }]),
  })
}

/**
 * Troca a senha do cliente logado — session/setpassword, a mesma chamada do "Alterar senha" da
 * área do cliente na web. O servidor NÃO pede a senha atual: quem chama confirma antes.
 */
export function alterarSenha(nova: string): Promise<{ success?: boolean; message?: string }> {
  return post('session/setpassword', { user_password: nova, user_password_repeat: nova })
}

export interface InformarPagamentoResponse {
  success: boolean
  message?: string
}

/**
 * Informa pagamento de um boleto para liberação temporária da conexão.
 */
export function informarPagamento(invoicePk: number, contractPk: number): Promise<InformarPagamentoResponse> {
  return post<InformarPagamentoResponse>('invoice_ctl/invoice/inform', {
    invoice_pk: invoicePk,
    contract_pk: contractPk,
    obs_text: 'Informado pelo Portal Web do Cliente',
  })
}

/** URL de impressão do boleto, pelo proxy /api (vale o cookie de sessão). */
export function urlImpressaoBoleto(invoicePk: number, recibo = false): string {
  // layout_type=2: recibo do sistema (o mesmo do painel do cliente), só para fatura paga.
  return `${API_BASE}/invoice_ctl/invoice/print_layout?invoice_pk=${invoicePk}${recibo ? '&layout_type=2' : ''}`
}

/**
 * URL do contrato completo em PDF/impressão (mesmo endpoint usado pelo
 * WebView do app Android: controllrctl/contract/print/{contractPk}).
 */
export function urlImpressaoContrato(contractPk: number): string {
  return `${API_BASE}/controllrctl/contract/print/${contractPk}`
}

export interface ConsumoDiaDto {
  cpe_pk?: number
  contract_pk?: number
  contract_number?: number
  plan_name?: string
  usage_date?: string
  // Apesar do nome "_byte", confirmado comparando com o painel real que
  // esses valores vêm em KB — a conversão para bytes é feita em
  // src/api/consumo.ts, igual ao app Android.
  usage_rx_byte?: number
  usage_tx_byte?: number
}

export interface UsageListDayResponse {
  success?: boolean
  message?: string
  results?: ConsumoDiaDto[]
}

/**
 * Consumo diário de internet do cliente logado — aaa_ctl/usage/list_day,
 * já escopado para sessão de cliente, filtrado por período via "where".
 */
export function buscarConsumoDiario(where: string): Promise<UsageListDayResponse> {
  return post<UsageListDayResponse>('aaa_ctl/usage/list_day', { where })
}

export interface SessaoAtualDto {
  session_v4_ip?: string
  session_v6_px?: string
  session_v6_pd?: string
  session_mac?: string
  session_callingid?: string
  session_date_add?: string
  session_date_last?: string
  session_acct_time?: number
  // Mesmo quirk de KB de usage_rx_byte/usage_tx_byte, ver ConsumoDiaDto.
  session_rx_byte?: number
  session_tx_byte?: number
}

export interface ConnectionSessionResponse {
  success?: boolean
  message?: string
  results?: SessaoAtualDto[]
}

/**
 * Sessão de conexão ATUAL (ao vivo) de um CPE — aaa_ctl/connection/session,
 * filtrando por "aaa_cpe.cpe_pk".
 */
export function buscarSessaoAtual(where: string): Promise<ConnectionSessionResponse> {
  return post<ConnectionSessionResponse>('aaa_ctl/connection/session', { where })
}

export interface NoticeDto {
  notice_pk: number
  notice_date_cad?: string
  notice_read_date?: string
  notice_type?: number
  contract_pk?: number
  contract_number?: number
  invoice_pk?: number
  invoice_nosso_num?: string
}

export interface NoticeListResponse {
  success: boolean
  message?: string
  total?: number
  results?: NoticeDto[]
}

/**
 * Avisos do cliente logado (bloqueio, alerta, cancelamento, etc.) — sem
 * filtro, devolve todos (lidos e não lidos); notice_read_date null =
 * ainda não confirmado (ver src/api/avisos.ts).
 */
export function listarAvisos(): Promise<NoticeListResponse> {
  return post<NoticeListResponse>('aaa_ctl/notification/list', { action: 'list' })
}

/**
 * Marca um aviso como lido/confirmado pelo cliente —
 * aaa_ctl/notification/update.
 */
export function marcarAvisoComoLido(noticePk: number): Promise<NoticeListResponse> {
  return post<NoticeListResponse>('aaa_ctl/notification/update', { notice_pk: noticePk })
}

export interface ClientDto {
  client_pk: number
  client_complete_name?: string
  client_doc1?: string
  client_doc2?: string
  client_phones?: string
  client_emails?: string
  client_date_cad?: string
}

export interface EnderecoDto {
  address_pk?: number
  address_identification?: string
  address?: string
  address_number?: string
  address_neighborhood?: string
  address_zipcode?: string
  address_province?: string
  address_state?: string
  address_completation?: string
  address_default?: number
}

/**
 * TODOS os endereços cadastrados para o cliente logado (pode ter mais de
 * um, ex: um por contrato/instalação) — controllrctl/cadastre/address.
 * IMPORTANTE, confirmado no app Android: esse endpoint exige corpo
 * VAZIO (sem "action" nem nenhum outro campo) — mandar algo faz o
 * servidor devolver os dados de cadastre/info por engano.
 */
export function buscarCadastroEnderecos(): Promise<{
  success?: boolean
  message?: string
  results?: EnderecoDto | EnderecoDto[]
}> {
  return post('controllrctl/cadastre/address', {})
}

/**
 * Dados cadastrais do cliente logado — controllrctl/cadastre/info. Usado
 * só para resolver o client_pk (obrigatório para abrir chamado de suporte);
 * formato da resposta não é 100% documentado, por isso "results" é
 * tratado como array OU objeto único (ver src/api/suporte.ts).
 */
export function buscarCadastroInfo(): Promise<{
  success?: boolean
  message?: string
  results?: ClientDto | ClientDto[]
} & Partial<ClientDto>> {
  return post('controllrctl/cadastre/info', { action: 'info' })
}

/**
 * Fallback para resolver o client_pk quando cadastre/info falha —
 * controllrctl/client/list filtrado por CPF/CNPJ.
 */
export function buscarClientePorCpf(cpf: string): Promise<{ success?: boolean; message?: string; results?: ClientDto[] }> {
  return post('controllrctl/client/list', {
    action: 'list',
    where: whereJson([{ field: 'client_doc1', oper: 5, value: cpf }]),
    page: 1,
    start: 0,
    limit: 1,
  })
}

export interface TicketDto {
  ticket_pk?: number
  ticket_protocol?: string
  ticket_title?: string
  ticket_desc?: string
  ticket_status?: number
  ticket_date_create?: string
  ticket_date_last?: string
  ticket_date_close?: string
  category_name?: string
  contract_number?: number
}

export interface TicketListResponse {
  success?: boolean
  message?: string
  total?: number
  results?: TicketDto | TicketDto[]
}

/**
 * Lista os chamados de suporte do cliente logado — support_ctl/ticket/list.
 */
export function listarChamados(start: number, limit = 20): Promise<TicketListResponse> {
  return post<TicketListResponse>('support_ctl/ticket/list', { action: 'list', start, limit })
}

export interface CategoriaDto {
  category_pk: number
  category_name?: string
}

export interface CategoriaListResponse {
  success?: boolean
  message?: string
  results?: CategoriaDto[]
}

/**
 * Categorias de chamado disponíveis (não é lista fixa — configurada no
 * painel do Controllr) — support_ctl/category/list.
 */
export function listarCategoriasSuporte(): Promise<CategoriaListResponse> {
  return post<CategoriaListResponse>('support_ctl/category/list', { action: 'list' })
}

export interface TicketCreateResultDto {
  client_pk?: number
  contract_pk?: number
  ticket_pk?: number
  ticket_protocol?: string
}

export interface TicketCreateResponse {
  success?: boolean
  message?: string
  results?: TicketCreateResultDto[]
}

/**
 * Abre um novo chamado — support_ctl/ticket/create. Campos fixos
 * (priority/sla/client_show/client_active) conforme documentação oficial
 * da BRbyte, mesmos valores usados pelo app Android.
 */
export function abrirChamado(parametros: {
  clientPk: number
  categoryPk: number
  ticketTitle: string
  ticketDesc: string
}): Promise<TicketCreateResponse> {
  return post<TicketCreateResponse>('support_ctl/ticket/create', {
    client_pk: parametros.clientPk,
    category_pk: parametros.categoryPk,
    ticket_priority: 5,
    ticket_sla: 2880,
    ticket_client_show: 2,
    ticket_client_active: 1,
    ticket_title: parametros.ticketTitle,
    ticket_desc: parametros.ticketDesc,
  })
}

export interface OperacaoDto {
  op_pk?: number
  op_desc?: string
  op_file?: string
  op_date_create?: string
  op_client?: boolean
}

export interface OperacaoListResponse {
  success?: boolean
  message?: string
  results?: OperacaoDto[]
}

/**
 * Histórico de mensagens/anexos de um chamado — support_ctl/op/list.
 */
export function listarOperacoesChamado(ticketPk: number): Promise<OperacaoListResponse> {
  return post<OperacaoListResponse>('support_ctl/op/list', {
    where: whereJson([{ field: 'ticket_pk', oper: 5, value: String(ticketPk) }]),
  })
}

/**
 * Envia uma nova mensagem de texto num chamado existente —
 * support_ctl/op/create.
 */
export function criarOperacaoChamado(
  ticketPk: number,
  opDesc: string,
): Promise<{ success?: boolean; message?: string }> {
  return post('support_ctl/op/create', { ticket_pk: ticketPk, op_type: 0, op_code: 0, op_desc: opDesc })
}

/**
 * URL de um anexo de chamado, pronta para exibir/baixar — mesmo esquema
 * de proxy das outras URLs de impressão (ver urlImpressaoBoleto).
 */
export function urlAnexoChamado(ticketPk: number, arquivo: string): string {
  // Nome vem do servidor: codificado, um "../" no nome não aponta para outro endereço da API.
  return `${API_BASE}/support_ctl/annex/view/${ticketPk}/${encodeURIComponent(arquivo)}`
}

/** Anexo (multipart: file + ticket_pk); o navegador define o Content-Type com o boundary. */
export async function enviarAnexoChamado(ticketPk: number, arquivo: File): Promise<{ success?: boolean; message?: string }> {
  const corpo = new FormData()
  corpo.append('file', arquivo)
  corpo.append('ticket_pk', String(ticketPk))
  const path = 'support_ctl/annex/upload'
  return lerResposta(path, await requisitar(path, { body: corpo }))
}

export { post }
