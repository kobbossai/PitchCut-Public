import { createHash } from 'node:crypto'

export function createResendMailer({ enabled, mode, apiKey, from, accountOrigin, recipient, allowPublicSignup = false, fetcher = fetch }) {
  if (enabled !== true || mode !== 'real-transactional' || !/^re_[A-Za-z0-9_-]{10,}$/.test(apiKey || '')) throw new Error('Real mail is not configured')
  const validEmail = value => typeof value==='string' && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value)
  if (!validEmail(from) || (allowPublicSignup ? recipient !== undefined : !validEmail(recipient)) || from.endsWith('@resend.dev')) throw new Error('Verified sender and single authorised recipient required')
  const base = new URL(accountOrigin)
  if (base.protocol !== 'https:' || base.origin !== accountOrigin) throw new Error('An exact HTTPS account origin is required')
  return async function sendMail({ type, to, url }) {
    const subjects = {'verify-email':'Verify your PitchCut account','password-reset':'Reset your PitchCut password'}
    if (!Object.hasOwn(subjects,type) || !validEmail(to) || (!allowPublicSignup && to.toLowerCase() !== recipient.toLowerCase()) || to.endsWith('@example.invalid')) throw new Error('Unsupported mail request')
    const link = new URL(url)
    const allowedPath = type==='verify-email' ? link.pathname==='/api/auth/verify-email' : /^\/api\/auth\/reset-password\/[a-z0-9_-]{8,128}$/i.test(link.pathname)
    if (link.origin!==base.origin || !allowedPath || link.username || link.password) throw new Error('Unexpected account email link')
    const idempotency = createHash('sha256').update(type+'\n'+to+'\n'+link.href).digest('hex')
    const response = await fetcher('https://api.resend.com/emails', {
      method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
      headers:{ authorization:'Bearer '+apiKey,'content-type':'application/json','idempotency-key':idempotency },
      body:JSON.stringify({
        from:'PitchCut <'+from+'>', to:[to], subject:subjects[type],
        text:subjects[type]+' using this link:\n\n'+link.href+'\n\nIf you did not request this, ignore this email.',
      }),
    })
    if(!response.ok) throw new Error('Transactional mail provider rejected the message')
  }
}
