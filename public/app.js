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
  tableIds: [], // one or more tables, booked together as one reservation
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
    const { date, screen, tableIds, form, available, confirmation, requestId } = state;
    sessionStorage.setItem(STORE, JSON.stringify({ date, screen, tableIds, form, available, confirmation, requestId }));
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
// The selected tables, in map order.
const selected = () => state.data.plan.tables.filter((t) => state.tableIds.includes(t.localId));
const sum = (tables, field) => tables.reduce((n, t) => n + t[field], 0);
const namesOf = (tables) => (tables.length === 1 ? tables[0].displayName : tables.map((t) => t.label).join(' + '));
const capacityText = (tables) => (tables.length === 1 ? guestsText(tables[0]) : `Up to ${sum(tables, 'maximumCapacity')} guests`);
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
      const on = state.tableIds.includes(t.localId);
      const cls = `table${on ? ' selected' : ''}${gone ? ' gone' : ''}`;
      const a11y = gone
        ? 'aria-disabled="true"'
        : `tabindex="0" role="button" aria-pressed="${on}" aria-label="${esc(t.displayName)}, ${plural(t.bottleMinimum, 'bottle')} minimum"`;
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
  const sel = selected();
  const one = sel.length === 1 ? sel[0] : null;
  const sheet = sel.length
    ? `<div class="sheet-row">
         <div><p class="eyebrow">${one ? esc(state.data.categories[one.category]?.label || '') : `${sel.length} tables`}</p><p class="sheet-title">${esc(namesOf(sel))}</p></div>
         <p class="sheet-facts"><b>${capacityText(sel)}</b><br><b>${plural(sum(sel, 'bottleMinimum'), 'bottle')} minimum</b><br>${one ? 'Tap another table to add it' : 'Tap a table again to remove it'}</p>
       </div>
       <button class="btn" data-act="continue">Continue</button>`
    : `<p class="sheet-hint">Tap a table to select it. Tap more than one to book them together.</p>`;

  return `<section class="screen">
    ${state.notice ? `<div class="notice" role="alert"><strong>${esc(state.notice.title)}</strong><span>${esc(state.notice.text)}</span></div>` : ''}
    <p class="eyebrow">Step 1 of 3</p>
    <h2>Choose your night</h2>
    ${datePicker()}
    <h2>Select your table(s)</h2>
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
  const sel = selected();
  const planned = state.form.plannedBottles;
  return `<div class="card">
    <div class="card-head"><h3>${esc(namesOf(sel))}</h3><button class="link" data-act="change">Change</button></div>
    <p class="fine" style="margin-top:6px">${capacityText(sel)} · ${sel.length === 1 ? esc(sel[0].description) : `${sel.length} tables`}</p>
    <div class="pair">
      <div class="required"><span class="k">${sel.length === 1 ? 'Table minimum' : 'Combined minimum'}</span><span class="v">${plural(sum(sel, 'bottleMinimum'), 'bottle')}</span></div>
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
  const sel = selected();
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
      <p class="fine" style="margin:-6px 0 14px">${sel.length === 1 ? "This table's minimum" : 'Your combined minimum'} is ${plural(sum(sel, 'bottleMinimum'), 'bottle')}. Telling us what you expect to order helps us prepare and is not a commitment.</p>
      <div class="field">
        <label for="notes">Notes or special requests <span class="opt">(optional)</span></label>
        <textarea id="notes" name="notes" maxlength="200" placeholder="Birthday, anniversary…">${esc(state.form.notes)}</textarea>
      </div>
      <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <div class="sheet"><div class="sheet-inner sheet-actions"><button class="btn back" type="button" data-act="back">Back</button><button class="btn" type="submit">Review reservation</button></div></div>
    </form>
  </section>`;
}

// Mirrors the server's rules so most mistakes are caught before a round trip.
function validateForm() {
  const f = state.form;
  const sel = selected();
  const capacity = sum(sel, 'maximumCapacity');
  const e = {};
  const digits = f.phone.replace(/\D/g, '');
  if (!f.firstName.trim()) e.firstName = 'Please enter your first name.';
  if (!f.lastName.trim()) e.lastName = 'Please enter your last name.';
  if (!f.phone.trim()) e.phone = 'Please enter your phone number.';
  else if (f.phone.trim().startsWith('+') ? digits.length < 8 || digits.length > 15 : !/^1?[2-9]\d{9}$/.test(digits)) e.phone = 'Please enter a valid phone number.';
  if (!f.partySize) e.partySize = 'Please enter how many guests are coming.';
  else if (f.partySize > capacity) e.partySize = `${sel.length > 1 ? 'Your tables seat' : 'This table seats'} up to ${capacity}. Add another table or text us for a bigger group.`;
  state.errors = e;
  return Object.keys(e).length === 0;
}

// ---------- Screen 3: review ----------

function reviewScreen() {
  const f = state.form;
  const sel = selected();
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
    <p class="fine">By confirming you agree to the ${plural(sum(sel, 'bottleMinimum'), 'bottle')} minimum for ${esc(namesOf(sel))}.</p>
    <div class="sheet"><div class="sheet-inner sheet-actions">
      <button class="btn back" type="button" data-act="back" ${state.submitting ? 'disabled' : ''}>Back</button>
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
        <div><dt>${c.tableIds?.length > 1 ? 'Tables' : 'Table'}</dt><dd>${esc(c.tableName)}</dd></div>
        <div><dt>Date</dt><dd>${esc(c.dateLabel)}</dd></div>
        ${c.doors ? `<div><dt>Doors</dt><dd>${esc(c.doors)}</dd></div>` : ''}
        <div><dt>Party</dt><dd>Party of ${c.partySize}</dd></div>
        <div><dt>${c.tableIds?.length > 1 ? 'Combined minimum' : 'Table minimum'}</dt><dd>${plural(c.bottleMinimum, 'bottle')}</dd></div>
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
        tableIds: state.tableIds,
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
    // Tables that are still free stay selected; only the taken ones are dropped.
    const asked = selected();
    state.available = body.availableTableIds || [];
    const lost = asked.filter((t) => !state.available.includes(t.localId));
    state.tableIds = state.tableIds.filter((id) => state.available.includes(id));
    state.requestId = null;
    const title =
      asked.length === 1 ? 'That table was just reserved.' : `${lost.map((t) => t.label).join(' and ')} ${lost.length === 1 ? 'was' : 'were'} just reserved.`;
    const kept = state.tableIds.length;
    state.notice = !state.available.length
      ? { title, text: 'There are no other tables open that night. Choose another date, or text us and we will help.' }
      : kept
        ? { title, text: `Your other ${kept === 1 ? 'table is' : 'tables are'} still selected. Choose a replacement, or continue without one.` }
        : { title, text: 'Please choose another table.' };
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
  // Tapping toggles: a second tap takes the table back out.
  state.tableIds = state.tableIds.includes(id) ? state.tableIds.filter((x) => x !== id) : [...state.tableIds, id];
  state.requestId = null; // a different selection is a new attempt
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
  state.tableIds = selected().map((t) => t.localId);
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
    state.form[name] = Math.max(0, Math.min(name === 'partySize' ? 200 : 50, (state.form[name] || 0) + Number(step.dataset.by)));
    delete state.errors[name];
    save();
    return render();
  }

  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'continue' && selected().length) { state.notice = null; go('info'); }
  if (act === 'change') { readForm(); state.notice = null; go('select'); }
  if (act === 'edit') { state.notice = null; go('info'); }
  if (act === 'confirm') confirm();
  // Back one step. Same as Change (Step 2) and Edit (Step 3), so selections and typed details are kept.
  if (act === 'back' && state.screen === 'info') { readForm(); state.notice = null; go('select'); }
  if (act === 'back' && state.screen === 'review' && !state.submitting) { state.notice = null; go('info'); }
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
  state.tableIds = Array.isArray(state.tableIds) ? selected().map((t) => t.localId) : [];
  if (state.screen !== 'success' && !state.tableIds.length) state.screen = 'select';
  render();
}

start();
