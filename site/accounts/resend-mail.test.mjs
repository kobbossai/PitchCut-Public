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

test('public transport allows only exact account links and rejects fake recipients',async () => {
  const seen=[]
  const mail=createResendMailer({enabled:true,mode:'real-transactional',apiKey:'re_testtesttest',from:'accounts@mail.kobbossai.co.uk',accountOrigin:'https://accounts.kobbossai.co.uk',allowPublicSignup:true,fetcher:async (url,req)=>{seen.push([url,JSON.parse(req.body)]);return {ok:true}}})
  await mail({type:'verify-email',to:'alpha@example.com',url:'https://accounts.kobbossai.co.uk/api/auth/verify-email?token=test'})
  await mail({type:'password-reset',to:'beta@example.com',url:'https://accounts.kobbossai.co.uk/api/auth/reset-password/testtoken'})
  assert.deepEqual(seen.map(([,msg])=>msg.to[0]),['alpha@example.com','beta@example.com'])
  await assert.rejects(mail({type:'verify-email',to:'fake@example.invalid',url:'https://accounts.kobbossai.co.uk/api/auth/verify-email?token=test'}))
  await assert.rejects(mail({type:'verify-email',to:'alpha@example.com',url:'https://example.com/api/auth/verify-email?token=test'}))
  assert.equal(seen.length,2)
})
