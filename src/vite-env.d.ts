/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />
/// <reference types="vite-plugin-pwa/react" />

declare module '@ffmpeg/core/dist/esm/ffmpeg-core.js?url' {
  const src: string
  export default src
}
declare module '@ffmpeg/core/dist/esm/ffmpeg-core.wasm?url' {
  const src: string
  export default src
}
