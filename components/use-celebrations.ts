'use client'

import { useCallback, useRef, useState } from 'react'
import confetti from 'canvas-confetti'

type CelebrationToast = {
  id: number
  title: string
  message: string
}

export function useCelebrations() {
  const [muted, setMuted] = useState(false)
  const [toast, setToast] = useState<CelebrationToast | null>(null)
  const audioRef = useRef<AudioContext | null>(null)
  const toastTimer = useRef<number | null>(null)

  const armAudio = useCallback(() => {
    if (typeof window === 'undefined') return
    try {
      const AudioContextConstructor = window.AudioContext
      if (!AudioContextConstructor) return
      if (!audioRef.current) audioRef.current = new AudioContextConstructor()
      if (audioRef.current.state === 'suspended') void audioRef.current.resume().catch(() => undefined)
    } catch {
      // Audio is an enhancement; wallet and reclaim flows never depend on it.
    }
  }, [])

  const celebrate = useCallback((title: string, message: string) => {
    const id = Date.now()
    setToast({ id, title, message })
    if (typeof window !== 'undefined') {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
      toastTimer.current = window.setTimeout(() => setToast(null), 4600)
    }

    void confetti({
      particleCount: 105,
      spread: 94,
      startVelocity: 42,
      gravity: 0.92,
      origin: { x: 0.5, y: 0.35 },
      colors: ['#b8f279', '#57e6c1', '#ff7b9c', '#ffe36d', '#f3f7ed'],
      disableForReducedMotion: true,
      ticks: 190,
    })

    if (muted || typeof window === 'undefined') return
    armAudio()
    const audio = audioRef.current
    if (!audio) return
    const notes = [523.25, 659.25, 783.99, 1046.5]
    const startAt = audio.currentTime + 0.015
    notes.forEach((frequency, index) => {
      const oscillator = audio.createOscillator()
      const gain = audio.createGain()
      const noteStart = startAt + index * 0.095
      oscillator.type = 'triangle'
      oscillator.frequency.setValueAtTime(frequency, noteStart)
      gain.gain.setValueAtTime(0.0001, noteStart)
      gain.gain.exponentialRampToValueAtTime(0.22, noteStart + 0.018)
      gain.gain.exponentialRampToValueAtTime(0.0001, noteStart + 0.34)
      oscillator.connect(gain)
      gain.connect(audio.destination)
      oscillator.start(noteStart)
      oscillator.stop(noteStart + 0.36)
    })
  }, [armAudio, muted])

  return { muted, setMuted, toast, armAudio, celebrate }
}
