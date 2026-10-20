const form = document.getElementById('form');
const btn = document.getElementById('submit');
const notice = document.getElementById('notice');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

async function loadNights() {
  const box = document.getElementById('nights');
  try {
    const out = await (await fetch('/api/waitlist?nights=1')).json();
    box.innerHTML = out.nights.map((n) => `<label class="choice"><input type="radio" name="night" value="${esc(n.date)}"><span>${esc(n.label)}</span></label>`).join('');
  } catch {
    box.innerHTML = '<p class="fine" style="margin:0">Could not load nights. Please refresh the page.</p>';
  }
}
loadNights();

function showErrors(fields = {}) {
  for (const box of form.querySelectorAll('[data-f]')) {
    const name = box.dataset.f;
    box.classList.toggle('invalid', Boolean(fields[name]));
    box.querySelector('.err')?.remove();
    if (fields[name]) box.insertAdjacentHTML('beforeend', `<span class="err" role="alert">${esc(fields[name])}</span>`);
  }
  const first = Object.keys(fields)[0];
  if (first) form.querySelector(`[name="${first}"]`)?.focus();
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
