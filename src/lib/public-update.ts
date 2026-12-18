export const PUBLIC_VERSION='0.1.1'
const version=/^\d{1,4}\.\d{1,4}\.\d{1,4}$/
const parts=(s:string)=>s.split('.').map(Number)
export async function checkPublicUpdate():Promise<string>{
 try{
  const result=await fetch(new URL('public-update.json',document.baseURI),{cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(3500)})
  if(!result.ok||!result.headers.get('Content-Type')?.includes('application/json'))throw Error('missing manifest')
  const raw=await result.text()
  if(raw.length>1024)throw Error('invalid manifest')
  const value=JSON.parse(raw)
  if(value?.edition!=='pitchcut-public'||typeof value.version!=='string'||!version.test(value.version))throw Error('invalid manifest')
  const current=parts(PUBLIC_VERSION),latest=parts(value.version)
  const difference=latest.findIndex((n,i)=>n!==current[i])
  return difference>=0&&latest[difference]>current[difference]?'A newer public version is available. Reload the current site or ask your self-host administrator for the update.':'PitchCut is up to date.'
 }catch{return 'No public update feed is available on this installation. Update from the source package or ask your self-host administrator.'}
}

