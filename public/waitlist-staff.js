// Staff view. The passcode can come from the link (#key=...) or be typed once;
// either way it is remembered on this device.
const app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const store = {
  get() { try { return localStorage.getItem('wlStaffKey') || ''; } catch { return ''; } },
  set(v) { try { v ? localStorage.setItem('wlStaffKey', v) : localStorage.removeItem('wlStaffKey'); } catch {} },
};
let key = new URLSearchParams(location.hash.slice(1)).get('key') || store.get();
if (location.hash) history.replaceState(null, '', location.pathname);
let timer;

const TZ = 'America/Chicago';
const fmtTime = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
function waited(iso, now) {
  const m = Math.max(0, Math.floor((now - new Date(iso)) / 60000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hr ${m % 60} min`;
  return `${Math.floor(h / 24)} d ${h % 24} hr`;
}
const prettyPhone = (p) => (/^\+1\d{10}$/.test(p) ? `(${p.slice(2, 5)}) ${p.slice(5, 8)}-${p.slice(8)}` : p);

function askKey(msg) {
  clearInterval(timer);
  app.innerHTML = `
    <form id="k" novalidate>
      ${msg ? `<p class="notice">${esc(msg)}</p>` : ''}
      <div class="field"><label for="key">Staff passcode</label>
        <input id="key" type="password" autocomplete="current-password" required></div>
      <button class="btn" type="submit">View waitlist</button>
    </form>`;
  document.getElementById('k').addEventListener('submit', (e) => {
    e.preventDefault();
    key = document.getElementById('key').value.trim();
    load();
  });
}

async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { 'content-type': 'application/json', 'x-staff-key': key } });
  const out = await res.json().catch(() => ({}));
  if (res.status === 401) { store.set(''); askKey(key ? 'That passcode did not work.' : ''); return null; }
  if (!res.ok) throw new Error(out.message || `Error ${res.status}`);
  store.set(key);
  return out;
}

async function load() {
  if (!key) return askKey();
  let out;
  try {
    out = await api('/api/waitlist');
  } catch (err) {
    document.getElementById('status')?.replaceChildren(`Could not refresh: ${err.message}`);
    return;
  }
  if (!out) return;
  render(out.entries, new Date(out.now));
  clearInterval(timer);
  timer = setInterval(load, 30000);
}

function render(entries, now) {
  const head = `<div class="toolbar"><span id="status">${entries.length} waiting · updated ${now.toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })}</span>
    <button class="rm" id="refresh">Refresh</button></div>`;
  if (!entries.length) {
    app.innerHTML = head + '<p class="empty-list">Nobody is on the waitlist.</p>';
  } else {
    app.innerHTML = head + entries.map((e, i) => `
      <div class="card entry">
        <span class="pos">${i + 1}</span>
        <div>
          <p class="who">${esc(e.firstName)} ${esc(e.lastName)}</p>
          <p class="meta"><a href="tel:${esc(e.phone)}">${esc(prettyPhone(e.phone))}</a></p>
          <div class="tags"><span class="tag">Party of ${e.partySize}</span><span class="tag">${esc(e.bottles)} ${e.bottles === '1' ? 'bottle' : 'bottles'}</span></div>
          <p class="since">Joined ${esc(fmtTime(e.createdAt))} · waiting ${waited(e.createdAt, now)}</p>
        </div>
        <button class="rm" data-id="${e.id}" data-name="${esc(e.firstName)} ${esc(e.lastName)}">Remove</button>
      </div>`).join('');
  }
  document.getElementById('refresh').onclick = load;
}

app.addEventListener('click', async (ev) => {
  const b = ev.target.closest('button[data-id]');
  if (!b) return;
  if (!confirm(`Remove ${b.dataset.name} from the waitlist?`)) return;
  b.disabled = true;
  try {
    await api('/api/waitlist/remove', { method: 'POST', body: JSON.stringify({ id: Number(b.dataset.id) }) });
  } catch (err) {
    alert(`Could not remove: ${err.message}`);
  }
  load();
});

load();
