'use client'

import { useCallback, useMemo, useState } from 'react'
import { Connection } from '@solana/web3.js'
import {
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createCloseAccountInstruction,
} from '@solana/spl-token'
import {
  PublicKey,
  SystemProgram,
  Transaction,
  LAMPORTS_PER_SOL,
} from '@solana/web3.js'
import { ArrowDownLeft, ArrowUpRight, Check, ChevronDown, CircleHelp, ExternalLink, LoaderCircle, LockKeyhole, RefreshCw, ShieldCheck, Sparkles, Volume2, VolumeX, Wallet } from 'lucide-react'
import { useRpcSettings } from '@/components/rpc-settings'
import { useCelebrations } from '@/components/use-celebrations'

type ReclaimableAccount = {
  address: PublicKey
  program: PublicKey
  programName: 'Token' | 'Token-2022'
  mint: string
  lamports: number
}

const FEE_WALLET = new PublicKey('4KaD28yvTz23PPYdE3j6C6YTT4BYA4v8KUXF3uuhSZAz')
const PROGRAMS = [
  { id: TOKEN_PROGRAM_ID, name: 'Token' as const },
  { id: TOKEN_2022_PROGRAM_ID, name: 'Token-2022' as const },
]

function sol(lamports: number, digits = 6) {
  return (lamports / LAMPORTS_PER_SOL).toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  })
}

function shortKey(key: string, start = 5, end = 5) {
  return `${key.slice(0, start)}…${key.slice(-end)}`
}

type PhantomProvider = {
  connect: () => Promise<{ publicKey: PublicKey }>
  disconnect: () => Promise<void>
  signAndSendTransaction: (
    transaction: Transaction,
    options?: { skipPreflight?: boolean; preflightCommitment?: 'confirmed' },
  ) => Promise<{ signature: string }>
}

declare global {
  interface Window {
    phantom?: { solana?: PhantomProvider }
  }
}

