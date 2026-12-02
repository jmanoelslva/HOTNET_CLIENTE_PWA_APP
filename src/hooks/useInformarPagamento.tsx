import { useState } from 'react'
import { informarPagamento, type FaturaDto } from '../api/client'
import FolhaConfirmar from '../components/FolhaConfirmar'
import { IcCheckCircle } from '../components/IconesApp'
import { useToast } from '../components/Toast/useToast'

/** "Já paguei" (Início e Boletos): confirmação, envio e o selo de informado. */
export function useInformarPagamento() {
  const { toast } = useToast()
  const [pendente, setPendente] = useState<FaturaDto | null>(null)
  const [informados, setInformados] = useState<Set<number>>(() => new Set())

  async function confirmar() {
    const fatura = pendente
    setPendente(null)
    if (!fatura || fatura.contract_pk == null) return
    try {
      const resposta = await informarPagamento(fatura.invoice_pk, fatura.contract_pk)
      if (resposta.success) {
        setInformados((atual) => new Set(atual).add(fatura.invoice_pk))
        toast('Pagamento informado. Sua conexão será liberada.', 'sucesso')
      } else {
        toast(resposta.message ?? 'Não foi possível informar o pagamento.')
      }
    } catch {
      toast('Não foi possível informar o pagamento agora. Tente novamente.')
    }
  }

  return {
    pedir: setPendente,
    jaInformado: (fatura: FaturaDto) => informados.has(fatura.invoice_pk) || fatura.obs_pk != null,
    dialogo: (
      <FolhaConfirmar
        aberto={pendente != null}
        titulo="Informar pagamento"
        texto="Confirma que já pagou este boleto? Isso libera sua conexão temporariamente enquanto o pagamento é processado."
        icone={IcCheckCircle}
        confirmar="Sim, já paguei"
        onCancelar={() => setPendente(null)}
        onConfirmar={confirmar}
      />
    ),
  }
}
