'use client'

import { createContext, useContext } from 'react'

export type RpcSettings = {
  rpcUrl: string
  rpcDraft: string
  rpcError: string
  setRpcDraft: (value: string) => void
  applyRpcUrl: () => boolean
}

export const RpcSettingsContext = createContext<RpcSettings | null>(null)

export function useRpcSettings() {
  const settings = useContext(RpcSettingsContext)
  if (!settings) throw new Error('useRpcSettings must be used inside SolanaProvider')
  return settings
}
