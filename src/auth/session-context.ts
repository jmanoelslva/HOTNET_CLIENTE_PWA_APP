import { createContext } from 'react'

export interface SessionState {
  logado: boolean
  // Checagem inicial da sessão: as rotas protegidas esperam em vez de ir ao login.
  verificando: boolean
  carregando: boolean
  erro: string | null
  // CPF/CNPJ só com dígitos da conta logada.
  cpf: string | null
  entrar: (usuario: string, senha: string) => Promise<boolean>
  sair: () => Promise<void>
}

// Arquivo à parte: misturar componente e valor no mesmo export quebra o Fast Refresh.
export const SessionContext = createContext<SessionState | null>(null)
