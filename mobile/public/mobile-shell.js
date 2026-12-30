/**
 * The phone app's stand-ins for two things NativePHP's Android WebView doesn't do.
 *
 * 1. `<input type="file">` opens nothing: the WebView has no file chooser. A click on
 *    one here opens the system document picker instead (MobileFileController::pick),
 *    and the chosen file is handed to the input as a real File, followed by a
 *    `change` event. The page's own handler reads and validates it, exactly as in a
 *    browser: project files, takes and arrangements keep their contracts.
 * 2. `<a download>` saves nothing: the WebView has no download handler. A click on
 *    one with a blob: or data: URL uploads the bytes to the app's storage and offers
 *    Save to device (the system Save dialog) or Share (the share sheet).
 *
 * Loaded only by the mobile shell (resources/views/platform-head.blade.php). The
 * browser and desktop builds never see it, so their behaviour is unchanged.
 */

const PICKED = 'Smronju\\NativephpDocumentPicker\\Events\\DocumentPicked';
const SAVED = 'Smronju\\NativephpDocumentPicker\\Events\\DocumentSaved';
/** Under the WebView body bridge's 16 MB per request, with room for its base64 hop. */
const CHUNK = 4 * 1024 * 1024;

const shell = {
  /** The last outcome of each step, for diagnostics and the browser check. */
  log: [],
  note(kind, detail) {
    shell.log.push({ at: new Date().toISOString(), kind, detail });
    if (shell.log.length > 50) shell.log.shift();
  },
};
window.__BCKGRND_MOBILE__ = shell;

/** Native events arrive as a `native-event` CustomEvent on document. */
function nextNativeEvent(name) {
  return new Promise((resolve) => {
    const on = (e) => {
      if (e.detail?.event !== name) return;
      document.removeEventListener('native-event', on);
      resolve(e.detail.payload ?? {});
    };
    document.addEventListener('native-event', on);
  });
}

async function api(path, init = {}) {
  const res = await fetch(path, { ...init, headers: { Accept: 'application/json', ...(init.headers ?? {}) } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.message || `${path} failed (${res.status})`);
  return body;
}

// ---- In: the file chooser ---------------------------------------------------------

// The latest pick wins. If a picker's answer never came (the plugin failed, the app was
// killed behind it), the next Import must still work, so nothing waits on the old one.
let pickGeneration = 0;

async function pickInto(input) {
  const generation = ++pickGeneration;
  try {
    const picked = nextNativeEvent(PICKED);
    await api('/api/mobile/files/pick', { method: 'POST' });
    const { path } = await picked;
    if (generation !== pickGeneration) return;
    if (!path) { shell.note('pick', 'cancelled'); return; }
    const { name, text } = await api(`/api/mobile/files/picked?path=${encodeURIComponent(path)}`);
    const file = new File([text], name, { type: name.endsWith('.json') ? 'application/json' : 'text/plain' });
    const list = new DataTransfer();
    list.items.add(file);
    input.files = list.files;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    shell.note('pick', name);
  } catch (e) {
    shell.note('pick-error', e.message);
    toast(`Couldn't open the file: ${e.message}`);
  }
}

const inputClick = HTMLInputElement.prototype.click;
HTMLInputElement.prototype.click = function click() {
  if (this.type !== 'file') return inputClick.call(this);
  void pickInto(this);
};
if (HTMLInputElement.prototype.showPicker) {
  const showPicker = HTMLInputElement.prototype.showPicker;
  HTMLInputElement.prototype.showPicker = function picker() {
    if (this.type !== 'file') return showPicker.call(this);
    void pickInto(this);
  };
}
// A visible file input tapped directly.
document.addEventListener('click', (e) => {
  const input = e.target instanceof HTMLInputElement && e.target.type === 'file' ? e.target : null;
  if (!input || !e.isTrusted) return;
  e.preventDefault();
  void pickInto(input);
}, true);

// ---- Out: downloads ---------------------------------------------------------------

async function upload(blob, name) {
  const id = crypto.randomUUID();
  try {
    for (let offset = 0; offset < blob.size || offset === 0; offset += CHUNK) {
      const part = await blob.slice(offset, offset + CHUNK).arrayBuffer();
      await api(`/api/mobile/files/outbox/${id}?offset=${offset}`, {
        method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: part,
      });
      if (blob.size === 0) break;
    }
  } catch (e) {
    // Hundreds of MB on a phone that may be full: take it away now, not with the next export.
    await api(`/api/mobile/files/outbox/${id}/discard`, { method: 'POST' }).catch(() => {});
    throw e;
  }
  const done = await api(`/api/mobile/files/outbox/${id}/finish`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, size: blob.size }),
  });
  return { id, name: done.name };
}

// The page's CSP (connect-src 'self') forbids fetch() on a blob: URL, so remember each
// Blob as its URL is made. A download is clicked in the same turn its URL is made, and
// revoked after, so the lookup always finds it.
const blobs = new Map();
const createObjectURL = URL.createObjectURL;
const revokeObjectURL = URL.revokeObjectURL;
URL.createObjectURL = function create(obj) {
  const url = createObjectURL.call(URL, obj);
  if (obj instanceof Blob) blobs.set(url, obj);
  return url;
};
URL.revokeObjectURL = function revoke(url) {
  blobs.delete(url);
  return revokeObjectURL.call(URL, url);
};

function blobOf(href) {
  if (href.startsWith('blob:')) {
    const blob = blobs.get(href);
    if (!blob) throw new Error('the file was already released');
    return blob;
  }
  const [head, data = ''] = href.slice(5).split(',', 2);
  const type = head.replace(/;base64$/, '');
  const bytes = head.endsWith(';base64') ? Uint8Array.from(atob(data), (c) => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(data));
  return new Blob([bytes], { type });
}

