// Customer booking flow: select -> info -> review -> success.
// Table data comes from /api/event. Availability is unknown to this page
// until a booking attempt is refused; only then does the server send it.

const app = document.getElementById('app');
const linkDate = new URLSearchParams(location.search).get('date') || '';
const STORE = 'lobby-booking';

const state = {
  data: null,
  date: null, // the night being booked, YYYY-MM-DD
  screen: 'select',
  tableId: null,
  form: { firstName: '', lastName: '', phone: '', partySize: 0, plannedBottles: 0, notes: '', website: '' },
  errors: {},
  notice: null, // { title, text }
  available: null, // null = never told. Set only after a conflict.
  submitting: false,
  requestId: null,
  confirmation: null,
};

// Survive a refresh, including one right after confirming.
function save() {
  try {
    const { date, screen, tableId, form, available, confirmation, requestId } = state;
    sessionStorage.setItem(STORE, JSON.stringify({ date, screen, tableId, form, available, confirmation, requestId }));
  } catch {}
}
function restore() {
  try {
    Object.assign(state, JSON.parse(sessionStorage.getItem(STORE) || '{}'));
  } catch {}
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const guestsText = (t) => (t.minimumCapacity > 1 ? `${t.minimumCapacity}–${t.maximumCapacity} guests` : `Up to ${t.maximumCapacity} guests`);
const table = () => state.data.plan.tables.find((t) => t.localId === state.tableId) || null;
const isGone = (t) => state.available !== null && !state.available.includes(t.localId);
const newRequestId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());

function prettyPhone(raw) {
  const d = String(raw).replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : raw;
}

function go(screen) {
  state.screen = screen;
  save();
  render();
  // Animate on a change of screen only, not on every tap within one.
  app.querySelector('.screen')?.classList.add('enter');
  app.querySelector('.sheet')?.classList.add('enter');
  window.scrollTo({ top: 0 });
}

// ---------- Screen 1: select ----------

function shapeSvg(shape, x, y, w, h, cls = '') {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const c = cls ? ` class="${cls}"` : '';
  if (shape === 'circle') return `<ellipse${c} cx="${cx}" cy="${cy}" rx="${w / 2}" ry="${h / 2}"/>`;
  if (shape === 'diamond') {
    const side = w / Math.SQRT2;
    return `<rect${c} x="${cx - side / 2}" y="${cy - side / 2}" width="${side}" height="${side}" rx="0.8" transform="rotate(45 ${cx} ${cy})"/>`;
  }
  return `<rect${c} x="${x}" y="${y}" width="${w}" height="${h}" rx="1.4"/>`;
}

function mapSvg() {
  const { plan } = state.data;
  const fixtures = plan.fixtures
    .map((f) => {
      const label = f.label ? `<text class="fixture-label" x="${f.x + f.width / 2}" y="${f.y + f.height / 2}">${esc(f.label)}</text>` : '';
      return shapeSvg(f.shape, f.x, f.y, f.width, f.height, f.solid ? 'fixture solid' : 'fixture') + label;
    })
    .join('');

  const tables = plan.tables
    .map((t) => {
      const { x, y } = t.position;
      const cx = x + t.width / 2;
      const cy = y + t.height / 2;
      const gone = isGone(t);
      const cls = `table${t.localId === state.tableId ? ' selected' : ''}${gone ? ' gone' : ''}`;
      const a11y = gone
        ? 'aria-disabled="true"'
        : `tabindex="0" role="button" aria-pressed="${t.localId === state.tableId}" aria-label="${esc(t.displayName)}, ${plural(t.bottleMinimum, 'bottle')} minimum"`;
      return `<g class="${cls}" data-table="${esc(t.localId)}" ${a11y}>
        <circle class="hit" cx="${cx}" cy="${cy}" r="${Math.max(t.width, t.height) / 2 + 0.4}"/>
        ${shapeSvg(t.shape, x, y, t.width, t.height)}
        <text x="${cx}" y="${cy}">${esc(t.label)}</text></g>`;
    })
    .join('');

  return `<svg class="map" viewBox="0 0 ${plan.width} ${plan.height}" role="group" aria-label="Table map">${fixtures}${tables}</svg>`;
}

// Minimums are stated in the boxes under the map; capacity is stated once here.
function capacityNote() {
  const sizes = [...new Set(state.data.plan.tables.map((t) => t.maximumCapacity))];
  return sizes.length === 1 ? `<p class="map-note">* Table capacity = ${sizes[0]} people</p>` : '';
}

