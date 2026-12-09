import { WhisperFeatureExtractor, WhisperProcessor, WhisperTokenizer, AutomaticSpeechRecognitionPipeline, WhisperForConditionalGeneration, env } from '@huggingface/transformers'
import type { SpeechRequest, SpeechReply, SpeechChunk } from './speech-wire'

type Result = { text: string; chunks?: SpeechChunk[] }
type Recognizer = (audio: Float32Array, args: { return_timestamps: 'word' }) => Promise<Result>
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<SpeechRequest>) => void) | null
  postMessage: (message: SpeechReply) => void
}
let recognizer: Recognizer | undefined

scope.onmessage = async ({ data: { id, audio, runtimeBase } }) => {
  const send = (message: Omit<Extract<SpeechReply, { type: 'progress' }>, 'id'>) => scope.postMessage({ id, ...message })
  let stage: 'download' | 'inference' = recognizer ? 'inference' : 'download'
  try {
    if (!recognizer) {
      env.allowLocalModels = true
      env.allowRemoteModels = false
      env.localModelPath = new URL('../models/', runtimeBase).href
      const wasm = env.backends.onnx.wasm
      if (!wasm) throw new Error('No speech runtime')
      // A single thread works without cross-origin isolation, including mobile Safari.
      wasm.numThreads = 1
      wasm.proxy = false
      wasm.wasmPaths = runtimeBase
      send({ type: 'progress', stage, progress: 0.15, label: 'Loading the installed speech model…' })
      const variant = 'Xenova/whisper-tiny.en'
      const loadJson=async(file:string)=>{
        const response=await fetch(new URL(variant+'/'+file,env.localModelPath),{credentials:'omit',redirect:'error'})
        if(!response.ok)throw new Error('Missing local tokenizer: '+file)
        return response.json()
      }
      const [featureConfig, tokenizer, model] = await Promise.all([
        loadJson('preprocessor_config.json'),
        Promise.all([loadJson('tokenizer.json'),loadJson('tokenizer_config.json')]).then(([tokenizer,config])=>new WhisperTokenizer(tokenizer,config)),
        WhisperForConditionalGeneration.from_pretrained(variant, { local_files_only: true, device: 'wasm', dtype: 'q8' }),
      ])
      const processor = new WhisperProcessor({}, { feature_extractor: new WhisperFeatureExtractor(featureConfig), tokenizer }, null)
      recognizer = new AutomaticSpeechRecognitionPipeline({ task: 'automatic-speech-recognition', model, processor, tokenizer }) as unknown as Recognizer
    }

    stage = 'inference'
    const rate = 16_000
    const windowSize = 15 * rate
    const chunks: Array<{ offset: number; duration: number; words: SpeechChunk[]; text: string }> = []
    const samples = new Float32Array(audio)
    for (let start = 0; start < samples.length; start += windowSize) {
      const end = Math.min(samples.length, start + windowSize)
      send({ type: 'progress', stage, progress: 0.78 + 0.20 * start / samples.length,
        label: `Timing speech (${Math.floor(start / windowSize) + 1}/${Math.ceil(samples.length / windowSize)})…` })
      const result = await recognizer(samples.subarray(start, end), { return_timestamps: 'word' })
      chunks.push({ offset: start / rate, duration: (end - start) / rate, words: result.chunks ?? [], text: result.text })
    }
    scope.postMessage({ id, type: 'done', chunks })
  } catch (error) {
    console.warn('PitchCut speech worker:', error)
    const message = stage === 'download'
      ? 'Captions need the optional local speech model. Install the model from Setup, or keep editing with manual captions and Cut dead air.'
      : 'Speech analysis could not finish. Try a shorter clip, or use Cut dead air without captions.'
    scope.postMessage({ id, type: 'error', message })
  }
}
