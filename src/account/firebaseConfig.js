export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyAzYSyhdvtjwUUFgPxVgm56MFRUIca894Q',
  projectId: 'smotrim-vmeste-b0b2c',
};

const emulator = process.env.EXPO_PUBLIC_FIREBASE_EMULATOR;

export const FIREBASE_ENDPOINTS = emulator ? {
  auth: 'http://' + emulator + ':9099/identitytoolkit.googleapis.com/v1',
  token: 'http://' + emulator + ':9099/securetoken.googleapis.com/v1',
  firestore: 'http://' + emulator + ':8080/v1',
} : {
  auth: 'https://identitytoolkit.googleapis.com/v1',
  token: 'https://securetoken.googleapis.com/v1',
  firestore: 'https://firestore.googleapis.com/v1',
};

export const FIREBASE_PROJECT = emulator ? { apiKey: 'emulator-key', projectId: 'demo-watch-party' } : FIREBASE_CONFIG;
