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

let night = null; // which night's tab is open; null = server picks tonight / next open night

async function load() {
  if (!key) return askKey();
  let out;
  try {
    out = await api(`/api/waitlist${night ? `?night=${encodeURIComponent(night)}` : ''}`);
  } catch (err) {
    document.getElementById('status')?.replaceChildren(`Could not refresh: ${err.message}`);
    return;
  }
  if (!out) return;
  night = out.night;
  render(out, new Date(out.now));
  clearInterval(timer);
  timer = setInterval(load, 30000);
}

function card(e, i, now) {
  return `
    <div class="card entry">
      <span class="pos">${i + 1}</span>
      <div>
        <p class="who">${esc(e.firstName)} ${esc(e.lastName)}</p>
        <p class="meta"><a href="tel:${esc(e.phone)}">${esc(prettyPhone(e.phone))}</a></p>
        <div class="tags"><span class="tag">Party of ${e.partySize}</span><span class="tag">${esc(e.bottles)} ${e.bottles === '1' ? 'bottle' : 'bottles'}</span></div>
        <p class="since">Joined ${esc(fmtTime(e.createdAt))} · waiting ${waited(e.createdAt, now)}</p>
      </div>
      <button class="rm" data-remove="${e.id}" data-name="${esc(e.firstName)} ${esc(e.lastName)}">Remove</button>
    </div>`;
}

// Tabs: the next three open nights, plus any later night someone is waiting for.
const visibleNights = (out) => out.nights.filter((n, i) => i < 3 || n.waiting > 0 || n.date === out.night);

function render(out, now) {
  const waiting = out.entries.filter((e) => e.status === 'waiting');
  const tabs = visibleNights(out).map((n) => `<button data-night="${esc(n.date)}" aria-pressed="${n.date === out.night}">${esc(n.label)}${n.waiting ? `<span class="n">${n.waiting}</span>` : ''}</button>`).join('');
  const updated = now.toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
  app.innerHTML = `
    <div class="night-tabs">${tabs}</div>
    <div class="toolbar"><span id="status">${waiting.length} waiting · updated ${updated}</span>
      <button class="rm" id="refresh">Refresh</button></div>
    ${waiting.length ? waiting.map((e, i) => card(e, i, now)).join('') : '<p class="empty-list">Nobody is waiting for this night.</p>'}`;
  document.getElementById('refresh').onclick = load;
}

async function setStatus(id, status) {
  try {
    await api('/api/waitlist/status', { method: 'POST', body: JSON.stringify({ id, status }) });
    return true;
  } catch (err) {
    alert(`Could not update: ${err.message}`);
    return false;
  } finally {
    load();
  }
}

// After Remove, an Undo bar shows for 8 seconds in case of a mis-tap.
const undoBar = document.createElement('div');
undoBar.className = 'undo';
undoBar.hidden = true;
document.body.append(undoBar);
let undoTimer;
function offerUndo(id, name) {
  clearTimeout(undoTimer);
  undoBar.innerHTML = `<span>Removed ${esc(name)}</span><button type="button">Undo</button>`;
  undoBar.hidden = false;
  undoBar.querySelector('button').onclick = () => { undoBar.hidden = true; setStatus(id, 'waiting'); };
  undoTimer = setTimeout(() => { undoBar.hidden = true; }, 8000);
}

app.addEventListener('click', async (ev) => {
  const tab = ev.target.closest('button[data-night]');
  if (tab) { night = tab.dataset.night; return load(); }
  const rm = ev.target.closest('button[data-remove]');
  if (!rm) return;
  rm.disabled = true;
  rm.closest('.entry').style.opacity = '0.4';
  const id = Number(rm.dataset.remove);
  if (await setStatus(id, 'removed')) offerUndo(id, rm.dataset.name);
});

load();
