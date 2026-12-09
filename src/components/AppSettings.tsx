import {PUBLIC_VERSION} from '../lib/public-update'
import { useState } from 'react'
import { Bell, Check, ChevronDown, LockKeyhole, RefreshCw, ShieldCheck, X } from 'lucide-react'
import './AppSettingsPolish.css'
import { enableNotifications, hasDeviceLock, removeDeviceLock, sendAppNotification, setDeviceLock } from '../lib/device'

export default function AppSettings({ open, onClose, onLockNow, onCheckUpdate, updateMessage }: {
  open: boolean
  onClose: () => void
  onLockNow: () => void
  onCheckUpdate: () => Promise<void>
  updateMessage: string
}) {
  const [pin, setPin] = useState('')
  const [confirm, setConfirm] = useState('')
  const [locked, setLocked] = useState(hasDeviceLock())
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [checking, setChecking] = useState(false)
  if (!open) return null

  const notifications = 'Notification' in window ? Notification.permission : 'unsupported'
  return <div className="settings-overlay" role="dialog" aria-modal="true" aria-labelledby="settings-title" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section className="settings-dialog">
      <div className="settings-head"><div><p className="overline">THIS DEVICE</p><h2 id="settings-title">App settings</h2></div><button className="icon-button" aria-label="Close settings" onClick={onClose}><X size={20} /></button></div>
      <div className="settings-section"><div className="settings-icon"><RefreshCw size={20} /></div><div><h3>PitchCut updates</h3><p>Installed version: <strong>{PUBLIC_VERSION}</strong></p><button className="button secondary" data-testid="check-update" disabled={checking} onClick={() => {setChecking(true);void onCheckUpdate().finally(()=>setChecking(false))}}><RefreshCw size={17}/>{checking?'Checking…':'Update'}</button>{updateMessage&&<p role="status">{updateMessage}</p>}</div></div>
      <details className="pc-settings-fold" open><summary><div className="settings-icon"><Bell size={20} aria-hidden="true" /></div><h3>Export notifications</h3><ChevronDown size={17} className="pc-settings-chevron" aria-hidden="true"/></summary><div className="pc-settings-fold-content"><p>Get a device notification when a video finishes. No automatic posting or scheduled notifications.</p><button className="button secondary" data-testid="enable-notifications" onClick={() => { setError(''); setMessage(''); void enableNotifications().then(() => { setMessage('Notifications enabled. A test notification was sent.'); sendAppNotification('PitchCut notifications are on', 'You can get a notification when an export finishes.') }).catch((reason) => setError(reason instanceof Error ? reason.message : 'Notifications could not be enabled.')) }}><Bell size={17} />{notifications === 'granted' ? 'Send test notification' : 'Enable notifications'}</button><small>On iPhone, Apple may require PitchCut to be installed on the Home Screen first.</small></div></details>
      <details className="pc-settings-fold" open><summary><div className="settings-icon"><LockKeyhole size={20} aria-hidden="true" /></div><h3>Screen lock</h3><ChevronDown size={17} className="pc-settings-chevron" aria-hidden="true"/></summary><div className="pc-settings-fold-content lock-settings"><p>Require a PIN when PitchCut opens on this device. Your video files remain in browser storage; this is not file encryption.</p>
        {locked ? <><div className="settings-success"><Check size={15} />Screen lock is set up</div><div className="settings-button-row"><button className="button primary" data-testid="lock-now" onClick={onLockNow}><LockKeyhole size={17} />Lock now</button><button className="button ghost" onClick={() => { if (window.confirm('Remove the screen lock from this device?')) { removeDeviceLock(); setLocked(false); setMessage('Screen lock removed.') } }}>Remove lock</button></div></> : <form onSubmit={(event) => { event.preventDefault(); setError(''); setMessage(''); if (pin !== confirm) { setError('The PINs do not match.'); return } void setDeviceLock(pin).then(() => { setLocked(true); setPin(''); setConfirm(''); setMessage('Screen lock is ready. Use Lock now to test it.') }).catch((reason) => setError(reason instanceof Error ? reason.message : 'Could not set the PIN.')) }}><label>Choose a 4–12 digit PIN<input data-testid="new-pin" type="password" inputMode="numeric" autoComplete="new-password" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 12))} required /></label><label>Confirm PIN<input data-testid="confirm-pin" type="password" inputMode="numeric" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value.replace(/\D/g, '').slice(0, 12))} required /></label><button className="button primary" type="submit"><ShieldCheck size={17} />Set screen lock</button></form>}
      </div></details>
      {(error || message) && <div className={error ? 'settings-feedback error' : 'settings-feedback'} aria-live="polite">{error || message}</div>}
    </section>
  </div>
}