function datePicker() {
  return `<div class="dates-row">
    <button type="button" class="dates-arrow prev" data-scroll="-1" aria-label="Earlier dates" hidden>‹</button>
    <button type="button" class="dates-arrow next" data-scroll="1" aria-label="More dates" hidden>›</button>
    <div class="dates" role="radiogroup" aria-label="Choose your date">${state.data.dates
    .map((d) => {
      const on = d.date === state.data.event.date;
      return `<button type="button" class="date${on ? ' on' : ''}" role="radio" aria-checked="${on}" data-date="${d.date}"><span>${esc(d.weekday)}</span><b>${esc(d.day)}</b>${d.title ? `<i>${esc(d.title)}</i>` : ''}</button>`;
    })
    .join('')}</div></div>`;
}

// Show each arrow only when there are more dates in that direction.
function syncDateArrows() {
  const strip = app.querySelector('.dates');
  if (!strip) return;
  app.querySelector('.dates-arrow.prev').hidden = strip.scrollLeft < 8;
  app.querySelector('.dates-arrow.next').hidden = strip.scrollLeft + strip.clientWidth > strip.scrollWidth - 8;
}

function legend() {
  const { plan, categories } = state.data;
  return Object.entries(categories)
    .map(([key, c]) => {
      const mins = [...new Set(plan.tables.filter((t) => t.category === key).map((t) => t.bottleMinimum))].sort((a, b) => a - b);
      if (!mins.length) return '';
      const min = mins.length === 1 ? plural(mins[0], 'bottle') : `${mins[0]}–${mins.at(-1)} bottle`;
      return `<li><b>${esc(c.label)}</b><span>${min} minimum</span></li>`;
    })
    .join('');
}

function selectScreen() {
  const { venue } = state.data;
  const t = table();
  const sheet = t
    ? `<div class="sheet-row">
         <div><p class="eyebrow">${esc(state.data.categories[t.category]?.label || '')}</p><p class="sheet-title">${esc(t.displayName)}</p></div>
         <p class="sheet-facts"><b>${guestsText(t)}</b><br><b>${plural(t.bottleMinimum, 'bottle')} minimum</b><br>${esc(t.description)}</p>
       </div>
       <button class="btn" data-act="continue">Continue</button>`
    : `<p class="sheet-hint">Tap a table to see its details</p>`;

  return `<section class="screen">
    ${state.notice ? `<div class="notice" role="alert"><strong>${esc(state.notice.title)}</strong><span>${esc(state.notice.text)}</span></div>` : ''}
    <p class="eyebrow">Step 1 of 3</p>
    <h2>Choose your night</h2>
    ${datePicker()}
    <h2>Select your table</h2>
    <p class="sub">${esc(venue.bookingInfo)}${venue.bottleMenu?.url ? ` View our <a class="menu-link" href="${esc(venue.bottleMenu.url)}" target="_blank" rel="noopener">${esc(venue.bottleMenu.label)}</a>.` : ''}</p>
    <div class="map-wrap">${capacityNote()}${mapSvg()}</div>
    <ul class="legend">${legend()}</ul>
    <details class="info"><summary>Dress code</summary><div>${esc(venue.dressCode)}</div></details>
    <details class="info"><summary>Good to know</summary><div><ul>${venue.policies.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>${venue.contactLine ? `<p>${esc(venue.contactLine)}</p>` : ''}</div></details>
    <div class="sheet"><div class="sheet-inner">${sheet}</div></div>
  </section>`;
}

// ---------- Screen 2: guest information ----------

function tableCard(withPlanned) {
  const t = table();
  const planned = state.form.plannedBottles;
  return `<div class="card">
    <div class="card-head"><h3>${esc(t.displayName)}</h3><button class="link" data-act="change">Change</button></div>
    <p class="fine" style="margin-top:6px">${guestsText(t)} · ${esc(t.description)}</p>
    <div class="pair">
      <div class="required"><span class="k">Table minimum</span><span class="v">${plural(t.bottleMinimum, 'bottle')}</span></div>
      ${withPlanned ? `<div><span class="k">Planned bottle order</span><span class="v">${planned ? plural(planned, 'bottle') : 'Not specified'}</span></div>` : `<div><span class="k">Date</span><span class="v">${esc(state.data.event.dateLabel.split(',').slice(1).join(',').trim())}</span></div>`}
    </div>
  </div>`;
}

