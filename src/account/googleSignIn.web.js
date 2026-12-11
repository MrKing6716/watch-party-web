import { getApps, initializeApp } from 'firebase/app';
import { GoogleAuthProvider, browserPopupRedirectResolver, inMemoryPersistence, initializeAuth, signInWithPopup, signOut } from 'firebase/auth';
import { FIREBASE_CONFIG } from './firebaseConfig';
import { AccountError } from './firebaseAccount';

let auth = null;

function getGoogleAuth() {
  if (auth) return auth;
  const app = getApps()[0] || initializeApp({ apiKey: FIREBASE_CONFIG.apiKey, authDomain: FIREBASE_CONFIG.projectId + '.firebaseapp.com', projectId: FIREBASE_CONFIG.projectId });
  auth = initializeAuth(app, { persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver });
  return auth;
}

export async function googleIdTokenByPopup() {
  const instance = getGoogleAuth();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  let result;
  try { result = await signInWithPopup(instance, provider); }
  catch (problem) {
    if (['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'].includes(problem?.code)) return null;
    throw new AccountError(['auth/operation-not-allowed', 'auth/configuration-not-found'].includes(problem?.code) ? 'GOOGLE_UNAVAILABLE' : 'GOOGLE_FAILED');
  }
  const idToken = GoogleAuthProvider.credentialFromResult(result)?.idToken;
  await signOut(instance).catch(() => {});
  if (!idToken) throw new AccountError('GOOGLE_FAILED');
  return idToken;
}
