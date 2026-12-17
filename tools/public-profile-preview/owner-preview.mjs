import { createPreview } from './server.mjs'
import { randomBytes } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const required = ['PITCHCUT_PREVIEW_ORIGIN','PITCHCUT_PREVIEW_OWNER','PITCHCUT_PREVIEW_STATE','PITCHCUT_PREVIEW_PORT']
for (const key of required) if (!process.env[key]) throw new Error('Missing required preview configuration')
const state = process.env.PITCHCUT_PREVIEW_STATE
await mkdir(state,{recursive:true})
const keyPath = join(state,'auth.key')
let secret
try { secret=(await readFile(keyPath,'utf8')).trim() } catch (err) {
  if (err.code !== 'ENOENT') throw err
  secret=randomBytes(32).toString('hex')
  await writeFile(keyPath,secret,{flag:'wx',mode:0o600})
}
const port=Number(process.env.PITCHCUT_PREVIEW_PORT)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid preview port')
const inbox=[]
function getPreviewMail() {
  return inbox.filter(item=>Date.now()-item.timestamp < 60*60*1000)
}
const server=await createPreview({port,deployment:{
  origin:process.env.PITCHCUT_PREVIEW_ORIGIN, ownerLogin:process.env.PITCHCUT_PREVIEW_OWNER,
  preview:true, dbPath:join(state,'accounts.sqlite'), authSecret:secret, getPreviewMail,
  sendMail:async message=>{
    inbox.unshift({...message,timestamp:Date.now()})
    if(inbox.length > 20) inbox.pop()
  }
}})
server.listen(port,'127.0.0.1',()=>console.log('PitchCut owner preview ready on its loopback port.'))
