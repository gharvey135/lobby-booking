const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

// Returns E.164, or null if it is not a plausible phone number.
export function normalizePhone(raw) {
  const s = String(raw ?? '').trim();
  const digits = s.replace(/\D/g, '');
  if (s.startsWith('+')) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  if (digits.length === 10 && /^[2-9]/.test(digits)) return `+1${digits}`;
  if (digits.length === 11 && digits[0] === '1' && /^[2-9]/.test(digits[1])) return `+${digits}`;
  return null;
}

const wholeNumber = (v) => (/^\d{1,3}$/.test(String(v).trim()) ? Number(v) : NaN);

export function validateGuest(input, table) {
  const fields = {};
  const firstName = clean(input.firstName, 40);
  const lastName = clean(input.lastName, 40);
  const notes = clean(input.notes, 200);
  const phone = normalizePhone(input.phone);
  const partySize = wholeNumber(input.partySize);

  if (!firstName) fields.firstName = 'Please enter your first name.';
  if (!lastName) fields.lastName = 'Please enter your last name.';
  if (!clean(input.phone, 30)) fields.phone = 'Please enter your phone number.';
  else if (!phone) fields.phone = 'Please enter a valid phone number.';

  if (!Number.isInteger(partySize) || partySize < 1) {
    fields.partySize = 'Please enter how many guests are coming.';
  } else if (table && partySize > table.maximumCapacity) {
    fields.partySize = `${table.count > 1 ? 'Your tables seat' : 'This table seats'} up to ${table.maximumCapacity}. Add another table or text us for a bigger group.`;
  }

  let plannedBottles = null;
  if (input.plannedBottles !== undefined && input.plannedBottles !== null && input.plannedBottles !== '') {
    plannedBottles = wholeNumber(input.plannedBottles);
    if (!Number.isInteger(plannedBottles) || plannedBottles < 1 || plannedBottles > 50) {
      fields.plannedBottles = 'Please enter a number of bottles, or leave it blank.';
    }
  }

  return {
    ok: Object.keys(fields).length === 0,
    fields,
    guest: { firstName, lastName, phone, partySize, notes, plannedBottles },
  };
}
