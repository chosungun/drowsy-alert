/**
 * 알림: 앱 안 토스트 + 브라우저 푸시(Notification API).
 * 이메일·SMS는 서버가 있어야 보낼 수 있어 설정만 저장한다.
 */
export function toast(text, tone = 'info') {
  window.dispatchEvent(new CustomEvent('pompom-toast', { detail: { text, tone, id: Math.random() } }));
}

function inQuietHours({ start, end }, now = new Date()) {
  const m = now.getHours() * 60 + now.getMinutes();
  const [sh, sm] = start.split(':').map(Number), [eh, em] = end.split(':').map(Number);
  const s = sh * 60 + sm, e = eh * 60 + em;
  return s <= e ? m >= s && m < e : m >= s || m < e;
}

/** type: 'highRisk' | 'driveDone' | 'scoreDrop' | 'weekly' */
export function notify(profile, type, title, body, { level = 3, urgent = false, inApp = true } = {}) {
  const n = profile?.notifications;
  if (!n?.types?.[type]) return;
  if (type === 'highRisk' && level < n.threshold) return;
  if (!urgent && inQuietHours(n.quiet)) return;
  if (n.channels.app && inApp) toast(`${title} · ${body}`, type === 'highRisk' ? 'bad' : 'info');
  if (n.channels.push && 'Notification' in window && Notification.permission === 'granted' && document.hidden) {
    new Notification(title, { body, tag: type });
  }
}

export async function requestPush() {
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'default') return Notification.requestPermission();
  return Notification.permission;
}
