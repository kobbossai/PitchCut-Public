
import { createPreview } from './server.mjs'
import { createResendMailer } from './resend-mail.mjs'
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { lstat, readFile, realpath } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'

if (process.env.NODE_ENV !== 'production') throw new Error('Use the guarded production configuration.')
const mode=process.env.PITCHCUT_PUBLIC_ACCOUNTS_MODE
const origin=process.env.PITCHCUT_PUBLIC_ACCOUNTS_ORIGIN
const expectedOrigin='https://accounts.kobbossai.co.uk'
if (mode!=='public' || origin!==expectedOrigin) throw new Error('An exact isolated public accounts origin and mode is required.')
const state=process.env.STATE_DIRECTORY
const credentials=process.env.CREDENTIALS_DIRECTORY
if (!state || !credentials || !isAbsolute(state) || !isAbsolute(credentials)) throw new Error('Dedicated service state and credentials are required.')
const stateInfo=await lstat(state)
if(!stateInfo.isDirectory() || stateInfo.isSymbolicLink() || (stateInfo.mode&0o077)!==0 || await realpath(state)!==state) throw new Error('Dedicated account state permissions are not restricted.')
// systemd 255 presents encrypted service credentials in a restricted root
// directory with root:root 0440 files. Do not accept that mode elsewhere.
const credentialDirInfo=await lstat(credentials)
const exactSystemdDir=credentials==='/run/credentials/pitchcut-public-accounts-live.service'
  && credentialDirInfo.isDirectory() && !credentialDirInfo.isSymbolicLink()
  && credentialDirInfo.uid===0 && credentialDirInfo.gid===0
  && (credentialDirInfo.mode&0o777)===0o550 && await realpath(credentials)===credentials
const readSecret=async name=>{
  const path=join(credentials,name),info=await lstat(path)
  const protectedSystemdFile=exactSystemdDir && info.uid===0 && info.gid===0 && (info.mode&0o777)===0o440
  if(!info.isFile() || info.isSymbolicLink() || info.size<1 || info.size>512 || ((info.mode&0o077)!==0 && !protectedSystemdFile)) throw new Error('Service credential is not protected.')
  return (await readFile(path,'utf8')).trim()
}
const from=process.env.PITCHCUT_ACCOUNT_EMAIL_FROM
if(!from || !from.endsWith('@mail.kobbossai.co.uk'))throw new Error('Use a dedicated verified email sender.')
const authSecret=await readSecret('pitchcut-auth-secret')
if(!/^[0-9a-f]{64}$/.test(authSecret))throw new Error('Dedicated 32-byte auth secret is required.')
const testRecipient=mode==="public"?undefined:process.env.PITCHCUT_AUTHORISED_TEST_RECIPIENT
const deliverMail=createResendMailer({
  enabled:true,mode:'real-transactional',apiKey:await readSecret('pitchcut-resend-sending-key'),from,accountOrigin:origin,
  recipient:testRecipient,allowPublicSignup:mode==='public'
})
// Count attempts across all users to bound delivery volume. Store only
// request fingerprints and timestamps, never recipients, URLs or key values.
const mailBudget=new DatabaseSync(join(state,'mail-budget.sqlite'))
mailBudget.exec('PRAGMA busy_timeout=4000; CREATE TABLE IF NOT EXISTS mail_budget (fingerprint TEXT PRIMARY KEY, charged_ms INTEGER NOT NULL) STRICT')
const sendMail=async event=>{
  const id=createHash('sha256').update(event.type+'\n'+event.to.toLowerCase()+'\n'+event.url).digest('hex')
  const now=Date.now()
  mailBudget.exec('BEGIN IMMEDIATE')
  try {
    mailBudget.prepare('DELETE FROM mail_budget WHERE charged_ms < ?').run(now-86400000)
    if (!mailBudget.prepare('SELECT 1 FROM mail_budget WHERE fingerprint=?').get(id)) {
      if (mailBudget.prepare('SELECT COUNT(*) AS total FROM mail_budget').get().total>=40) throw new Error('Mail budget exhausted')
      mailBudget.prepare('INSERT INTO mail_budget VALUES (?,?)').run(id,now)
    }
    mailBudget.exec('COMMIT')
  } catch (error) {
    mailBudget.exec('ROLLBACK')
    throw error
  }
  return deliverMail(event)
}
const port=4188
const server=await createPreview({port,deployment:{production:true,dbPath:join(state,'accounts.sqlite'),origin,authSecret,sendMail,testRecipient}})
server.requestTimeout=15000
server.headersTimeout=5000
server.listen(port,'127.0.0.1')

