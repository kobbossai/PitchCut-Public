import test from 'node:test'
import assert from 'node:assert/strict'
import { createResendMailer } from './resend-mail.mjs'
test('Resend adapter is opt-in, limits recipient and never sends unexpected links',async()=>{
  const requests=[]
  const config={enabled:true,mode:'real-transactional',apiKey:'re_test_only_12345',from:'accounts@site.example',accountOrigin:'https://accounts.site.example',recipient:'owner@site.example',fetcher:async(...args)=>{requests.push(args);return Response.json({id:'dummy'})}}
  assert.throws(()=>createResendMailer({...config,enabled:false}))
  assert.throws(()=>createResendMailer({...config,mode:'test-inbox'}))
  const send=createResendMailer(config)
  const message={type:'verify-email',to:config.recipient,url:config.accountOrigin+'/api/auth/verify-email?token=dummy'}
  await assert.rejects(()=>send({...message,to:'someone@example.invalid'}))
  await assert.rejects(()=>send({...message,url:'https://other.example/fake'}))
  await assert.rejects(()=>send({...message,url:config.accountOrigin+'/unrelated'}))
  assert.equal(requests.length,0)
  await send(message)
  const [url, request]=requests[0]
  assert.equal(url,'https://api.resend.com/emails')
  assert.equal(request.method,'POST')
  assert.equal(request.headers.authorization,'Bearer '+config.apiKey)
  assert.match(request.headers['idempotency-key'],/^[0-9a-f]{64}$/)
  assert.deepEqual(JSON.parse(request.body).to,[config.recipient])
})