function field(name, label, attrs, optional) {
  const err = state.errors[name];
  return `<div class="field${err ? ' invalid' : ''}">
    <label for="${name}">${label}${optional ? ' <span class="opt">(optional)</span>' : ''}</label>
    <input id="${name}" name="${name}" value="${esc(state.form[name])}" ${attrs} ${err ? `aria-invalid="true" aria-describedby="${name}-err"` : ''}>
    ${err ? `<span class="err" id="${name}-err">${esc(err)}</span>` : ''}
  </div>`;
}

function stepper(name, label, emptyText, optional) {
  const v = state.form[name];
  const err = state.errors[name];
  return `<div class="field${err ? ' invalid' : ''}">
    <span class="label">${label}${optional ? ' <span class="opt">(optional)</span>' : ''}</span>
    <div class="stepper" role="group" aria-label="${label}">
      <button type="button" data-step="${name}" data-by="-1" aria-label="Fewer">−</button>
      <output class="${v ? '' : 'empty'}">${v || emptyText}</output>
      <button type="button" data-step="${name}" data-by="1" aria-label="More">+</button>
    </div>
    ${err ? `<span class="err">${esc(err)}</span>` : ''}
  </div>`;
}

function infoScreen() {
  const t = table();
  return `<section class="screen">
    <p class="eyebrow">Step 2 of 3</p>
    <h2>Your details</h2>
    <p class="sub">${esc(state.data.event.dateLabel)}</p>
    ${tableCard(false)}
    <form id="guest" novalidate>
      <div class="row2">
        ${field('firstName', 'First name', 'autocomplete="given-name" autocapitalize="words" maxlength="40" required')}
        ${field('lastName', 'Last name', 'autocomplete="family-name" autocapitalize="words" maxlength="40" required')}
      </div>
      ${field('phone', 'Mobile number', 'type="tel" inputmode="tel" autocomplete="tel" maxlength="20" placeholder="(512) 555-0100" required')}
      ${stepper('partySize', 'Party size', 'How many guests?')}
      ${stepper('plannedBottles', 'Planned bottle order', 'Decide later', true)}
      <p class="fine" style="margin:-6px 0 14px">This table's minimum is ${plural(t.bottleMinimum, 'bottle')}. Telling us what you expect to order helps us prepare and is not a commitment.</p>
      <div class="field">
        <label for="notes">Notes or special requests <span class="opt">(optional)</span></label>
        <textarea id="notes" name="notes" maxlength="200" placeholder="Birthday, anniversary…">${esc(state.form.notes)}</textarea>
      </div>
      <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <div class="sheet"><div class="sheet-inner"><button class="btn" type="submit">Review reservation</button></div></div>
    </form>
  </section>`;
}

// Mirrors the server's rules so most mistakes are caught before a round trip.
function validateForm() {
  const f = state.form;
  const t = table();
  const e = {};
  const digits = f.phone.replace(/\D/g, '');
  if (!f.firstName.trim()) e.firstName = 'Please enter your first name.';
  if (!f.lastName.trim()) e.lastName = 'Please enter your last name.';
  if (!f.phone.trim()) e.phone = 'Please enter your phone number.';
  else if (f.phone.trim().startsWith('+') ? digits.length < 8 || digits.length > 15 : !/^1?[2-9]\d{9}$/.test(digits)) e.phone = 'Please enter a valid phone number.';
  if (!f.partySize) e.partySize = 'Please enter how many guests are coming.';
  else if (f.partySize > t.maximumCapacity) e.partySize = `This table seats up to ${t.maximumCapacity}. Choose a larger table or text us for a bigger group.`;
  state.errors = e;
  return Object.keys(e).length === 0;
}

// ---------- Screen 3: review ----------

