const get = id => document.getElementById(id)
const status = get('status')
const forms = get('forms')
const profile = get('profile')
const prefs = get('prefs')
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
void run(refresh)
