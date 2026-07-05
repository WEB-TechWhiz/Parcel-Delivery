module.exports = {
  startOfDay: (value = new Date()) => new Date(new Date(value).setHours(0, 0, 0, 0)),
  endOfDay: (value = new Date()) => new Date(new Date(value).setHours(23, 59, 59, 999)),
  addDays: (value, days) => new Date(new Date(value).getTime() + Number(days) * 86400000),
  isExpired: (value) => new Date(value).getTime() < Date.now()
};
