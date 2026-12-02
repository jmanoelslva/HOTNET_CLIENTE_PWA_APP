/**
 * Formata segundos em "Xh Ymin" (ou "Dd Xh Ymin"/"Ymin"), igual ao
 * ConsumoRepository.formatarDuracao() do app Android.
 */
export function formatarDuracao(segundos: number): string {
  const dias = Math.floor(segundos / 86400)
  const horas = Math.floor((segundos % 86400) / 3600)
  const minutos = Math.floor((segundos % 3600) / 60)
  if (dias > 0) return `${dias}d ${horas}h ${minutos}min`
  if (horas > 0) return `${horas}h ${minutos}min`
  return `${minutos}min`
}

/**
 * Formata bytes em KB/MB/GB/TB, no padrão brasileiro (vírgula decimal) —
 * igual ao ConsumoRepository.formatarBytes() do app Android.
 */
export function formatarBytes(bytes: number): string {
  if (bytes <= 0) return '0 MB'
  const unidades = ['B', 'KB', 'MB', 'GB', 'TB']
  let valor = bytes
  let indice = 0
  while (valor >= 1024 && indice < unidades.length - 1) {
    valor /= 1024
    indice++
  }
  return `${valor.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${unidades[indice]}`
}

/** "MARIA DA SILVA" → "Maria da Silva" (preposições em minúsculas), como no app Android. */
export function nomeParaExibir(nome: string): string {
  return nome
    .toLowerCase()
    .split(' ')
    .filter(Boolean)
    .map((p) => (['da', 'de', 'do', 'das', 'dos', 'e'].includes(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(' ')
}

/** "yyyy-MM-dd[ HH:mm:ss]" → "dd/MM/yyyy"; formato inesperado volta como veio. */
export function formatarDataBr(raw: string | null | undefined): string {
  const partes = (raw ?? '').split(' ')[0].split('-')
  return partes.length === 3 ? `${partes[2]}/${partes[1]}/${partes[0]}` : (raw ?? '')
}

/** CPF 000.000.000-00 ou CNPJ 00.000.000/0000-00; outro tamanho volta como veio. */
export function formatarDocumento(doc: string): string {
  const d = doc.replace(/\D/g, '')
  if (d.length === 11) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`
  if (d.length === 14) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`
  return doc
}

/** CPF/CNPJ parcialmente oculto: ***.456.789-** ou **.345.678/0001-** */
export function mascararDocumento(documento: string | null | undefined): string | null {
  const d = documento?.replace(/\D/g, '') ?? ''
  if (d.length === 11) return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`
  if (d.length === 14) return `**.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-**`
  return null
}

/** "CPF" ou "CNPJ" pelo documento, completo ou mascarado. */
export function rotuloDocumento(doc: string | null | undefined): string {
  const texto = doc ?? ''
  const digitos = texto.replace(/\D/g, '')
  if (digitos.length === 14 || texto.includes('/')) return 'CNPJ'
  if (digitos.length === 11 || texto.includes('*')) return 'CPF'
  return 'CPF/CNPJ'
}
