// Subscription page: the plan status, what is free and what is paid, and the PayHere checkout button.
// The page is written in the student's language here (data-notranslate), like the Stories page.
import { h } from './dom.js';
import { loader } from './loader.js';

const LANG_OK = { en: 1, si: 1, ta: 1 };
const getLang = () => { try { const l = localStorage.getItem('estiasi_lang'); return LANG_OK[l] ? l : 'en'; } catch { return 'en'; } };
const UI = {
  en: { title: 'Subscription', trial: 'Free trial', active: 'Stories plan is active', expired: 'Free trial has ended', none: 'Your 7 free days start when you first open Stories',
    left: '{d} days left', until: 'Active until {date}', price: 'Rs {p} / month', first: 'The first 7 days are free', free: 'Free for everyone', paid: 'Stories plan',
    freeList: ['Past papers (Paper I and Paper II)', 'Lesson quizzes and Wrong quiz', 'Analyze and weekly report', 'Tasks, focus timer and streak'],
    paidList: ['Ten new stories every day', 'English, Sinhala and Tamil', 'Save and share your favourites', 'Cancel any time'],
    subscribe: 'Subscribe', renew: 'Pay for another month', secure: 'Payments are made securely through PayHere. We never see your card details.', terms: 'Terms', refund: 'Refunds', privacy: 'Privacy', contact: 'Contact',
    payOff: 'Online payment is not open yet. Please try again soon.', paidOk: 'Payment received. Your plan updates in a moment.', paidNo: 'The payment was cancelled. You have not been charged.',
    idTitle: 'Your ID', idHelp: 'If your plan does not update after paying, send this ID to us.', err: 'Could not load your plan. Please try again.' },
  si: { title: 'දායකත්වය', trial: 'නොමිලේ අත්හදා බැලීම', active: 'කතා plan එක සක්‍රියයි', expired: 'නොමිලේ දවස් ඉවරයි', none: 'ඔයාගේ නොමිලේ දවස් 7 පටන් ගන්නේ කතා පළමු වරට විවෘත කරන දවසේ',
    left: 'තව දවස් {d}ක්', until: '{date} වන තුරු සක්‍රියයි', price: 'මාසයකට රු {p}', first: 'පළමු දවස් 7 නොමිලේ', free: 'හැමෝටම නොමිලේ', paid: 'කතා plan එක',
    freeList: ['පෙර විභාග ප්‍රශ්න පත්‍ර (I සහ II)', 'පාඩම් quiz සහ වැරදි quiz', 'විශ්ලේෂණය සහ සතිපතා වාර්තාව', 'කාර්යයන්, focus timer සහ streak'],
    paidList: ['දිනපතා අලුත් කතා 10ක්', 'English, සිංහල සහ தமிழ்', 'කැමති කතා save සහ share කරන්න', 'ඕනෑම වෙලාවක අවලංගු කරන්න'],
    subscribe: 'දායක වන්න', renew: 'තව මාසයකට ගෙවන්න', secure: 'ගෙවීම් PayHere හරහා ආරක්ෂිතව සිදු වේ. ඔබේ card විස්තර අපි දකින්නේ නැහැ.', terms: 'නීති', refund: 'ආපසු ගෙවීම්', privacy: 'රහස්‍යතාව', contact: 'සම්බන්ධ වන්න',
    payOff: 'Online ගෙවීම තවම විවෘත නෑ. ටික වෙලාවකින් නැවත උත්සාහ කරන්න.', paidOk: 'ගෙවීම ලැබුණා. ටික වෙලාවකින් plan එක update වෙනවා.', paidNo: 'ගෙවීම අවලංගු වුණා. ඔබෙන් මුදල් අය කළේ නැහැ.',
    idTitle: 'ඔයාගේ ID', idHelp: 'ගෙවපු පස්සේ plan එක update නොවුණොත් මේ ID එක අපිට එවන්න.', err: 'Plan එක load කරන්න බැරි වුණා. නැවත උත්සාහ කරන්න.' },
  ta: { title: 'சந்தா', trial: 'இலவச சோதனை', active: 'கதைகள் திட்டம் செயலில் உள்ளது', expired: 'இலவச சோதனை முடிந்தது', none: 'நீங்கள் முதல் முறை கதைகளைத் திறக்கும் நாளில் 7 இலவச நாட்கள் தொடங்கும்',
    left: 'இன்னும் {d} நாட்கள்', until: '{date} வரை செயலில் உள்ளது', price: 'மாதம் ரூ {p}', first: 'முதல் 7 நாட்கள் இலவசம்', free: 'அனைவருக்கும் இலவசம்', paid: 'கதைகள் திட்டம்',
    freeList: ['கடந்த கால வினாத்தாள்கள் (I மற்றும் II)', 'பாட வினாடி வினா மற்றும் தவறு வினாடி வினா', 'பகுப்பாய்வு மற்றும் வாராந்திர அறிக்கை', 'பணிகள், focus timer மற்றும் streak'],
    paidList: ['தினமும் 10 புதிய கதைகள்', 'English, සිංහල, தமிழ்', 'பிடித்த கதைகளைச் சேமித்து பகிரலாம்', 'எப்போது வேண்டுமானாலும் ரத்து செய்யலாம்'],
    subscribe: 'சந்தா செலுத்து', renew: 'இன்னொரு மாதத்திற்குச் செலுத்து', secure: 'கட்டணங்கள் PayHere மூலம் பாதுகாப்பாகச் செலுத்தப்படுகின்றன. உங்கள் card விவரங்களை நாங்கள் பார்ப்பதில்லை.', terms: 'விதிமுறைகள்', refund: 'பணத்தைத் திரும்பப் பெறுதல்', privacy: 'தனியுரிமை', contact: 'தொடர்பு',
    payOff: 'ஆன்லைன் கட்டணம் இன்னும் திறக்கப்படவில்லை. சிறிது நேரம் கழித்து முயற்சிக்கவும்.', paidOk: 'கட்டணம் பெறப்பட்டது. உங்கள் திட்டம் சிறிது நேரத்தில் புதுப்பிக்கப்படும்.', paidNo: 'கட்டணம் ரத்து செய்யப்பட்டது. உங்களிடம் கட்டணம் வசூலிக்கப்படவில்லை.',
    idTitle: 'உங்கள் ID', idHelp: 'செலுத்திய பிறகும் திட்டம் புதுப்பிக்கப்படவில்லை என்றால் இந்த ID ஐ எங்களுக்கு அனுப்புங்கள்.', err: 'உங்கள் திட்டத்தை ஏற்ற முடியவில்லை. மீண்டும் முயற்சிக்கவும்.' },
};
const TT = {
  en: { head: 'For teachers', intro: 'Post your class to the students who study your subject. A Chemistry post is shown only to Chemistry students, for {d} days.', pack1: '1 post', packN: '{n} posts', per: 'Rs {p}', buy: 'Buy', valid: 'Posts can be used for 30 days after you buy.',
    left: 'You have {n} posts left, usable until {date}', none: 'You have no posts yet. Buy a pack to write your first post.', write: 'Write a post', subject: 'Subject', pick: 'Choose a subject', ptitle: 'Title (for example: Chemistry revision class)', pdesc: 'Details: when, where, fee',
    pname: 'Your name or class name', plink: 'Contact link (WhatsApp or website, optional)', publish: 'Publish', done: 'Your post is live for {d} days.', mine: 'Your posts', live: 'Live until {date}', ended: 'Ended', failed: 'Could not publish. Check the fields and try again.', noPosts: 'You have no posts left.' },
  si: { head: 'ගුරුවරුන් සඳහා', intro: 'ඔබේ විෂය හදාරන සිසුන්ට ඔබේ පන්තිය ගැන post එකක් දාන්න. රසායන විද්‍යා post එකක් පෙනෙන්නේ රසායන විද්‍යාව කරන සිසුන්ට පමණයි, දවස් {d}ක්.', pack1: 'Post 1', packN: 'Post {n}', per: 'රු {p}', buy: 'මිලදී ගන්න', valid: 'මිලදී ගත් දවසේ සිට දවස් 30ක් ඇතුළත post පාවිච්චි කරන්න.',
    left: 'ඔයාට තව post {n}ක් තියෙනවා, {date} වන තුරු', none: 'තාම post නැහැ. පළමු post එක දාන්න pack එකක් මිලදී ගන්න.', write: 'Post එකක් ලියන්න', subject: 'විෂය', pick: 'විෂයක් තෝරන්න', ptitle: 'මාතෘකාව (උදා: රසායන විද්‍යා revision පන්තිය)', pdesc: 'විස්තර: කවදාද, කොහෙද, ගාස්තුව',
    pname: 'ඔබේ නම හෝ පන්තියේ නම', plink: 'සම්බන්ධ වීමේ link එක (WhatsApp හෝ website, අවශ්‍ය නම්)', publish: 'පළ කරන්න', done: 'ඔබේ post එක දවස් {d}ක් පෙනෙනවා.', mine: 'ඔබේ post', live: '{date} වන තුරු පෙනෙනවා', ended: 'ඉවරයි', failed: 'පළ කරන්න බැරි වුණා. විස්තර බලලා නැවත උත්සාහ කරන්න.', noPosts: 'ඔයාට post ඉතිරි නැහැ.' },
  ta: { head: 'ஆசிரியர்களுக்கு', intro: 'உங்கள் பாடத்தைப் படிக்கும் மாணவர்களுக்கு உங்கள் வகுப்பைப் பற்றி பதிவிடுங்கள். வேதியியல் பதிவு வேதியியல் மாணவர்களுக்கு மட்டும், {d} நாட்கள் காட்டப்படும்.', pack1: '1 பதிவு', packN: '{n} பதிவுகள்', per: 'ரூ {p}', buy: 'வாங்கு', valid: 'வாங்கிய நாளிலிருந்து 30 நாட்களுக்குள் பதிவுகளைப் பயன்படுத்தலாம்.',
    left: 'உங்களிடம் இன்னும் {n} பதிவுகள் உள்ளன, {date} வரை', none: 'இன்னும் பதிவுகள் இல்லை. முதல் பதிவுக்கு ஒரு pack வாங்குங்கள்.', write: 'பதிவு எழுதுங்கள்', subject: 'பாடம்', pick: 'பாடத்தைத் தேர்ந்தெடுக்கவும்', ptitle: 'தலைப்பு (உதாரணம்: வேதியியல் revision வகுப்பு)', pdesc: 'விவரங்கள்: எப்போது, எங்கே, கட்டணம்',
    pname: 'உங்கள் பெயர் அல்லது வகுப்பின் பெயர்', plink: 'தொடர்பு link (WhatsApp அல்லது website, விருப்பம்)', publish: 'வெளியிடு', done: 'உங்கள் பதிவு {d} நாட்கள் காட்டப்படும்.', mine: 'உங்கள் பதிவுகள்', live: '{date} வரை காட்டப்படும்', ended: 'முடிந்தது', failed: 'வெளியிட முடியவில்லை. விவரங்களைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.', noPosts: 'உங்களிடம் பதிவுகள் இல்லை.' },
};
const fmtDate = (iso) => { try { return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return ''; } };

