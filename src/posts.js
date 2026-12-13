// Sponsored posts, shown only to people they target (country, situation, goal domain).
import { DOMAINS, SITUATIONS } from './constants.js';
import { clean, err } from './validate.js';
import { isIsoDate } from './tasks.js';
import { STREAMS } from './streams.js';

const httpUrl = (s) => {
  if (typeof s !== 'string' || !s.trim()) return '';
  try {
    const u = new URL(s.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString().slice(0, 300) : null;
  } catch {
    return null;
  }
};

export function validatePost(body) {
  const b = body && typeof body === 'object' ? body : {};
  const errors = [];
  const title = clean(b.title, 100);
  const description = clean(b.description, 400);
  const sponsorName = clean(b.sponsorName, 60);
  if (!title) errors.push(err('title', 'title is required'));
  if (!description) errors.push(err('description', 'description is required'));
  if (!sponsorName) errors.push(err('sponsorName', 'sponsorName is required'));
  const contactLink = httpUrl(b.contactLink);
  if (contactLink === null) errors.push(err('contactLink', 'contactLink must be an http(s) URL'));

  const t = b.target && typeof b.target === 'object' ? b.target : {};
  const list = (v, max) => (Array.isArray(v) ? v.slice(0, 20).map((x) => clean(x, max)).filter(Boolean) : []);
  const target = {
    countries: list(t.countries, 60).map((c) => c.toLowerCase()),
    situations: list(t.situations, 20).filter((s) => SITUATIONS.includes(s)),
    domains: list(t.domains, 40).filter((d) => DOMAINS.includes(d)),
  };
  for (const key of ['startsAt', 'endsAt']) {
    if (b[key] !== undefined && b[key] !== '' && !isIsoDate(b[key])) errors.push(err(key, `${key} must be YYYY-MM-DD`));
  }
  return {
    errors,
    value: { title, description, sponsorName, contactLink: contactLink || '', target, startsAt: b.startsAt || '', endsAt: b.endsAt || '', active: b.active !== false },
  };
}

/** user = the saved user document (profile + goal). A post with an empty target list matches everyone for that field. */
export function postsForUser(posts, user, today, limit = 10) {
  const country = String(user?.profile?.country || '').toLowerCase();
  const situation = user?.profile?.situation || '';
  const domain = user?.goal?.domain || '';
  const mine = Object.hasOwn(STREAMS, user?.stream) ? STREAMS[user.stream] : []; // the subjects this student studies
  return posts
    .filter((p) => p.active !== false)
    .filter((p) => (!p.startsAt || p.startsAt <= today) && (!p.endsAt || p.endsAt >= today))
    .filter((p) => !p.target?.countries?.length || p.target.countries.includes(country))
    .filter((p) => !p.target?.situations?.length || p.target.situations.includes(situation))
    .filter((p) => !p.target?.domains?.length || p.target.domains.includes(domain))
    .filter((p) => !p.subject || mine.includes(p.subject)) // a teacher post only goes to students of that subject
    .slice(0, limit)
    .map(({ id, title, description, sponsorName, contactLink, subject }) => ({ id, title, description, sponsorName, contactLink, subject: subject || '' }));
}
