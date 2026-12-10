// Subscription: Rs 300 per month, the first 7 days are free. Past Papers stay free; Ideas need trial or a paid month.
export const TRIAL_DAYS = 7;
export const PRICE_LKR = 300;
export const PAID_DAYS = 30;
const DAY = 86400000;

/** What a student can see. `user` is the stored user document, `now` a Date. */
export function subscriptionStatus(user, now) {
  const t = now.getTime();
  const paidUntil = user?.sub?.paidUntil ? Date.parse(user.sub.paidUntil) : 0;
  const trialStart = user?.sub?.trialStart ? Date.parse(user.sub.trialStart) : 0;
  const trialEnds = trialStart ? trialStart + TRIAL_DAYS * DAY : 0;
  const left = (end) => Math.max(0, Math.ceil((end - t) / DAY));
  if (paidUntil > t) return { state: 'active', access: true, daysLeft: left(paidUntil), priceLkr: PRICE_LKR };
  if (trialEnds > t) return { state: 'trial', access: true, daysLeft: left(trialEnds), priceLkr: PRICE_LKR };
  return { state: trialStart ? 'expired' : 'none', access: false, daysLeft: 0, priceLkr: PRICE_LKR };
}

/** Admin grant: adds `days` of paid access, counted from today or from the end of the current paid period. */
export function grantDays(user, days, now) {
  const base = Math.max(now.getTime(), user?.sub?.paidUntil ? Date.parse(user.sub.paidUntil) : 0);
  return { ...(user?.sub || {}), paidUntil: new Date(base + days * DAY).toISOString() };
}
