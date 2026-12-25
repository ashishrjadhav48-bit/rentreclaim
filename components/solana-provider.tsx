'use client'

import { useMemo, useState } from 'react'
import { RpcSettingsContext, type RpcSettings } from '@/components/rpc-settings'

const DEFAULT_RPC_URL = 'https://solana-rpc.publicnode.com'

export function SolanaProvider({ children }: { children: React.ReactNode }) {
  const [rpcUrl, setRpcUrl] = useState(DEFAULT_RPC_URL)
  const [rpcDraft, setRpcDraft] = useState(DEFAULT_RPC_URL)
  const [rpcError, setRpcError] = useState('')

  const applyRpcUrl = () => {
    try {
      const url = new URL(rpcDraft.trim())
      const localHost = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]'
      if ((url.protocol !== 'https:' && !(localHost && url.protocol === 'http:')) || url.username || url.password) {
        setRpcError('Use a public HTTPS RPC URL (HTTP is allowed only for localhost).')
        return false
      }
      setRpcUrl(url.toString())
      setRpcDraft(url.toString())
      setRpcError('')
      return true
    } catch {
      setRpcError('Enter a valid RPC URL, such as https://solana-rpc.publicnode.com')
      return false
    }
  }

  const settings = useMemo(() => ({ rpcUrl, rpcDraft, rpcError, setRpcDraft, applyRpcUrl }), [rpcUrl, rpcDraft, rpcError])

  return <RpcSettingsContext.Provider value={settings}>{children}</RpcSettingsContext.Provider>
}
