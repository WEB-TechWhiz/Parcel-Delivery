module.exports = {
  slugify: (value) => String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''),
  normalizePhone: (value) => String(value || '').replace(/[^0-9+]/g, ''),
  randomCode: (length = 6) => Array.from({ length }, () => Math.floor(Math.random() * 10)).join('')
};
