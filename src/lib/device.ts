const LOCK_KEY = 'pitchcut-device-lock-v1'
const ITERATIONS = 150_000

type LockRecord = { salt: string; hash: string; iterations: number; length?: number }

export function hasDeviceLock() {
  return Boolean(readRecord())
}

function readRecord(): LockRecord | null {
  try {
    const value = JSON.parse(localStorage.getItem(LOCK_KEY) ?? 'null') as LockRecord | null
    return value?.salt && value?.hash ? value : null
  } catch { return null }
}

export async function setDeviceLock(pin: string) {
  if (!/^\d{4,12}$/.test(pin)) throw new Error('Use 4 to 12 digits for your screen-lock PIN.')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const record: LockRecord = { salt: toBase64(salt), hash: await hashPin(pin, salt, ITERATIONS), iterations: ITERATIONS, length:pin.length }
  localStorage.setItem(LOCK_KEY, JSON.stringify(record))
}

export async function verifyDeviceLock(pin: string) {
  const record = readRecord()
  if (!record) return false
  const candidate = await hashPin(pin, fromBase64(record.salt), record.iterations)
  if (candidate.length !== record.hash.length) return false
  let difference = 0
  for (let i = 0; i < candidate.length; i += 1) difference |= candidate.charCodeAt(i) ^ record.hash.charCodeAt(i)
  if(difference===0&&record.length===undefined){try{const current=readRecord();if(current?.hash===record.hash&&current?.salt===record.salt)localStorage.setItem(LOCK_KEY,JSON.stringify({...record,length:pin.length}))}catch{}}
  return difference === 0
}
export function deviceLockPinLength():number|null{
 const length=readRecord()?.length
 return typeof length==="number"&&Number.isInteger(length)&&length>=4&&length<=12?length:null
}

export function removeDeviceLock() {
  localStorage.removeItem(LOCK_KEY)
}

async function hashPin(pin: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' }, key, 256)
  return toBase64(new Uint8Array(bits))
}

function toBase64(bytes: Uint8Array) {
  let binary = ''
  bytes.forEach((byte) => { binary += String.fromCharCode(byte) })
  return btoa(binary)
}

function fromBase64(value: string) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0))
}

export async function enableNotifications() {
  if (!('Notification' in window)) throw new Error('This browser does not support notifications. On iPhone, install PitchCut to the Home Screen and use a current iOS version.')
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error('Notification permission was not granted. You can enable it later in browser settings.')
  return permission
}

export function sendAppNotification(title: string, body: string) {
  if ('Notification' in window && Notification.permission === 'granted') {
    try { new Notification(title, { body, icon: 'icons/icon-192.png', tag: 'pitchcut-export' }) } catch { /* Some mobile browsers require installed-PWA service-worker notifications. */ }
  }
}