export function renderSubscription(root, { session, paid = '' }) {
  let alive = true;
  let lang = getLang();
  let data = null;
  let teacher = null;
  let note = '';
  let banner = paid === '1' ? 'paidOk' : paid === '0' ? 'paidNo' : '';
  const wrap = h('div', { class: 'pp-stack', 'data-notranslate': '' });
  root.replaceChildren(wrap);

  async function load() {
    const [{ status, data: d }, tr] = await Promise.all([session.call('GET', '/api/subscription?peek=1'), session.call('GET', '/api/teacher')]);
    if (!alive) return;
    data = status === 200 ? d : null;
    teacher = tr.status === 200 ? tr.data : null;
    draw();
  }

  async function pay(btn, msg, t) {
    btn.disabled = true;
    const { status, data: d } = await session.call('POST', '/api/pay/start', {});
    if (status !== 200) { btn.disabled = false; msg.textContent = t.payOff; return; }
    const form = h('form', { method: 'POST', action: d.action, hidden: true }, Object.entries(d.fields).map(([k, v]) => h('input', { type: 'hidden', name: k, value: v })));
    document.body.append(form);
    form.submit();
  }

  async function buyPack(btn, id, t) {
    btn.disabled = true;
    const { status, data: d } = await session.call('POST', '/api/pay/pack', { pack: id });
    if (status !== 200) { btn.disabled = false; note = t.payOff; draw(); return; }
    const form = h('form', { method: 'POST', action: d.action, hidden: true }, Object.entries(d.fields).map(([k, v]) => h('input', { type: 'hidden', name: k, value: v })));
    document.body.append(form);
    form.submit();
  }

  async function publish(form, tt) {
    const f = Object.fromEntries(new FormData(form));
    const { status } = await session.call('POST', '/api/teacher/post', { subject: f.subject, title: f.title, description: f.description, teacherName: f.teacherName, contactLink: f.contactLink });
    note = status === 201 ? tt.done.replace('{d}', teacher.postDays) : status === 402 ? tt.noPosts : tt.failed;
    await load();
  }

  function teacherSection(t) {
    const tt = TT[lang];
    if (!teacher) return null;
    const packs = Object.entries(teacher.packs).map(([id, p]) => h('article', { class: 'pp-card sub-col' },
      h('h3', {}, p.posts === 1 ? tt.pack1 : tt.packN.replace('{n}', p.posts)), h('p', { class: 'sub-price' }, tt.per.replace('{p}', p.priceLkr.toLocaleString('en-US'))),
      h('button', { type: 'button', class: 'primary sub-pay', onclick: (e) => buyPack(e.currentTarget, id, t) }, tt.buy)));
    const has = teacher.credits > 0;
    const form = has ? h('form', { class: 'pp-card sub-form', onsubmit: (e) => { e.preventDefault(); publish(e.currentTarget, tt); } },
      h('h3', {}, tt.write),
      h('label', {}, tt.subject, h('select', { name: 'subject', required: true }, h('option', { value: '' }, tt.pick), ...teacher.subjects.map((x) => h('option', { value: x }, x)))),
      h('label', {}, tt.ptitle, h('input', { name: 'title', maxlength: 100, required: true })),
      h('label', {}, tt.pdesc, h('textarea', { name: 'description', maxlength: 400, rows: 4, required: true })),
      h('label', {}, tt.pname, h('input', { name: 'teacherName', maxlength: 60, required: true, value: teacher.name || '' })),
      h('label', {}, tt.plink, h('input', { name: 'contactLink', type: 'url', maxlength: 300, placeholder: 'https://wa.me/94…' })),
      h('button', { type: 'submit', class: 'primary' }, tt.publish)) : null;
    const mine = teacher.posts.length ? h('section', { class: 'pp-card' }, h('h3', {}, tt.mine), h('ul', { class: 'sub-mine' }, teacher.posts.map((p) => h('li', {}, h('b', {}, p.title), ' · ', p.subject, ' · ', p.live ? tt.live.replace('{date}', fmtDate(p.endsAt)) : tt.ended)))) : null;
    return h('section', { class: 'sub-teacher' },
      h('h2', {}, tt.head), h('p', { class: 'muted' }, tt.intro.replace('{d}', teacher.postDays)),
      h('div', { class: 'sub-packs' }, packs), h('p', { class: 'muted' }, tt.valid),
      h('p', { class: has ? 'sub-credits' : 'muted' }, has ? tt.left.replace('{n}', teacher.credits).replace('{date}', fmtDate(teacher.until)) : tt.none),
      note ? h('p', { class: 'muted', role: 'status' }, note) : null, form, mine);
  }

  function draw() {
    const t = UI[lang];
    if (!data) { wrap.replaceChildren(h('section', { class: 'pp-card' }, h('h2', {}, t.title), h('p', { class: 'muted' }, t.err))); return; }
    const state = data.state;
    const status = state === 'active' ? t.active : state === 'trial' ? t.trial : state === 'expired' ? t.expired : t.none;
    const detail = state === 'active' ? [t.left.replace('{d}', data.daysLeft), data.paidUntil ? t.until.replace('{date}', fmtDate(data.paidUntil)) : ''].filter(Boolean).join(' · ')
      : state === 'trial' ? t.left.replace('{d}', data.daysLeft) : '';
    const msg = h('p', { class: 'muted idea-paymsg', role: 'status' }, banner ? t[banner] : '');
    const btn = h('button', { type: 'button', class: 'primary sub-pay', onclick: (e) => pay(e.currentTarget, msg, t) }, `${state === 'active' ? t.renew : t.subscribe} · Rs ${data.priceLkr}`);
    wrap.replaceChildren(
      h('section', { class: `pp-card sub-status sub-${state}` }, h('span', { class: 'idea-cat' }, t.title), h('h2', {}, status), detail ? h('p', { class: 'sub-detail' }, detail) : null),
      h('section', { class: 'sub-grid' },
        h('article', { class: 'pp-card sub-col' }, h('h3', {}, t.free), h('p', { class: 'sub-price' }, 'Rs 0'), h('ul', {}, t.freeList.map((x) => h('li', {}, x)))),
        h('article', { class: 'pp-card sub-col sub-main' }, h('h3', {}, t.paid), h('p', { class: 'sub-price' }, t.price.replace('{p}', data.priceLkr)), h('p', { class: 'muted' }, t.first), h('ul', {}, t.paidList.map((x) => h('li', {}, x))), btn, msg)),
      h('p', { class: 'muted sub-fine' }, t.secure, ' ', h('a', { href: '/terms' }, t.terms), ' · ', h('a', { href: '/refund' }, t.refund), ' · ', h('a', { href: '/privacy' }, t.privacy), ' · ', h('a', { href: '/contact' }, t.contact)),
      teacherSection(t),
      h('section', { class: 'pp-card' }, h('h3', {}, t.idTitle), h('p', { class: 'muted' }, t.idHelp), h('code', { class: 'idea-uid' }, data.uid)));
  }

  load();
  // after PayHere sends the student back, the notify call can take a moment: check a few times
  let tries = 0;
  const poll = paid === '1' ? setInterval(() => { if (++tries > 6 || data?.state === 'active') { clearInterval(poll); return; } load(); }, 5000) : null;
  const timer = setInterval(() => { const l = getLang(); if (l !== lang) { lang = l; draw(); } }, 400);
  return () => { alive = false; clearInterval(timer); if (poll) clearInterval(poll); };
}
