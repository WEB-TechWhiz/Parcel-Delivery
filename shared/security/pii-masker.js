const SENSITIVE = new Set(['password_hash', 'refresh_token', 'reset_token', 'bank_account', 'api_key']);

function maskEmail(value) {
  const [name, domain] = String(value || '').split('@');
  return domain ? `${name.slice(0, 2)}***@${domain}` : value;
}

function maskPhone(value) {
  const text = String(value || '');
  return text.length > 4 ? `${'*'.repeat(text.length - 4)}${text.slice(-4)}` : text;
}

function maskData(value, accessLevel = 'masked', viewerId, ownerId) {
  if (value == null || accessLevel === 'full' || (accessLevel === 'self' && viewerId && viewerId === ownerId)) return value;
  if (Array.isArray(value)) return value.map((item) => maskData(item, accessLevel, viewerId, ownerId));
  if (typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).flatMap(([key, item]) => {
    if (SENSITIVE.has(key)) return [];
    if (/email/i.test(key)) return [[key, maskEmail(item)]];
    if (/phone/i.test(key)) return [[key, maskPhone(item)]];
    if (/address/i.test(key) && accessLevel !== 'self') return [[key, item ? '[REDACTED]' : item]];
    return [[key, maskData(item, accessLevel, viewerId, ownerId)]];
  }));
}

module.exports = { maskData, maskEmail, maskPhone };