async function deliver(href, name) {
  let sheet = null;
  try {
    const blob = blobOf(href);
    sheet = offer(name, blob.size);
    const file = await upload(blob, name);
    shell.note('upload', `${file.name} · ${blob.size} bytes`);
    sheet.ready(file);
  } catch (e) {
    shell.note('upload-error', e.message);
    if (sheet) sheet.failed(e.message);
    else toast(`Couldn't save ${name}: ${e.message}`);
  }
}

const anchorClick = HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click = function click() {
  if (this.hasAttribute('download') && /^(blob|data):/.test(this.href)) {
    void deliver(this.href, this.getAttribute('download') || 'bckgrnd-export');
    return;
  }
  return anchorClick.call(this);
};
document.addEventListener('click', (e) => {
  const a = e.target instanceof Element ? e.target.closest('a[download]') : null;
  if (!a || !/^(blob|data):/.test(a.href)) return;
  e.preventDefault();
  void deliver(a.href, a.getAttribute('download') || 'bckgrnd-export');
}, true);

// ---- The Save / Share sheet -------------------------------------------------------

const style = document.createElement('style');
style.textContent = `
.mshell-sheet { position: fixed; inset: auto 0 0 0; z-index: 2147483000; margin: 0; max-width: none; width: 100%;
  border: 0; border-top: 1px solid color-mix(in oklab, var(--color-accent, #c8f54a) 40%, transparent);
  border-radius: 16px 16px 0 0; background: var(--color-panel, #121417); color: var(--color-fg, #eef0f2);
  padding: 16px max(16px, var(--inset-right, 0px)) calc(16px + max(var(--inset-bottom, 0px), env(safe-area-inset-bottom, 0px))) max(16px, var(--inset-left, 0px));
  font: 14px/1.4 Outfit, system-ui, sans-serif; }
.mshell-sheet::backdrop { background: rgb(0 0 0 / .55); }
.mshell-sheet h2 { margin: 0 0 4px; font-size: 16px; font-weight: 700; overflow-wrap: anywhere; }
.mshell-sheet p { margin: 0 0 12px; color: var(--color-muted, #9aa1a9); font-size: 13px; }
.mshell-row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.mshell-row button, .mshell-close { min-height: 48px; border-radius: 12px; border: 1px solid #2a2e34; background: #1b1e22;
  color: inherit; font: inherit; font-weight: 600; }
.mshell-row button:first-child { background: var(--color-accent, #c8f54a); color: #0b0c0e; border-color: transparent; }
.mshell-row button:disabled { opacity: .45; }
.mshell-close { width: 100%; margin-top: 8px; }
.mshell-toast { position: fixed; left: 50%; transform: translateX(-50%); z-index: 2147483001;
  bottom: calc(88px + var(--inset-bottom, 0px)); max-width: calc(100vw - 32px); padding: 10px 14px; border-radius: 10px;
  background: #22262b; color: #eef0f2; font: 13px/1.35 Outfit, system-ui, sans-serif; box-shadow: 0 8px 24px rgb(0 0 0 / .4); }
`;
document.head.append(style);

function sizeOf(bytes) {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function offer(name, bytes) {
  const dialog = document.createElement('dialog');
  dialog.className = 'mshell-sheet';
  dialog.setAttribute('aria-label', `Save ${name}`);
  dialog.innerHTML = `<h2></h2><p role="status">Preparing…</p>
    <div class="mshell-row"><button type="button" data-act="save" disabled>Save to device</button>
    <button type="button" data-act="share" disabled>Share</button></div>
    <button type="button" class="mshell-close">Done</button>`;
  dialog.querySelector('h2').textContent = name;
  const status = dialog.querySelector('p');
  const buttons = [...dialog.querySelectorAll('[data-act]')];
  let file = null;
  const close = () => { dialog.close(); dialog.remove(); window.removeEventListener('popstate', close); };
  dialog.querySelector('.mshell-close').addEventListener('click', () => history.back());
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); history.back(); });
  // Back closes the sheet, not the workspace behind it.
  history.pushState({ mshell: 'sheet' }, '');
  window.addEventListener('popstate', close);
  for (const b of buttons) {
    b.addEventListener('click', async () => {
      if (!file) return;
      const act = b.dataset.act;
      try {
        const saved = act === 'save' ? nextNativeEvent(SAVED) : null;
        await api(`/api/mobile/files/outbox/${file.id}/${act}`, { method: 'POST' });
        if (saved) {
          status.textContent = 'Choose where to save it…';
          const { name: where } = await saved;
          status.textContent = where ? `Saved as ${where}.` : 'Not saved.';
          shell.note('save', where ?? 'cancelled');
        } else {
          status.textContent = 'Opened the share sheet.';
          shell.note('share', file.name);
        }
      } catch (e) {
        status.textContent = e.message;
        shell.note(`${act}-error`, e.message);
      }
    });
  }
  document.body.append(dialog);
  dialog.showModal();
  return {
    ready(f) {
      file = f;
      status.textContent = `${sizeOf(bytes)} · ready`;
      for (const b of buttons) b.disabled = false;
      buttons[0].focus();
    },
    /** The file never got here: say so in the sheet, which covers everything else. */
    failed(reason) { status.textContent = `Couldn't prepare it: ${reason}`; },
  };
}

let toastTimer = 0;
function toast(text) {
  document.querySelector('.mshell-toast')?.remove();
  const el = document.createElement('div');
  el.className = 'mshell-toast';
  el.setAttribute('role', 'alert');
  el.textContent = text;
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 5000);
}
