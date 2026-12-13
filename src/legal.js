// Terms, Privacy, Refund and Contact pages (needed for the PayHere application). Served by the server at /terms /privacy /refund /contact.
// The owner name, email and phone come from the environment (OWNER_NAME, CONTACT_EMAIL, CONTACT_PHONE), so nothing here needs editing.
import { PRICE_LKR, TRIAL_DAYS } from './subscription.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const LEGAL_PAGES = ['terms', 'privacy', 'refund', 'contact'];
const TITLES = { terms: 'Terms of Service', privacy: 'Privacy Policy', refund: 'Refund and Cancellation Policy', contact: 'Contact Us' };

export function legalConfig(env = {}) {
  return { owner: (env.OWNER_NAME || '').trim(), email: (env.CONTACT_EMAIL || '').trim(), phone: (env.CONTACT_PHONE || '').trim(), site: (env.PUBLIC_URL || '').trim().replace(/\/$/, '') };
}

function body(page, c) {
  const who = c.owner ? `${esc(c.owner)} (the owner of EstiasiAI)` : 'the owner of EstiasiAI';
  const mail = c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : 'the email address on our Contact page';
  const price = `Rs ${PRICE_LKR}`;
  if (page === 'terms') return `
<p>EstiasiAI ("we", "us") is an online study platform for Sri Lankan students. It is run by ${who}. By using EstiasiAI you agree to these terms.</p>
<h2>What we offer</h2>
<ul><li><b>Past papers and lesson quizzes</b> are free.</li><li><b>Stories</b> (short motivational stories in English, Sinhala and Tamil) need a subscription: <b>${price} per month</b>, with the <b>first ${TRIAL_DAYS} days free</b>.</li></ul>
<h2>Subscription and payment</h2>
<p>Payments are taken in Sri Lankan rupees (LKR) through PayHere. Your subscription renews every month until you cancel. We never see or store your card details; they are handled by PayHere. See our <a href="/refund">Refund and Cancellation Policy</a>.</p>
<h2>Your account</h2>
<ul><li>You sign in with Google or email. Keep your login private and do not share your account.</li><li>If you are under 18, please ask a parent or guardian before you subscribe.</li><li>Do not copy, resell or republish our stories, questions or explanations, and do not try to break or misuse the service.</li></ul>
<h2>Our content</h2>
<p>Past paper questions belong to their original exam authorities and are shown for practice. Stories are original works written for EstiasiAI. Study tips and explanations are for learning and do not guarantee any exam result.</p>
<h2>Changes and availability</h2>
<p>We may improve, change or pause parts of the service. We may suspend an account that breaks these terms. We may update these terms; the latest version is always on this page.</p>
<h2>Contact</h2><p>Questions: ${mail}.</p>`;
  if (page === 'privacy') return `
<p>This policy explains what EstiasiAI collects and why. EstiasiAI is run by ${who}.</p>
<h2>What we collect</h2>
<ul><li><b>Account details:</b> your name and email from Google or email login.</li><li><b>Your study activity:</b> the tasks you add, paper and quiz answers and scores, stories you save or read, and your language choice.</li><li><b>Subscription status:</b> whether you are on a free trial or subscribed, and your PayHere payment reference.</li></ul>
<h2>What we do not collect</h2>
<p>We do not see or store your card or bank details. Payments are processed by PayHere under their own privacy policy.</p>
<h2>How we use it</h2>
<ul><li>To run the app: show your progress, streak, weekly report and analysis.</li><li>To manage your subscription and help you if something goes wrong.</li><li>We do not sell your personal data. Other students only ever see averages, never your name.</li></ul>
<h2>Who helps us run the service</h2>
<p>We use trusted providers for hosting (Render), the database (MongoDB), login (Google Firebase) and payments (PayHere). They only process data to provide their service to us.</p>
<h2>Your choices</h2>
<p>You can ask us to see, correct or delete your account and data at any time by emailing ${mail}. We will reply as soon as we can.</p>
<h2>Children</h2><p>Many of our users are school students. If you are under 18, please use EstiasiAI with the knowledge of a parent or guardian.</p>
<h2>Changes</h2><p>If we change this policy, the new version will appear on this page.</p>`;
  if (page === 'refund') return `
<p>EstiasiAI Stories is a digital subscription: <b>${price} per month</b>, with the <b>first ${TRIAL_DAYS} days free</b> so you can try before you pay.</p>
<h2>Cancel any time</h2>
<p>You can cancel at any time and you will not be charged again. To cancel, email ${mail} with your EstiasiAI student ID (shown on the Stories page). We will stop the renewal within 2 working days. You can keep using Stories until the end of the month you already paid for.</p>
<h2>Refunds</h2>
<ul><li>Because it is a digital service and you can try it free for ${TRIAL_DAYS} days first, payments for a month already started are not refundable.</li><li>If you were charged by mistake, charged twice, or charged after you cancelled, email us within <b>7 days</b> of the charge and we will refund the extra payment.</li><li>Refunds go back to the same card or account used to pay, and may take several working days to appear.</li></ul>
<h2>Teacher post packs</h2><p>Teachers can buy a pack of posts (1, 3 or 10 posts) as a one-off payment. Each post is shown for 3 days to students who study the chosen subject, and the posts of a pack can be used for 30 days after buying. If a pack is bought by mistake or a post cannot be published because of a fault on our side, email ${mail} within 7 days and unused posts will be refunded. Posts that have already been published are not refundable. We may remove a post that breaks our rules, such as false claims, adult content, or anything unsafe for students.</p>
<h2>Problems with access</h2><p>If you paid but cannot open Stories, email ${mail} with your student ID and the payment slip or reference, and we will fix it quickly.</p>`;
  return `
<p>We are happy to help with questions, payment problems, or feedback.</p>
<ul><li><b>Business:</b> EstiasiAI${c.owner ? `, run by ${esc(c.owner)}` : ''}</li><li><b>Email:</b> ${c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : 'coming soon'}</li>${c.phone ? `<li><b>Phone / WhatsApp:</b> ${esc(c.phone)}</li>` : ''}<li><b>Country:</b> Sri Lanka</li>${c.site ? `<li><b>Website:</b> <a href="${esc(c.site)}">${esc(c.site)}</a></li>` : ''}</ul>
<p>For payment help, please include your EstiasiAI student ID (shown on the Stories page) and the payment reference. We reply within 2 working days.</p>`;
}

export function renderLegal(page, env) {
  const c = legalConfig(env);
  const links = LEGAL_PAGES.map((p) => `<a href="/${p}"${p === page ? ' aria-current="page"' : ''}>${esc(TITLES[p])}</a>`).join(' · ');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(TITLES[page])} · EstiasiAI</title>
<link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/legal.css"></head>
<body><main class="legal"><p><a href="/">&larr; EstiasiAI</a></p><h1>${esc(TITLES[page])}</h1><p class="muted">Last updated: December 2026</p>${body(page, c)}<hr><nav class="legal-nav">${links}</nav></main></body></html>`;
}