function reviewScreen() {
  const f = state.form;
  const t = table();
  return `<section class="screen">
    ${state.notice ? `<div class="notice" role="alert"><strong>${esc(state.notice.title)}</strong><span>${esc(state.notice.text)}</span></div>` : ''}
    <p class="eyebrow">Step 3 of 3</p>
    <h2>Your reservation</h2>
    <p class="sub">${esc(state.data.event.dateLabel)}${state.data.event.doors ? ` · Doors ${esc(state.data.event.doors)}` : ''}</p>
    ${tableCard(true)}
    <div class="card">
      <div class="card-head"><h3>${esc(f.firstName)} ${esc(f.lastName)}</h3><button class="link" data-act="edit">Edit</button></div>
      <dl class="rows" style="margin-top:10px">
        <div><dt>Party</dt><dd>Party of ${f.partySize}</dd></div>
        <div><dt>Mobile</dt><dd>${esc(prettyPhone(f.phone))}</dd></div>
        ${f.notes.trim() ? `<div><dt>Notes</dt><dd>${esc(f.notes)}</dd></div>` : ''}
      </dl>
    </div>
    <p class="fine">By confirming you agree to the ${plural(t.bottleMinimum, 'bottle')} minimum for ${esc(t.displayName)}.</p>
    <div class="sheet"><div class="sheet-inner">
      <button class="btn" data-act="confirm" ${state.submitting ? 'disabled aria-busy="true"' : ''}>${state.submitting ? '<span class="spinner"></span>Reserving…' : state.notice ? 'Try again' : 'Confirm &amp; reserve'}</button>
    </div></div>
  </section>`;
}

// ---------- Success ----------

function successScreen() {
  const c = state.confirmation;
  const { venue } = state.data;
  return `<section class="screen done">
    <div class="seal" aria-hidden="true">✓</div>
    <p class="eyebrow">Reservation confirmed</p>
    <h2>You're all set${c.firstName ? `, ${esc(c.firstName)}` : ''}.</h2>
    <div class="card">
      <dl class="rows">
        <div><dt>Table</dt><dd>${esc(c.tableName)}</dd></div>
        <div><dt>Date</dt><dd>${esc(c.dateLabel)}</dd></div>
        ${c.doors ? `<div><dt>Doors</dt><dd>${esc(c.doors)}</dd></div>` : ''}
        <div><dt>Party</dt><dd>Party of ${c.partySize}</dd></div>
        <div><dt>Table minimum</dt><dd>${plural(c.bottleMinimum, 'bottle')}</dd></div>
        ${c.plannedBottles ? `<div><dt>Planned bottle order</dt><dd>${plural(c.plannedBottles, 'bottle')}</dd></div>` : ''}
        ${c.reference ? `<div><dt>Reference</dt><dd>${esc(c.reference)}</dd></div>` : ''}
      </dl>
    </div>
    <p class="fine"><b>Dress code.</b> ${esc(venue.dressCode)}</p>
    ${venue.contactLine ? `<p class="fine">${esc(venue.contactLine)}</p>` : ''}
    <p class="thanks">Thank you for booking with ${esc(venue.name)}.</p>
  </section>`;
}

// ---------- Submit ----------

async function confirm() {
  if (state.submitting) return; // double tap
  state.submitting = true;
  state.notice = null;
  state.requestId ||= newRequestId();
  save();
  render();

  let res, body;
  try {
    res = await fetch('/api/reservations', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        date: state.data.event.date,
        tableId: state.tableId,
        ...state.form,
        plannedBottles: state.form.plannedBottles || null,
        requestId: state.requestId,
      }),
    });
    body = await res.json();
  } catch {
    body = null;
  }
  state.submitting = false;

  if (res?.ok && body?.ok && body.reservation) {
    state.confirmation = body.reservation;
    return go('success');
  }

  if (body?.code === 'TABLE_UNAVAILABLE') {
    // Back to the map with real availability. Everything typed is kept.
    state.available = body.availableTableIds || [];
    state.tableId = null;
    state.requestId = null;
    state.notice = state.available.length
      ? { title: 'That table was just reserved.', text: 'Please choose another table.' }
      : { title: 'That table was just reserved.', text: 'There are no other tables open that night. Choose another date, or text us and we will help.' };
    return go('select');
  }

  if (body?.code === 'EVENT') {
    state.notice = { title: 'That date is no longer open.', text: 'Please choose another date.' };
    return go('select');
  }

  if (body?.code === 'VALIDATION' && body.fields && !body.fields.tableId) {
    state.errors = body.fields;
    return go('info');
  }

  state.notice = {
    title: 'We could not complete your reservation.',
    text: body?.message || 'Please check your connection and try again. Nothing was booked.',
  };
  save();
  render();
}

// ---------- Rendering and events ----------

