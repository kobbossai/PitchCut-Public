import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { createPreview } from './server.mjs'

test('hosted configuration verifies mailbox and resets passwords via isolated fake mail transport', async t => {
  const dir=await mkdtemp(join(tmpdir(),'pitchcut-profile-test-'))
  const port=4375
  const host='accounts.test'
  const origin='https://'+host
  const emails=[]
  const deployment={production:true,origin,dbPath:join(dir,'accounts.sqlite'),authSecret:randomBytes(32).toString('hex'),sendMail:async msg=>{emails.push(msg)}}
  const server=await createPreview({port,deployment})
  await new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',resolve))
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await rm(dir,{recursive:true,force:true})})
  const request=(path,data,cookie,clientIp)=>new Promise((resolve,reject)=>{
    const payload=data===undefined ? null : JSON.stringify(data)
    const headers={host,origin,...(clientIp ? {'x-pitchcut-client-ip':clientIp} : {}),...(cookie ? {cookie} : {}),...(payload ? {'content-type':'application/json','content-length':Buffer.byteLength(payload)} : {})}
    const req=http.request({hostname:'127.0.0.1',port,path,method:payload?'POST':'GET',headers},res=>{
      let body=''
      res.on('data',chunk=>{body+=chunk})
      res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body}))
    })
    req.on('error',reject);req.end(payload)
  })
  const email='preview@example.invalid'
  const password='a-testing-password-1'
  const makeLogin=(password,clientIp)=>request('/api/auth/sign-in/email',{email,password},null,clientIp)
  const signup=await request('/api/auth/sign-up/email',{email,password,name:'Test User'})
  assert.equal(signup.status,200,signup.body)
  assert.equal(signup.headers['set-cookie'],undefined)
  assert.equal((await makeLogin(password)).status,403)
  assert.equal((await request('/api/test-inbox')).status,404)
  const verification=emails.find(data=>data.type==='verify-email')
  assert.equal(verification.to,email)
  const verificationUrl=new URL(verification.url)
  assert.equal(verificationUrl.origin,origin)
  assert.equal((await request(verificationUrl.pathname+verificationUrl.search)).status,302)
  const signed=await makeLogin(password)
  assert.equal(signed.status,200,signed.body)
  const cookies=signed.headers['set-cookie']
  assert.ok(cookies.some(cookie=>cookie.startsWith('__Secure-pitchcut_public') && cookie.includes('Secure') && cookie.includes('HttpOnly')))
  const cookie=cookies.map(value=>value.split(';')[0]).join('; ')
  assert.equal((await request('/api/profile',undefined,cookie)).status,200)
  const reset=await request('/api/auth/request-password-reset',{email,redirectTo:origin+'/reset-password'})
  assert.equal(reset.status,200,reset.body)
  const resetUrl=new URL(emails.find(data=>data.type==='password-reset').url)
  assert.equal(resetUrl.origin,origin)
  const redirect=await request(resetUrl.pathname+resetUrl.search)
  assert.equal(redirect.status,302)
  const token=new URL(redirect.headers.location).searchParams.get('token')
  assert.ok(token)
  const changed=await request('/api/auth/reset-password',{token,newPassword:'a-testing-password-2'})
  assert.equal(changed.status,200,changed.body)
  assert.equal((await request('/api/profile',undefined,cookie)).status,401)
  assert.equal((await makeLogin(password)).status,401)
  const newSigned=await makeLogin('a-testing-password-2','192.0.2.10')
  assert.equal(newSigned.status,200)
  const newCookie=newSigned.headers['set-cookie'].map(value=>value.split(';')[0]).join('; ')
  assert.equal((await request('/api/profile',{caption:'private test caption'},newCookie)).status,200)
  assert.equal((await request('/api/auth/delete-user',{password:'bad-password-1'},newCookie)).status,400)
  const deleted=await request('/api/auth/delete-user',{password:'a-testing-password-2'},newCookie)
  assert.equal(deleted.status,200,deleted.body)
  assert.equal((await makeLogin('a-testing-password-2','192.0.2.10')).status,401)
  assert.equal((await request('/api/profile',undefined,newCookie)).status,401)
  const backing=new (await import('node:sqlite')).DatabaseSync(deployment.dbPath)
  assert.equal(backing.prepare('SELECT COUNT(*) AS total FROM prefs').get().total,0)
  backing.close()
})

