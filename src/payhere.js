// PayHere (Sri Lanka) checkout + notify for the Rs 300 monthly subscription.
// The merchant secret stays on the server. Every notify is checked with md5sig before anything is granted.
import crypto from 'node:crypto';
import { PRICE_LKR } from './subscription.js';
import { PACKS } from './teacher.js';

const md5 = (s) => crypto.createHash('md5').update(s).digest('hex').toUpperCase();
export const ENDPOINTS = { live: 'https://www.payhere.lk/pay/checkout', sandbox: 'https://sandbox.payhere.lk/pay/checkout' };
const money = (n) => Number(n).toFixed(2);

export const orderIdFor = (uid, now) => `${uid}~${now.getTime()}`;
export const uidFromOrder = (orderId) => { const s = String(orderId || ''); const i = s.lastIndexOf('~'); return i > 0 ? s.slice(0, i) : ''; };

/** Fields the browser posts to PayHere. The hash is made here, never in the browser. */
export function checkoutFields({ merchantId, secret, uid, name, email, publicUrl, now, pack = '' }) {
  const packInfo = pack ? PACKS[pack] : null; // a teacher post pack is a one-off payment, the student plan renews monthly
  const orderId = orderIdFor(packInfo ? `T:${pack}:${uid}` : uid, now);
  const amount = packInfo ? packInfo.priceLkr : PRICE_LKR;
  const hash = md5(`${merchantId}${orderId}${money(amount)}LKR${md5(secret)}`);
  const [first, ...rest] = String(name || 'Student').trim().split(/\s+/);
  return {
    merchant_id: merchantId,
    return_url: `${publicUrl}/?paid=1`,
    cancel_url: `${publicUrl}/?paid=0`,
    notify_url: `${publicUrl}/api/pay/notify`,
    order_id: orderId,
    items: packInfo ? `Estiasi AI teacher posts x${packInfo.posts}` : 'Estiasi AI monthly',
    currency: 'LKR',
    amount: money(amount),
    ...(packInfo ? {} : { recurrence: '1 Month', duration: 'Forever' }),
    first_name: first || 'Student',
    last_name: rest.join(' ') || '-',
    email: email || 'student@example.com',
    phone: '0000000000',
    address: 'Sri Lanka',
    city: 'Colombo',
    country: 'Sri Lanka',
    hash,
  };
}

/** True only for a genuine, successful payment of the right amount. */
export function verifyNotify(p, { merchantId, secret }) {
  if (!p || String(p.merchant_id) !== String(merchantId)) return { ok: false, reason: 'merchant' };
  const sig = md5(`${p.merchant_id}${p.order_id}${p.payhere_amount}${p.payhere_currency}${p.status_code}${md5(secret)}`);
  const given = String(p.md5sig || '').toUpperCase();
  if (given.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(sig))) return { ok: false, reason: 'signature' };
  if (String(p.status_code) !== '2') return { ok: false, reason: 'not_success' };
  const who = uidFromOrder(p.order_id);
  const m = /^T:(p\d+):(.+)$/.exec(who); // teacher pack orders look like T:p3:<uid>~<time>
  const packId = m && PACKS[m[1]] ? m[1] : '';
  if (m && !packId) return { ok: false, reason: 'order' };
  const need = packId ? PACKS[packId].priceLkr : PRICE_LKR;
  if (p.payhere_currency !== 'LKR' || Number(p.payhere_amount) < need) return { ok: false, reason: 'amount' };
  const uid = m ? m[2] : who;
  if (!uid) return { ok: false, reason: 'order' };
  return packId ? { ok: true, uid, paymentId: String(p.payment_id || ''), packId } : { ok: true, uid, paymentId: String(p.payment_id || '') };
}