export function RentReclaimer() {
  const { rpcUrl, rpcDraft, rpcError, setRpcDraft, applyRpcUrl } = useRpcSettings()
  const { muted, setMuted, toast, armAudio, celebrate } = useCelebrations()
  const [publicKey, setPublicKey] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [accounts, setAccounts] = useState<ReclaimableAccount[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [scanning, setScanning] = useState(false)
  const [reclaiming, setReclaiming] = useState(false)
  const [notice, setNotice] = useState('')
  const [scanDone, setScanDone] = useState(false)
  const [completed, setCompleted] = useState(0)
  const connected = Boolean(publicKey)
  const ownerPublicKey = useMemo(() => publicKey ? new PublicKey(publicKey) : null, [publicKey])
  const connection = useMemo(() => new Connection(rpcUrl, 'confirmed'), [rpcUrl])

  const selectedAccounts = useMemo(
    () => accounts.filter((account) => selected.has(account.address.toBase58())),
    [accounts, selected],
  )
  const reclaimable = selectedAccounts.reduce((sum, account) => sum + account.lamports, 0)
  const fee = selectedAccounts.reduce((total, _account, index) => {
    if (index % 14 !== 0) return total
    const batch = selectedAccounts.slice(index, index + 14)
    return total + Math.floor(batch.reduce((sum, account) => sum + account.lamports, 0) / 10)
  }, 0)
  const net = reclaimable - fee

  const scan = useCallback(async (owner: PublicKey) => {
    armAudio()
    setScanning(true)
    setNotice('')
    setAccounts([])
    setSelected(new Set())
    setScanDone(false)
    try {
      const results = await Promise.all(PROGRAMS.map(async ({ id, name }) => {
        const response = await connection.getParsedTokenAccountsByOwner(owner, { programId: id }, 'confirmed')
        return Promise.all(response.value.map(async ({ pubkey, account }) => {
          const parsed = account.data.parsed?.info
          const tokenAmount = parsed?.tokenAmount
          const rawAmount = tokenAmount?.amount
          const closeAuthority = parsed?.closeAuthority as string | null | undefined
          if (rawAmount !== '0' || (closeAuthority && closeAuthority !== owner.toBase58())) return null

          const extensions = parsed?.extensions as Array<{ extension?: string; state?: { withheldAmount?: string } }> | undefined
          const hasWithheldFees = extensions?.some((extension) =>
            extension.extension === 'transferFeeAmount' && BigInt(extension.state?.withheldAmount ?? '0') > BigInt('0'),
          )
          if (hasWithheldFees) return null

          const mint = parsed?.mint as string | undefined
          if (!mint) return null
          return {
            address: pubkey,
            program: id,
            programName: name,
            mint,
            lamports: account.lamports,
          }
        }))
      }))
      const found = results.flat().filter((account): account is ReclaimableAccount => account !== null)
        .sort((a, b) => b.lamports - a.lamports)
      setAccounts(found)
      setSelected(new Set(found.map((account) => account.address.toBase58())))
      setScanDone(true)
      setNotice(found.length ? `Found ${found.length} empty account${found.length === 1 ? '' : 's'} eligible to close.` : 'No eligible empty token accounts found.')
      const foundRent = found.reduce((sum, account) => sum + account.lamports, 0)
      if (foundRent > 0) celebrate('SOL found!', `${found.length} empty account${found.length === 1 ? '' : 's'} can return ${sol(foundRent)} SOL before fees.`)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not scan token accounts. Please try again.')
    } finally {
      setScanning(false)
    }
  }, [armAudio, celebrate, connection])

  const connectPhantom = useCallback(async () => {
    armAudio()
    setConnecting(true)
    setNotice('')
    try {
      if (!window.phantom?.solana) {
        throw new Error('Phantom was not detected. Install or unlock the Phantom extension, then try again.')
      }
      const resp = await window.phantom.solana.connect()
      const connectedKey = resp.publicKey.toString()
      setPublicKey(connectedKey)
      celebrate('Wallet connected', 'Phantom is connected. Let’s find your locked SOL.')
      await scan(new PublicKey(connectedKey))
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Phantom connection was cancelled or failed.')
    } finally {
      setConnecting(false)
    }
  }, [armAudio, celebrate, scan])

  const disconnectPhantom = useCallback(async () => {
    try {
      await window.phantom?.solana?.disconnect()
    } finally {
      setPublicKey(null)
      setAccounts([])
      setSelected(new Set())
      setScanDone(false)
      setNotice('')
    }
  }, [])

  const updateRpcEndpoint = () => {
    if (applyRpcUrl()) {
      setAccounts([])
      setSelected(new Set())
      setScanDone(false)
      setNotice('RPC updated. Scan again to fetch fresh account data from this endpoint.')
    }
  }

  const toggleAccount = (address: string) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(address)) next.delete(address)
      else next.add(address)
      return next
    })
  }

  const reclaim = async () => {
    if (!ownerPublicKey || !selectedAccounts.length) return
    armAudio()
    setReclaiming(true)
    setCompleted(0)
    setNotice('')
    try {
      // One fee transfer is appended to each batch. Reserve one of the 15 instruction slots for it.
      const batches: ReclaimableAccount[][] = []
      for (let index = 0; index < selectedAccounts.length; index += 14) {
        batches.push(selectedAccounts.slice(index, index + 14))
      }
      let confirmedCount = 0
      const phantom = window.phantom?.solana
      if (!phantom) throw new Error('Phantom is no longer available. Reconnect your wallet and try again.')
      for (const batch of batches) {
        for (const expected of batch) {
          const fresh = await connection.getParsedAccountInfo(expected.address, 'confirmed')
          const parsed = (fresh.value?.data as { parsed?: { info?: { tokenAmount?: { amount?: string }; closeAuthority?: string | null } } } | null)?.parsed?.info
          if (!fresh.value || fresh.value.lamports !== expected.lamports || parsed?.tokenAmount?.amount !== '0' || (parsed.closeAuthority && parsed.closeAuthority !== ownerPublicKey.toBase58())) {
            throw new Error('An account changed since the scan. No more transactions were sent. Scan again to refresh exact amounts.')
          }
        }
        const batchRent = batch.reduce((sum, account) => sum + account.lamports, 0)
        const batchFee = Math.floor(batchRent / 10)
        const transaction = new Transaction()
        for (const account of batch) {
          transaction.add(createCloseAccountInstruction(account.address, ownerPublicKey, ownerPublicKey, [], account.program))
        }
        if (batchFee > 0) {
          transaction.add(SystemProgram.transfer({
            fromPubkey: ownerPublicKey,
            toPubkey: FEE_WALLET,
            lamports: batchFee,
          }))
        }
        const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed')
        transaction.feePayer = ownerPublicKey
        transaction.recentBlockhash = blockhash
        const { signature } = await phantom.signAndSendTransaction(transaction, { skipPreflight: false, preflightCommitment: 'confirmed' })
        const confirmation = await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, 'confirmed')
        if (confirmation.value.err) throw new Error(`Transaction ${shortKey(signature)} failed on-chain.`)
        confirmedCount += batch.length
        setCompleted(confirmedCount)
        celebrate('Rent reclaimed!', `${batch.length} account${batch.length === 1 ? '' : 's'} confirmed · ${sol(batchRent - batchFee)} SOL returned after the platform fee.`)
      }
      setNotice(`Done. ${confirmedCount} account${confirmedCount === 1 ? '' : 's'} closed successfully. Net rent returned: ${sol(net)} SOL.`)
      await scan(ownerPublicKey)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'The reclaim was not completed. Check your wallet and try again.')
    } finally {
      setReclaiming(false)
    }
  }

  const walletLabel = publicKey ? `${publicKey.slice(0, 4)}…${publicKey.slice(-4)}` : 'Connect Phantom'

  return (
    <main className="min-h-screen bg-background text-foreground">
      {toast && (
        <div key={toast.id} role="status" aria-live="polite" className="celebration-toast">
          <span className="celebration-toast-icon"><Sparkles size={18} /></span>
          <span className="min-w-0"><span className="block text-sm font-semibold">{toast.title}</span><span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{toast.message}</span></span>
          <span className="celebration-toast-sheen" aria-hidden="true" />
        </div>
      )}
      <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-5 sm:px-8">
        <header className="flex h-[76px] items-center justify-between border-b border-border">
          <a href="#top" className="flex items-center gap-3" aria-label="Reclaim home">
            <span className="brand-mark" aria-hidden="true"><ArrowDownLeft size={21} strokeWidth={2.3} /></span>
            <span className="text-[15px] font-semibold tracking-[-0.03em]">reclaim<span className="text-muted-foreground">.sol</span></span>
          </a>
          <div className="flex items-center gap-3">
            {connected && <span className="hidden items-center gap-2 text-xs text-muted-foreground sm:flex"><span className="online-dot" /> Mainnet</span>}
            {connected ? (
                <button className="wallet-button" onClick={disconnectPhantom} aria-label={`Disconnect ${walletLabel}`}>

                <span className="wallet-dot" />{walletLabel}<ChevronDown size={14} />
              </button>
            ) : (
                <button className="wallet-button" onClick={connectPhantom} disabled={connecting}>
                  <Wallet size={15} />{connecting ? 'Connecting…' : 'Connect Phantom'}

              </button>
            )}
          </div>
        </header>

        <section id="top" className="mx-auto grid w-full flex-1 grid-cols-1 items-center gap-14 py-16 lg:grid-cols-[1fr_420px] lg:gap-20 lg:py-20">
          <div className="max-w-[600px]">
            <div className="eyebrow"><span className="online-dot" /> SOLANA ACCOUNT CLEANUP</div>
            <h1 className="mt-7 max-w-[620px] text-balance text-[clamp(3.3rem,8vw,6.1rem)] font-semibold leading-[0.96] tracking-[-0.075em]">
              Your SOL,<br /><span className="headline-accent">back where it belongs.</span>
            </h1>
            <p className="mt-7 max-w-[460px] text-pretty text-[16px] leading-7 text-muted-foreground">
              Find empty token accounts and reclaim their locked rent. Review every account, every amount, and the platform fee before you approve anything.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-3 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-2"><ShieldCheck size={15} className="text-primary" /> You sign every transaction</span>
              <span className="inline-flex items-center gap-2"><LockKeyhole size={14} /> No seed phrase, ever</span>
            </div>
            <div className="mt-12 hidden items-center gap-3 border-t border-border pt-5 text-xs text-muted-foreground sm:flex">
              <span className="program-pill">SPL TOKEN</span><span className="program-pill">TOKEN-2022</span>
              <span className="ml-auto inline-flex items-center gap-1.5"><CircleHelp size={13} /> Up to 15 instructions per transaction</span>
            </div>
          </div>

          <section className="reclaim-panel" aria-label="Wallet rent recovery">
            <div className="rpc-settings">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="solana-rpc" className="panel-kicker">SOLANA RPC ENDPOINT</label>
                <span className="rpc-active">ACTIVE · {new URL(rpcUrl).hostname}</span>
              </div>
              <div className="mt-2 flex gap-2">
                <input
                  id="solana-rpc"
                  className="rpc-input"
                  type="url"
                  inputMode="url"
                  autoComplete="url"
                  value={rpcDraft}
                  onChange={(event) => setRpcDraft(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); updateRpcEndpoint() } }}
                  aria-invalid={Boolean(rpcError)}
                  aria-describedby={rpcError ? 'rpc-error' : 'rpc-help'}
                />
                <button className="rpc-apply" type="button" onClick={updateRpcEndpoint} disabled={rpcDraft.trim() === rpcUrl}>
                  Apply
                </button>
              </div>
              <p id={rpcError ? 'rpc-error' : 'rpc-help'} className={`mt-1.5 text-[10px] leading-4 ${rpcError ? 'rpc-error' : 'text-muted-foreground'}`}>
                {rpcError || 'Use a trusted Mainnet RPC. Custom endpoints can improve availability.'}
              </p>
            </div>
            <div className="mt-5 flex items-start justify-between gap-3">
              <div>
                <p className="panel-kicker">YOUR RECOVERABLE RENT</p>
                <p className="mt-2 text-[34px] font-semibold tracking-[-0.055em] tabular-nums">{sol(reclaimable)} <span className="text-base font-medium text-muted-foreground">SOL</span></p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="sound-toggle"
                  onClick={() => { if (muted) armAudio(); setMuted(!muted) }}
                  aria-pressed={muted}
                  aria-label={muted ? 'Enable celebration sounds' : 'Mute celebration sounds'}
                  title={muted ? 'Enable celebration sounds' : 'Mute celebration sounds'}
                >
                  {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                </button>
                <span className={`status-chip ${scanDone ? 'status-ready' : ''}`}><span className="online-dot" />{scanDone ? 'SCAN COMPLETE' : 'READY TO SCAN'}</span>
              </div>
            </div>

            <div className="mt-6 border-y border-border py-4">
              <div className="flex justify-between py-1.5 text-sm"><span className="text-muted-foreground">Empty accounts selected</span><span className="tabular-nums">{selectedAccounts.length} / {accounts.length}</span></div>
              <div className="flex justify-between py-1.5 text-sm"><span className="text-muted-foreground">Platform fee <span className="text-foreground">(10%)</span></span><span className="tabular-nums">− {sol(fee)} SOL</span></div>
              <div className="mt-2 flex justify-between border-t border-border pt-3 text-sm font-medium"><span>Estimated net to your wallet</span><span className="tabular-nums">{sol(net)} SOL</span></div>
            </div>

            <div className="mt-4 fee-destination">
              <span className="fee-destination-icon"><ArrowUpRight size={14} /></span>
              <div className="min-w-0 flex-1"><p className="text-[11px] text-muted-foreground">10% fee goes to</p><p className="truncate font-mono text-[11px]">{FEE_WALLET.toBase58()}</p></div>
              <a href={`https://explorer.solana.com/address/${FEE_WALLET.toBase58()}`} target="_blank" rel="noreferrer" aria-label="View fee wallet on Solana Explorer"><ExternalLink size={14} className="text-muted-foreground" /></a>
            </div>

            <div className="mt-5 flex flex-col gap-2.5">
              {!connected ? (
                <button className="primary-action" onClick={connectPhantom} disabled={connecting}>
                  {connecting ? <LoaderCircle className="animate-spin" size={16} /> : <Wallet size={16} />}
                  {connecting ? 'Connecting…' : 'Connect Phantom'}
                </button>
              ) : (
                <button className="primary-action" onClick={() => ownerPublicKey && scan(ownerPublicKey)} disabled={scanning || reclaiming}>
                  {scanning ? <LoaderCircle className="animate-spin" size={16} /> : <RefreshCw size={15} />}
                  {scanning ? 'Scanning token accounts…' : scanDone ? 'Scan again' : 'Scan empty accounts'}
                </button>
              )}
              {connected && scanDone && selectedAccounts.length > 0 && (
                <button className="secondary-action" onClick={reclaim} disabled={reclaiming}>
                  {reclaiming ? <LoaderCircle className="animate-spin" size={16} /> : <ArrowDownLeft size={16} />}
                  {reclaiming ? `Confirm in wallet · ${completed}/${selectedAccounts.length}` : `Review & reclaim ${sol(net)} SOL`}
                </button>
              )}
            </div>

            {notice && <p role="status" aria-live="polite" className="mt-4 text-xs leading-5 text-muted-foreground">{notice}</p>}

            {accounts.length > 0 && (
              <div className="mt-6 border-t border-border pt-4">
                <div className="mb-2 flex items-center justify-between"><p className="panel-kicker">ACCOUNTS TO CLOSE</p><button className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" onClick={() => setSelected(selected.size === accounts.length ? new Set() : new Set(accounts.map((account) => account.address.toBase58())))}>{selected.size === accounts.length ? 'Deselect all' : 'Select all'}</button></div>
                <ul className="account-list">
                  {accounts.map((account) => {
                    const address = account.address.toBase58()
                    return <li key={address}>
                      <label className="account-row">
                        <input type="checkbox" checked={selected.has(address)} onChange={() => toggleAccount(address)} aria-label={`Select empty ${account.programName} account ${shortKey(address)}`} />
                        <span className="min-w-0 flex-1"><span className="block font-mono text-xs">{shortKey(address, 6, 5)}</span><span className="mt-1 block text-[10px] text-muted-foreground">{account.programName} · {shortKey(account.mint, 5, 4)}</span></span>
                        <span className="text-right"><span className="block font-mono text-xs tabular-nums">{sol(account.lamports)} SOL</span><span className="mt-1 block text-[10px] text-muted-foreground">rent returned</span></span>
                      </label>
                    </li>
                  })}
                </ul>
              </div>
            )}

            {scanDone && accounts.length === 0 && (
              <div className="mt-6 flex items-center gap-2 border-t border-border pt-5 text-sm text-muted-foreground"><Check size={15} /> Your token accounts are already tidy.</div>
            )}

            <p className="mt-5 border-t border-border pt-4 text-[11px] leading-[1.65] text-muted-foreground">
              Review each transaction in Phantom. Account rent is credited to your wallet; the 10% fee is a separate, visible transfer to the address above. Network fees are set by Solana and are not included in this estimate.
            </p>
          </section>
        </section>

        <footer className="flex flex-col gap-3 border-t border-border py-5 text-[11px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <span>Non-custodial. Your keys never leave your wallet.</span>
          <span>Built for Solana Mainnet · Phantom</span>
        </footer>
      </div>
    </main>
  )
}
