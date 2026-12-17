const get = id => document.getElementById(id)
const status = get('status')
const forms = get('forms')
const profile = get('profile')
const prefs = get('prefs')
let settings = {recovery:false, buffer:false}
const initialParams = new URLSearchParams(location.search)
const api = (path, data) => fetch(path, {
  cache: 'no-store',
  ...(data === undefined ? {} : { method:'POST', headers: { 'Content-Type':'application/json' }, body: JSON.stringify(data) })
})
async function refresh() {
  const response = await api('/api/profile')
  if (response.status === 401) {
    forms.hidden = false
    profile.hidden = true
    prefs.reset()
    get('greeting').textContent = ''
    return
  }
  if (!response.ok) throw new Error('unavailable')
  const data = await response.json()
  get('greeting').textContent = 'Signed in as ' + data.name
  prefs.elements.caption.value = data.caption
  forms.hidden = true
  profile.hidden = false
  get('buffer').hidden = !settings.buffer
  get('connect').hidden = Boolean(data.bufferConnected)
  get('disconnect').hidden = !data.bufferConnected
  get('organizations').replaceChildren()
  if (data.bufferConnected) {
    try {
      const response = await api('/api/buffer/organizations')
      if (!response.ok) throw new Error()
      const data = await response.json()
      if (data.organizations === null) {
        get('connect').hidden = false
        get('disconnect').hidden = true
      }
      for (const name of data.organizations || []) {
        const item = document.createElement('li')
        item.textContent = name
        get('organizations').append(item)
      }
    } catch { status.textContent = 'Could not read Buffer organisations right now.' }
  }
}
const run = async (action, button) => {
  status.textContent = ''
  if (button) button.disabled = true
  try { await action() } catch { status.textContent = 'The profile preview is unavailable. Please try again.' }
  finally { if (button) button.disabled = false }
}
for (const [id, path] of [['signin','sign-in'],['signup','sign-up']]) {
  get(id).addEventListener('submit', e => {
    e.preventDefault()
    const form = e.currentTarget
    void run(async () => {
      const response = await api('/api/auth/' + path + '/email', Object.fromEntries(new FormData(form)))
      form.elements.password.value = ''
      if (!response.ok) {
        status.textContent = response.status === 429 ? 'Too many attempts. Wait a minute and try again.' : 'Could not ' + (id === 'signin' ? 'sign in. Check your details and try again.' : 'create an account. Check your details or try signing in.')
        return
      }
      form.reset()
      await refresh()
      if (id === 'signup' && settings.recovery) status.textContent = 'Check your email, then sign in.'
    }, e.submitter)
  })
}
get('signout').addEventListener('click', e => void run(async () => {
  if (!(await api('/api/auth/sign-out', {})).ok) throw new Error()
  await refresh()
}, e.currentTarget))
prefs.addEventListener('submit', e => {
  e.preventDefault()
  void run(async () => {
    if (!(await api('/api/profile', { caption: prefs.elements.caption.value })).ok) throw new Error()
    status.textContent = 'Template saved.'
  }, e.submitter)
})
get('recover').addEventListener('submit', e => {
  e.preventDefault()
  const form = e.currentTarget
  void run(async () => {
    const response = await api('/api/auth/request-password-reset', { email:form.elements.email.value, redirectTo:location.origin + '/reset-password' })
    if (!response.ok) throw new Error()
    status.textContent = 'If this email has an account, a reset link will be sent.'
  },e.submitter)
})
get('reset').addEventListener('submit', e => {
  e.preventDefault()
  const form = e.currentTarget
  void run(async () => {
    const response = await api('/api/auth/reset-password',{token:initialParams.get('token'),newPassword:form.elements.password.value})
    form.reset()
    if (!response.ok) { status.textContent = 'This link cannot be used. Request a new reset link.'; return }
    location.assign('/')
  },e.submitter)
})
get('connect').addEventListener('click', e => void run(async () => {
  const response = await api('/api/buffer/start',{})
  if (!response.ok) throw new Error()
  const url = new URL((await response.json()).url)
  if (url.origin !== 'https://auth.buffer.com') throw new Error()
  location.assign(url)
},e.currentTarget))
get('disconnect').addEventListener('click', e => void run(async () => {
  if (!(await api('/api/buffer/disconnect',{})).ok) throw new Error()
  await refresh()
  status.textContent = 'Disconnected here. To remove access at Buffer too, revoke PitchCut in your Buffer account.'
},e.currentTarget))
void run(async () => {
  const response = await api('/api/settings')
  if (!response.ok) throw new Error()
  settings = await response.json()
  if (location.pathname === '/reset-password' && settings.recovery) {
    get('reset').hidden = !initialParams.has('token')
    if (initialParams.has('token')) {
      history.replaceState(null,'','/reset-password')
      return
    }
    status.textContent = 'This link cannot be used. Request a new reset link.'
  }
  get('recover').hidden = !settings.recovery
  if (!settings.recovery) {
    document.querySelector('header p:last-child').textContent = 'Local preview. Use made-up details; data is temporary.'
  }
  await refresh()
  if (initialParams.get('buffer') === 'incomplete') status.textContent = 'Buffer wasn’t connected. Start again to retry.'
})
