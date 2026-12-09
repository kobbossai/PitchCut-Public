type Routed = { source: MediaElementAudioSourceNode; gain: GainNode; level: number }

export function createReelPreviewAudio(useWebAudio: boolean) {
  let context: AudioContext | null = null
  const routed = new WeakMap<HTMLMediaElement, Routed>()
  const unsupported = new WeakSet<HTMLMediaElement>()
  const chosen = new Map<HTMLMediaElement, number>()
  const connected = new Set<HTMLMediaElement>()
  let disposed = false

  const update = (media: HTMLMediaElement, value: number) => {
    let node = routed.get(media)
    if (!node && useWebAudio && context?.state === 'running' && !unsupported.has(media)) {
      try {
        const source = context.createMediaElementSource(media)
        const gain = context.createGain()
        gain.gain.value = value
        source.connect(gain)
        node = { source, gain, level: value }
        routed.set(media, node)
      } catch { unsupported.add(media) }
    }
    if (node) {
      if (!connected.has(media)) {
        // Reconnecting a node is safe; creating a second source for an
        // existing element would violate the browser's one-source rule.
        node.gain.connect(context!.destination)
        connected.add(media)
      }
      media.muted = false
      if (media.volume !== 1) media.volume = 1
      if (node.level !== value) {
        node.gain.gain.setTargetAtTime(value, context!.currentTime, .012)
        node.level = value
      }
    } else {
      media.muted = value <= 0
      if (media.volume !== value) media.volume = value
    }
  }

  return {
    unlock() {
      if (!useWebAudio || disposed) return
      const Audio = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Audio) return
      try {
        context ??= new Audio()
        void context.resume().then(() => {
          // Only reroute once the Play gesture has actually unlocked audio.
          if (!disposed && context?.state === 'running') for (const [media, level] of chosen) {
            if (media.isConnected) update(media, level)
          }
        }).catch(() => undefined)
      } catch { /* Safari policy may keep native playback in charge. */ }
    },
    setLevel(media: HTMLMediaElement, value: number) {
      if (disposed) return
      const level = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 1))
      if (useWebAudio) {
        for (const previous of chosen.keys()) if (!previous.isConnected) {
          const node = routed.get(previous)
          node?.gain.disconnect()
          connected.delete(previous)
          chosen.delete(previous)
        }
        chosen.set(media, level)
      }
      update(media, level)
    },
    dispose() {
      disposed = true
      for (const media of connected) {
        const node = routed.get(media)
        node?.source.disconnect()
        node?.gain.disconnect()
      }
      connected.clear()
      chosen.clear()
      void context?.close().catch(() => undefined)
      context = null
    },
  }
}
