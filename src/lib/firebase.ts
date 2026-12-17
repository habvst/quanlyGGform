/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { initializeApp } from 'firebase/app';
import { 
  getAuth, 
  signInWithPopup, 
  GoogleAuthProvider, 
  onAuthStateChanged, 
  User,
  signOut 
} from 'firebase/auth';
// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyCv31OSzgLz6Njq1EsRGE2NhlZNXUT_vzY",
  authDomain: "quanly-ggform.firebaseapp.com",
  projectId: "quanly-ggform",
  storageBucket: "quanly-ggform.firebasestorage.app",
  messagingSenderId: "1078855687813",
  appId: "1:1078855687813:web:847cd2ae6769bed37713ec",
  measurementId: "G-V4NMX7J23F"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

// Configure Google OAuth provider with minimum required scopes
export const provider = new GoogleAuthProvider();
provider.addScope('https://www.googleapis.com/auth/drive');
provider.addScope('https://www.googleapis.com/auth/spreadsheets');
provider.addScope('https://www.googleapis.com/auth/forms.body');
provider.addScope('https://www.googleapis.com/auth/forms.responses.readonly');

const TOKEN_STORAGE_KEY = 'medform_access_token';
const TOKEN_EXPIRY_STORAGE_KEY = 'medform_access_token_expires_at';
// Google OAuth access tokens expire in 60 minutes; refresh/re-auth after 50 minutes
const TOKEN_TTL_MS = 50 * 60 * 1000;

let isSigningIn = false;

const readValidTokenFromStorage = (): string | null => {
  if (typeof window === 'undefined') return null;
  const token = localStorage.getItem(TOKEN_STORAGE_KEY);
  const expiresAtRaw = localStorage.getItem(TOKEN_EXPIRY_STORAGE_KEY);
  if (!token || !expiresAtRaw) {
    // Legacy or missing expiry metadata -> treat as expired so user refreshes cleanly
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(TOKEN_EXPIRY_STORAGE_KEY);
    return null;
  }
  const expiresAt = Number(expiresAtRaw);
  if (!Number.isFinite(expiresAt) || Date.now() >= expiresAt) {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(TOKEN_EXPIRY_STORAGE_KEY);
    return null;
  }
  return token;
};

let cachedAccessToken: string | null = readValidTokenFromStorage();

export const clearAccessToken = () => {
  cachedAccessToken = null;
  if (typeof window !== 'undefined') {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(TOKEN_EXPIRY_STORAGE_KEY);
  }
};

// Initialize auth state listener
export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
      if (isSigningIn) return;
      const validToken = readValidTokenFromStorage();
      cachedAccessToken = validToken;
      if (validToken) {
        if (onAuthSuccess) onAuthSuccess(user, validToken);
      } else {
        if (onAuthFailure) onAuthFailure();
      }
    } else {
      clearAccessToken();
      if (onAuthFailure) onAuthFailure();
    }
  });
};

// Sign in manually with popup
export const googleSignIn = async (): Promise<{ user: User; accessToken: string } | null> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to retrieve access token from Google Auth.');
    }

    cachedAccessToken = credential.accessToken;
    if (typeof window !== 'undefined') {
      localStorage.setItem(TOKEN_STORAGE_KEY, cachedAccessToken);
      localStorage.setItem(TOKEN_EXPIRY_STORAGE_KEY, String(Date.now() + TOKEN_TTL_MS));
    }
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (error: any) {
    console.warn('Authentication Error:', error?.code || error?.message || error);
    throw error;
  } finally {
    isSigningIn = false;
  }
};

// Access the cached token
export const getAccessToken = async (): Promise<string | null> => {
  const validToken = readValidTokenFromStorage();
  cachedAccessToken = validToken;
  return validToken;
};

// Sign out and wipe credentials
export const logout = async () => {
  await signOut(auth);
  clearAccessToken();
};
