type RecognitionResult = { isFinal: boolean; readonly 0: { transcript: string } }
type RecognitionEvent = { resultIndex: number; results: ArrayLike<RecognitionResult> }
export type Recognition = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onstart: (() => void) | null
  onend: (() => void) | null
  onerror: ((event: { error: string }) => void) | null
  onresult: ((event: RecognitionEvent) => void) | null
  start(): void
  abort(): void
}
type RecognitionConstructor = new () => Recognition

export function recognitionConstructor() {
  const host = window as Window & { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor }
  return host.SpeechRecognition ?? host.webkitSpeechRecognition
}

export function filmCommand(utterance: string): 'next' | 'stop' | null {
  const phrase = utterance.toLowerCase().replace(/[.,!?;:]+/g, ' ').trim().replace(/\s+/g, ' ')
  if (/^pitch\s?cut next line$/.test(phrase)) return 'next'
  if (/^pitch\s?cut stop recording$/.test(phrase)) return 'stop'
  return null
}
