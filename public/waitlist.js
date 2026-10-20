const form = document.getElementById('form');
const btn = document.getElementById('submit');
const notice = document.getElementById('notice');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Month calendar. Only the nights the server allows (open Thu/Fri/Sat, from
// tonight onward) can be tapped.
const dateBtn = document.getElementById('dateBtn');
const dateText = document.getElementById('dateText');
const nightInput = document.getElementById('night');
const cal = document.getElementById('cal');
const allowed = new Set();
let firstMonth, lastMonth, shown; // 'YYYY-MM'
const ym = (d) => d.slice(0, 7);
const addMonth = (m, n) => { const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5) - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const longLabel = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });

async function loadNights() {
  try {
    const out = await (await fetch('/api/waitlist?nights=1')).json();
    out.nights.forEach((n) => allowed.add(n.date));
    const dates = [...allowed].sort();
    firstMonth = ym(dates[0]);
    lastMonth = ym(dates.at(-1));
    shown = firstMonth;
  } catch {
    dateText.textContent = 'Could not load dates. Please refresh.';
  }
}
loadNights();

function renderCal() {
  const [y, m] = shown.split('-').map(Number);
  const title = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let cells = '<span></span>'.repeat(lead);
  for (let d = 1; d <= days; d++) {
    const iso = `${shown}-${String(d).padStart(2, '0')}`;
    const on = allowed.has(iso);
    cells += `<button type="button" class="day${iso === nightInput.value ? ' sel' : ''}" data-day="${iso}" ${on ? '' : 'disabled'} aria-label="${longLabel(iso)}${on ? '' : ', not available'}">${d}</button>`;
  }
  cal.innerHTML = `
    <div class="cal-head">
      <button type="button" class="cal-nav" data-nav="-1" ${shown <= firstMonth ? 'disabled' : ''} aria-label="Previous month">‹</button>
      <span>${title}</span>
      <button type="button" class="cal-nav" data-nav="1" ${shown >= lastMonth ? 'disabled' : ''} aria-label="Next month">›</button>
    </div>
    <div class="cal-grid cal-dow">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((x) => `<span>${x}</span>`).join('')}</div>
    <div class="cal-grid">${cells}</div>
    <p class="cal-note">Open Thursday, Friday and Saturday nights.</p>`;
}

function openCal(open) {
  if (open && !firstMonth) return;
  cal.hidden = !open;
  dateBtn.setAttribute('aria-expanded', String(open));
  if (open) renderCal();
}

dateBtn.addEventListener('click', () => openCal(cal.hidden));
cal.addEventListener('click', (e) => {
  const nav = e.target.closest('[data-nav]');
  if (nav) { shown = addMonth(shown, Number(nav.dataset.nav)); return renderCal(); }
  const day = e.target.closest('[data-day]');
  if (!day || day.disabled) return;
  nightInput.value = day.dataset.day;
  dateText.textContent = longLabel(day.dataset.day);
  dateBtn.classList.add('filled');
  dateBtn.closest('.field').classList.remove('invalid');
  dateBtn.closest('.field').querySelector('.err')?.remove();
  openCal(false);
  dateBtn.focus();
});

function showErrors(fields = {}) {
  for (const box of form.querySelectorAll('[data-f]')) {
    const name = box.dataset.f;
    box.classList.toggle('invalid', Boolean(fields[name]));
    box.querySelector('.err')?.remove();
    if (fields[name]) box.insertAdjacentHTML('beforeend', `<span class="err" role="alert">${esc(fields[name])}</span>`);
  }
  const first = Object.keys(fields)[0];
  if (first === 'night') { dateBtn.focus(); openCal(true); }
  else if (first) form.querySelector(`[name="${first}"]`)?.focus();
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (btn.disabled) return;
  const data = Object.fromEntries(new FormData(form));
  notice.hidden = true;
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span>Joining…';
  try {
    const res = await fetch('/api/waitlist', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    const out = await res.json();
    if (out.ok) return done(out);
    showErrors(out.fields);
    if (!out.fields) { notice.textContent = out.message || 'Something went wrong. Please try again.'; notice.hidden = false; }
  } catch {
    notice.textContent = 'Could not reach us. Check your connection and try again.';
    notice.hidden = false;
  }
  btn.disabled = false;
  btn.textContent = 'Join waitlist';
});

function done(out) {
  document.getElementById('app').innerHTML = `
    <div class="done">
      <div class="seal">✓</div>
      <h2>${out.alreadyOnList ? 'Already on the list' : "You're on the list"}</h2>
      <p class="thanks">${out.firstName ? `Thanks, ${esc(out.firstName)}.` : 'Thank you.'}</p>
      ${out.night ? `<p class="sub">${esc(out.night)}</p>` : ''}
      <p class="sub">${out.alreadyOnList
        ? 'This phone number is already waiting for that night, so you keep your original place in line.'
        : "We'll reach out if a table opens up. Keep your phone close."}</p>
    </div>`;
  window.scrollTo(0, 0);
}
