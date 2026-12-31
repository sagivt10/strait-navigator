// One explicit opt-in for a limited period. No per-tab fallback if storage is blocked.
const KEY = 'strait-browser-count-v1';
const PERIOD = 30 * 86400000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function installBrowserCount(box, root = globalThis) {
  let disabled = false;
  const read = () => {
    try {
      if (disabled || root.navigator?.globalPrivacyControl === true) return null;
      const saved = root.localStorage.getItem(KEY);
      if (!saved) return null;
      const {id, until} = JSON.parse(saved);
      if (typeof id === 'string' && UUID.test(id) && Number.isSafeInteger(until) &&
          until > Date.now() && until <= Date.now() + PERIOD) return id;
      root.localStorage.removeItem(KEY);
    } catch { /* No consent can be verified. */ }
    return null;
  };
  const sync = () => { box.checked = Boolean(read()); };
  box.addEventListener('change', () => {
    disabled = !box.checked;
    try {
      if (disabled) root.localStorage.removeItem(KEY);
      else if (!read() && root.navigator?.globalPrivacyControl !== true) {
        root.localStorage.setItem(KEY, JSON.stringify({id:root.crypto.randomUUID(), until:Date.now()+PERIOD}));
      }
    } catch { disabled = true; }
    sync();
  });
  root.addEventListener('storage', sync);
  root.addEventListener('pageshow', sync);
  sync();
  return () => box.checked ? read() : null;
}

const box = globalThis.document?.getElementById?.('browser-count');
export const browserCountId = box?.addEventListener && globalThis.addEventListener
  ? installBrowserCount(box) : () => null;
