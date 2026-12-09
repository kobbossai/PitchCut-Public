export type SpeechChunk = { text: string; timestamp: [number, number | null] }
export type SpeechRequest = { id: string; audio: ArrayBuffer; runtimeBase: string }
export type SpeechReply =
  | { id: string; type: 'progress'; stage: 'download' | 'inference'; progress: number; label: string }
  | { id: string; type: 'done'; chunks: Array<{ offset: number; duration: number; words: SpeechChunk[]; text: string }> }
  | { id: string; type: 'error'; message: string }
