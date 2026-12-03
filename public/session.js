// Login (Firebase) and authenticated calls to our server. "dev" mode is for local testing only.
const FIREBASE = 'https://www.gstatic.com/firebasejs/10.8.0/';
const NICE = {
  'auth/invalid-credential': 'Wrong email or password.',
  'auth/wrong-password': 'Wrong email or password.',
  'auth/user-not-found': 'Wrong email or password.',
  'auth/email-already-in-use': 'This email already has an account. Try logging in.',
  'auth/weak-password': 'Please use a password with at least 6 characters.',
  'auth/invalid-email': 'That email does not look right.',
  'auth/popup-closed-by-user': 'The Google window was closed before finishing.',
  'auth/popup-blocked': 'Your browser blocked the Google window. Allow pop-ups and try again.',
  'auth/too-many-requests': 'Too many attempts. Please wait a bit and try again.',
  'auth/network-request-failed': 'Could not reach the login service. Check your connection.',
  'auth/missing-email': 'Please enter your email and password.',
  'auth/missing-password': 'Please enter your email and password.',
  'auth/operation-not-allowed': 'This login method is not switched on in Firebase yet (Authentication > Sign-in method).',
  'auth/unauthorized-domain': 'This website address is not in Firebase Authorized domains yet.',
  'auth/invalid-api-key': 'The Firebase API key on the server is wrong.',
  'auth/api-key-not-valid.-please-pass-a-valid-api-key.': 'The Firebase API key on the server is wrong.',
  'auth/configuration-not-found': 'Firebase Authentication is not set up yet (open Authentication and click Get started).',
};
// Unknown problems show their Firebase code, so the real cause can be found.
const niceError = (e) => new Error(NICE[e?.code] || `Login did not work (${e?.code || 'unknown error'}). Please try again.`);

export async function createSession(config) {
  const mode = config.auth.mode;
  const listeners = new Set();
  let user = null; // { name }
  let getToken = async () => null;
  const api = { loginGoogle: null, loginEmail: null, signUpEmail: null, signOut: async () => {} };

  if (mode === 'firebase' && config.auth.firebase?.apiKey) {
    const [{ initializeApp }, fa] = await Promise.all([import(`${FIREBASE}firebase-app.js`), import(`${FIREBASE}firebase-auth.js`)]);
    const auth = fa.getAuth(initializeApp(config.auth.firebase));
    getToken = async () => (auth.currentUser ? auth.currentUser.getIdToken() : null);
    api.loginGoogle = () => fa.signInWithPopup(auth, new fa.GoogleAuthProvider()).catch((e) => { throw niceError(e); });
    api.loginEmail = (email, pw) => fa.signInWithEmailAndPassword(auth, email, pw).catch((e) => { throw niceError(e); });
    api.signUpEmail = (email, pw) => fa.createUserWithEmailAndPassword(auth, email, pw).catch((e) => { throw niceError(e); });
    api.signOut = () => fa.signOut(auth);
    fa.onAuthStateChanged(auth, (u) => {
      user = u ? { name: u.displayName || u.email || 'there' } : null;
      listeners.forEach((fn) => fn(user));
    });
  } else if (mode === 'dev') {
    const KEY = 'estiasi_dev_user';
    const read = () => { try { return sessionStorage.getItem(KEY); } catch { return null; } };
    const write = (v) => { try { v ? sessionStorage.setItem(KEY, v) : sessionStorage.removeItem(KEY); } catch { /* storage blocked */ } };
    let name = read();
    user = name ? { name } : null;
    getToken = async () => (name ? `dev:${name}` : null);
    api.loginEmail = async (n) => {
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(n)) throw new Error('Use letters, numbers, - or _ (up to 40).');
      name = n; write(n); user = { name }; listeners.forEach((fn) => fn(user));
    };
    api.signOut = async () => { name = null; write(null); user = null; listeners.forEach((fn) => fn(null)); };
  }

  async function call(method, path, body) {
    let res;
    try {
      const token = await getToken();
      res = await fetch(path, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new Error('Could not reach the server. Check your connection and try again.');
    }
    let data = null;
    try { data = await res.json(); } catch { /* no JSON body */ }
    if (res.status === 401) { await api.signOut(); throw new Error('Please log in again.'); }
    if (res.status === 429) throw new Error('Too many requests. Please wait a few minutes and try again.');
    if (res.status === 503) throw new Error('This feature is not set up on the server yet.');
    if (!data) throw new Error('Something went wrong. Please try again.');
    return { status: res.status, data };
  }

  return {
    mode, call, getToken: () => getToken(), ...api,
    get user() { return user; },
    onChange(fn) { listeners.add(fn); fn(user); },
  };
}
