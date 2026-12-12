/**
 * Normalise a phone number to E.164-like "+<digits>" so "98765 43210", "+91 98765-43210"
 * and "09876543210" all identify the same visitor. Returns null when invalid.
 */
function normalizePhone(raw, defaultCountryCode = '91') {
  if (typeof raw !== 'string') return null;
  let s = raw.trim();
  const hasPlus = s.startsWith('+');
  s = s.replace(/[\s().-]/g, '');
  if (!/^\+?\d+$/.test(s)) return null;
  let digits = s.replace('+', '');
  if (!hasPlus) {
    if (digits.startsWith('00')) digits = digits.slice(2);
    else if (digits.length === 10) digits = defaultCountryCode + digits;
    else if (digits.length === 11 && digits.startsWith('0')) digits = defaultCountryCode + digits.slice(1);
  }
  if (digits.length < 8 || digits.length > 15) return null;
  return '+' + digits;
}

/** Clean a display name: trim, collapse whitespace, remove control characters, max 60 chars. */
function cleanName(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

/** "Krish" -> "K****" so a phone-number lookup never reveals a full name. */
function maskName(name) {
  if (!name) return '';
  return name[0] + '*'.repeat(Math.min(name.length - 1, 5));
}

module.exports = { normalizePhone, cleanName, maskName };
