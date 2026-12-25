'use client'

import { useMemo, useState } from 'react'
import { RpcSettingsContext, type RpcSettings } from '@/components/rpc-settings'
import { ConnectionProvider, WalletProvider } from '@solana/wallet-adapter-react'
import { WalletModalProvider } from '@solana/wallet-adapter-react-ui'
import { PhantomWalletAdapter } from '@solana/wallet-adapter-wallets'
import '@solana/wallet-adapter-react-ui/styles.css'

const DEFAULT_RPC_URL = 'https://solana-rpc.publicnode.com'

export function SolanaProvider({ children }: { children: React.ReactNode }) {
  const wallets = useMemo(() => [new PhantomWalletAdapter()], [])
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

  return (
    <RpcSettingsContext.Provider value={settings}>
      <ConnectionProvider endpoint={rpcUrl}>
        <WalletProvider wallets={wallets} autoConnect={false}>
          <WalletModalProvider>{children}</WalletModalProvider>
        </WalletProvider>
      </ConnectionProvider>
    </RpcSettingsContext.Provider>
  )
}
