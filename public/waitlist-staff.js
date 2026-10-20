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

let clockOffset = 0; // server time minus this device's time, so timers match the server

async function load() {
  if (!key) return askKey();
  let out;
  try {
    out = await api('/api/waitlist');
  } catch (err) {
    document.getElementById('status')?.replaceChildren(`Could not update: ${err.message}`);
    return;
  }
  if (!out) return;
  clockOffset = new Date(out.now) - Date.now();
  render(out.entries);
  clearInterval(timer);
  timer = setInterval(load, 30000);
}

const serverNow = () => new Date(Date.now() + clockOffset);
const fmtClock = (iso) => new Date(iso).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
const fmtDay = (iso) => new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' });

function card(e, i, now) {
  return `
    <div class="card entry">
      <span class="pos">${i + 1}</span>
      <div>
        <p class="who">${esc(e.firstName)} ${esc(e.lastName)}</p>
        <p class="meta"><a href="tel:${esc(e.phone)}">${esc(prettyPhone(e.phone))}</a></p>
        <div class="tags">
          ${e.nightLabel ? `<span class="tag tag-night">${esc(e.nightLabel)}</span>` : ''}
          <span class="tag">Party of ${e.partySize}</span>
          <span class="tag">${esc(e.bottles)} ${e.bottles === '1' ? 'bottle' : 'bottles'}</span>
        </div>
        <p class="since">Joined ${esc(fmtClock(e.createdAt))} on ${esc(fmtDay(e.createdAt))}</p>
      </div>
      <div class="side">
        <span class="timer" data-since="${esc(e.createdAt)}" title="Time waiting">${waited(e.createdAt, now)}</span>
        <button class="rm" data-remove="${e.id}" data-name="${esc(e.firstName)} ${esc(e.lastName)}">Remove</button>
      </div>
    </div>`;
}

let count = 0;
function render(entries) {
  const now = serverNow();
  count = entries.length;
  app.innerHTML = `
    <div class="toolbar"><span id="status">${count} waiting · updates automatically</span>
      <button class="rm danger" id="clear" ${count ? '' : 'disabled'}>Clear waitlist</button></div>
    ${count ? entries.map((e, i) => card(e, i, now)).join('') : '<p class="empty-list">Nobody is on the waitlist.</p>'}`;
}

// Waiting timers tick every 15 seconds between server updates.
setInterval(() => {
  const now = serverNow();
  for (const t of document.querySelectorAll('.timer')) t.textContent = waited(t.dataset.since, now);
}, 15000);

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
  if (ev.target.closest('#clear')) {
    if (!confirm(`Are you sure you want to clear the waitlist?\n\nThis removes all ${count} ${count === 1 ? 'person' : 'people'} on the list. It cannot be undone.`)) return;
    try {
      await api('/api/waitlist/clear', { method: 'POST', body: '{}' });
    } catch (err) {
      alert(`Could not clear: ${err.message}`);
    }
    undoBar.hidden = true;
    return load();
  }
  const rm = ev.target.closest('button[data-remove]');
  if (!rm) return;
  rm.disabled = true;
  rm.closest('.entry').style.opacity = '0.4';
  const id = Number(rm.dataset.remove);
  if (await setStatus(id, 'removed')) offerUndo(id, rm.dataset.name);
});

load();
