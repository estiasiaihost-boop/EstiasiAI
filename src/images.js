// Where question pictures may be hosted. Only the link is saved in the database, never the picture.
// Add your own domain here (for example a custom domain on your R2 bucket) and the page will allow it too.
export const IMAGE_HOSTS = ['res.cloudinary.com', '*.r2.dev'];

export const cspImageHosts = () => IMAGE_HOSTS.map((h) => `https://${h}`).join(' ');

/** Returns a clean https link on an allowed host, '' if none was given, or null if the link is not allowed. */
export function cleanImage(value) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string' || value.length > 500) return null;
  let u;
  try { u = new URL(value.trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  const ok = IMAGE_HOSTS.some((h) => (h.startsWith('*.') ? host.endsWith(h.slice(1)) : host === h));
  return ok ? u.href : null;
}

/** PDF links: https, on an allowed host (R2 by default; more hosts in the PDF_HOSTS setting, comma separated), ending in .pdf. */
export function cleanPdfLink(value, extraHosts = []) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string' || value.length > 500) return null;
  let u;
  try { u = new URL(value.trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  if (!/\.pdf$/i.test(u.pathname)) return null;
  const host = u.hostname.toLowerCase();
  const hosts = ['*.r2.dev', ...extraHosts.map((x) => String(x).trim().toLowerCase()).filter(Boolean)];
  return hosts.some((h) => (h.startsWith('*.') ? host.endsWith(h.slice(1)) : host === h)) ? u.href : null;
}
