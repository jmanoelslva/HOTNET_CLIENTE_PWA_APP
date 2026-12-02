import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ehSenhaPadrao, lembrarConta, marcarSenhaPadrao } from '../utils/contaLocal'
import { marcarDesbloqueado } from '../utils/pinApp'
import { limparCacheSessao } from '../utils/cacheSessao'
import { aoExpirarSessao, buscarCadastroInfo, login as apiLogin, logout as apiLogout } from '../api/client'
import { useToast } from '../components/Toast/useToast'
import { SessionContext } from './session-context'

/**
 * Sessão em memória; a senha nunca é guardada. O cookie BRBOSCookie sobrevive ao
 * recarregar, então ao montar confere com o servidor se a sessão ainda vale.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [logado, setLogado] = useState(false)
  const [verificando, setVerificando] = useState(true)
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [cpf, setCpf] = useState<string | null>(null)
  const { toast } = useToast()
  // Ref: o ouvinte de sessão expirada é registrado uma vez só.
  const logadoRef = useRef(false)

  useEffect(() => {
    logadoRef.current = logado
  }, [logado])

  useEffect(() => {
    buscarCadastroInfo()
      .then((resposta) => {
        if (resposta.success === false) return
        const dado = Array.isArray(resposta.results) ? resposta.results[0] : resposta.results
        const doc = dado?.client_doc1 ?? resposta.client_doc1
        if (doc) setCpf(doc.replace(/\D/g, ''))
        setLogado(true)
      })
      .catch(() => {
        // Sem sessão válida (401/sessão expirada) — segue para o login normalmente.
      })
      .finally(() => setVerificando(false))
  }, [])

  const entrar = useCallback(async (usuario: string, senha: string) => {
    setCarregando(true)
    setErro(null)
    limparCacheSessao()
    try {
      const somenteDigitos = usuario.replace(/\D/g, '')
      const resposta = await apiLogin(somenteDigitos, senha)
      if (resposta.success) {
        setLogado(true)
        setCpf(somenteDigitos)
        lembrarConta(somenteDigitos)
        marcarSenhaPadrao(somenteDigitos, ehSenhaPadrao(somenteDigitos, senha))
        // Acabou de entrar com CPF e senha: não pede o PIN em seguida.
        marcarDesbloqueado()
        return true
      }
      // A mensagem do servidor é técnica e em inglês.
      setErro('CPF/CNPJ ou senha incorretos. Verifique e tente novamente.')
      return false
    } catch {
      setErro('Não foi possível conectar. Tente novamente.')
      return false
    } finally {
      setCarregando(false)
    }
  }, [])

  const sair = useCallback(async () => {
    try {
      await apiLogout()
    } catch {
      // Sem rede ou sessão já encerrada: sai do mesmo jeito.
    } finally {
      limparCacheSessao()
      setLogado(false)
      setCpf(null)
    }
  }, [])

  // Sessão expirada em qualquer tela: avisa e volta ao login. Só reage se havia
  // sessão; a checagem inicial também recebe 401 de quem nunca entrou.
  useEffect(() => {
    aoExpirarSessao(() => {
      if (!logadoRef.current) return
      logadoRef.current = false
      toast('Sua sessão expirou. Faça login novamente.', 'info')
      void sair()
    })
    return () => aoExpirarSessao(null)
  }, [sair, toast])

  return (
    <SessionContext.Provider value={{ logado, verificando, carregando, erro, cpf, entrar, sair }}>
      {children}
    </SessionContext.Provider>
  )
}