function render() {
  const screens = { select: selectScreen, info: infoScreen, review: reviewScreen, success: successScreen };
  const datesScroll = app.querySelector('.dates')?.scrollLeft; // keep the date strip where the guest left it
  app.innerHTML = screens[state.screen]();
  const dates = app.querySelector('.dates');
  if (dates && datesScroll !== undefined) dates.scrollLeft = datesScroll;
  else app.querySelector('.date.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  dates?.addEventListener('scroll', syncDateArrows, { passive: true });
  syncDateArrows();
}

function pickTable(id) {
  const t = state.data.plan.tables.find((x) => x.localId === id);
  if (!t || isGone(t)) return;
  if (state.tableId !== id) state.requestId = null; // a new table is a new attempt
  state.tableId = id;
  state.notice = null;
  save();
  render();
}

function readForm() {
  const form = document.getElementById('guest');
  if (!form) return;
  for (const name of ['firstName', 'lastName', 'phone', 'notes', 'website']) {
    state.form[name] = form.elements[name]?.value ?? state.form[name];
  }
  save();
}

async function pickDate(date) {
  if (date === state.data.event.date) return;
  try {
    await load(date);
  } catch {
    state.notice = { title: 'We could not load that date.', text: 'Please check your connection and try again.' };
    return render();
  }
  // Availability, the attempt and any error belong to the previous night.
  state.available = null;
  state.requestId = null;
  state.notice = null;
  if (!table()) state.tableId = null;
  save();
  render();
  app.querySelector('.date.on')?.focus();
}

app.addEventListener('click', (e) => {
  const arrow = e.target.closest('[data-scroll]');
  if (arrow) {
    const strip = app.querySelector('.dates');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    return strip.scrollBy({ left: Number(arrow.dataset.scroll) * strip.clientWidth * 0.7, behavior: reduce ? 'auto' : 'smooth' });
  }

  const dateEl = e.target.closest('[data-date]');
  if (dateEl) return pickDate(dateEl.dataset.date);

  const tableEl = e.target.closest('[data-table]');
  if (tableEl) return pickTable(tableEl.dataset.table);

  const step = e.target.closest('[data-step]');
  if (step) {
    readForm();
    const name = step.dataset.step;
    state.form[name] = Math.max(0, Math.min(name === 'partySize' ? 40 : 50, (state.form[name] || 0) + Number(step.dataset.by)));
    delete state.errors[name];
    save();
    return render();
  }

  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'continue' && table()) { state.notice = null; go('info'); }
  if (act === 'change') { readForm(); state.notice = null; go('select'); }
  if (act === 'edit') { state.notice = null; go('info'); }
  if (act === 'confirm') confirm();
});

app.addEventListener('keydown', (e) => {
  const tableEl = e.target.closest?.('[data-table]');
  if (tableEl && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    pickTable(tableEl.dataset.table);
    app.querySelector(`[data-table="${CSS.escape(tableEl.dataset.table)}"]`)?.focus();
  }
});

app.addEventListener('input', (e) => {
  readForm();
  // Clear a field's error as soon as the guest starts fixing it.
  const wrap = e.target.closest('.field.invalid');
  if (wrap) {
    delete state.errors[e.target.name];
    wrap.classList.remove('invalid');
    wrap.querySelector('.err')?.remove();
  }
});

app.addEventListener('submit', (e) => {
  e.preventDefault();
  readForm();
  if (validateForm()) return go('review');
  render();
  app.querySelector('.invalid input, .invalid button')?.focus();
});

// Fetches the catalog for one night. The server falls back to the next open
// night if the date asked for cannot be booked.
async function load(date) {
  const res = await fetch(`/api/event${date ? `?date=${encodeURIComponent(date)}` : ''}`);
  const body = await res.json();
  if (!body.ok) throw new Error(body.message);
  state.data = body;
  state.date = body.event.date;
  document.getElementById('testBanner').hidden = !body.testMode;
  document.getElementById('eventLine').textContent = `${body.event.title ? `${body.event.title} · ` : ''}VIP Tables`;
}

async function start() {
  restore();
  try {
    await load(state.date || linkDate);
  } catch (err) {
    app.innerHTML = `<p class="loading-line">${esc(err?.message && !/fetch|JSON/i.test(err.message) ? err.message : 'We could not load the table map. Please refresh, or text us.')}</p>`;
    return;
  }
  if (!state.confirmation && state.screen === 'success') state.screen = 'select';
  if (state.screen !== 'success' && !table()) { state.tableId = null; state.screen = 'select'; }
  render();
}

start();
