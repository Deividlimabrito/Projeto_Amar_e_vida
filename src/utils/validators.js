export const isEmail = (v = '') => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
export const normEmail = (v = '') => v.trim().toLowerCase();

// Horário no formato 09:30 (00:00 a 23:59).
export const isTime = (v = '') => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

// Data no formato 23/11/2026; recusa dias que não existem (ex.: 31/02).
export const isDate = (v = '') => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
  if (!m) return false;
  const d = new Date(+m[3], +m[2] - 1, +m[1]);
  return d.getFullYear() === +m[3] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[1];
};