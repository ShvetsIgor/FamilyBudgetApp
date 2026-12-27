import {
  signInWithPopup,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut as firebaseSignOut,
  sendPasswordResetEmail,
  sendEmailVerification,
  updatePassword,
  reauthenticateWithCredential,
  EmailAuthProvider,
} from 'firebase/auth';
import { doc, setDoc, getDoc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { getFirebaseAuth, getDb } from '@/shared/lib/firebase';
import { pauseReminders } from '@/features/reminders/pushClient';
import type { UserProfile } from '@/shared/types';

export async function createUserProfile(uid: string, data: { name: string; email: string }): Promise<UserProfile> {
  const profile = {
    id: uid,
    name: data.name,
    email: data.email,
    currency: 'ILS' as const,
    language: 'ru' as const,
    theme: 'mist' as const,
    darkMode: false,
    accountType: 'personal' as const,
    onboarded: false,
    createdAt: serverTimestamp(),
  };
  return runTransaction(getDb(), async tx => {
    const ref = doc(getDb(), 'users', uid);
    const existing = await tx.get(ref);
    if (existing.exists()) return { ...existing.data(), id: uid } as UserProfile;
    tx.set(ref, profile);
    return profile as UserProfile;
  });
}

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const snap = await getDoc(doc(getDb(), 'users', uid));
  return snap.exists() ? (snap.data() as UserProfile) : null;
}

export async function signInWithGoogle(): Promise<UserProfile> {
  const result = await signInWithPopup(getFirebaseAuth(), new GoogleAuthProvider());
  const { user } = result;
  let profile = await getUserProfile(user.uid);
  if (!profile) {
    profile = await createUserProfile(user.uid, {
      name: user.displayName ?? 'User',
      email: user.email ?? '',
    });
  }
  await user.getIdToken(true);
  return profile;
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  const { user } = await signInWithEmailAndPassword(getFirebaseAuth(), email, password);
  // Recover an interrupted registration without overwriting an existing profile.
  await createUserProfile(user.uid, { name: user.displayName ?? email.split('@')[0], email: user.email ?? email });
  await user.getIdToken(true);
}

export async function requestPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(getFirebaseAuth(), email.trim());
}

/** True when the account has an email/password credential to change. */
export function hasPasswordProvider(): boolean {
  const user = getFirebaseAuth().currentUser;
  return !!user?.providerData.some((p) => p.providerId === EmailAuthProvider.PROVIDER_ID);
}

export type ChangePasswordError =
  | 'wrong-password'
  | 'weak-password'
  | 'too-many-requests'
  | 'no-password-provider'
  | 'unknown';

/**
 * Changes the signed-in user's password. Firebase requires a recent login for
 * this, so the current password is re-verified first — that also means a wrong
 * current password fails before anything is written.
 */
export async function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<{ ok: true } | { ok: false; reason: ChangePasswordError }> {
  const user = getFirebaseAuth().currentUser;
  if (!user?.email || !hasPasswordProvider()) {
    return { ok: false, reason: 'no-password-provider' };
  }
  try {
    await reauthenticateWithCredential(
      user,
      EmailAuthProvider.credential(user.email, currentPassword),
    );
  } catch (e) {
    const code = (e as { code?: string }).code ?? '';
    if (code === 'auth/too-many-requests') return { ok: false, reason: 'too-many-requests' };
    // invalid-credential / wrong-password / invalid-login-credentials all mean
    // the same thing to the user: the current password did not match
    return { ok: false, reason: 'wrong-password' };
  }
  try {
    await updatePassword(user, newPassword);
    return { ok: true };
  } catch (e) {
    const code = (e as { code?: string }).code ?? '';
    if (code === 'auth/weak-password') return { ok: false, reason: 'weak-password' };
    return { ok: false, reason: 'unknown' };
  }
}

export async function registerWithEmail(name: string, email: string, password: string): Promise<UserProfile> {
  const result = await createUserWithEmailAndPassword(getFirebaseAuth(), email, password);
  const profile = await createUserProfile(result.user.uid, { name, email });
  await result.user.getIdToken(true);
  return profile;
}

export async function signOut(): Promise<void> {
  const uid = getFirebaseAuth().currentUser?.uid;
  // While still signed in: afterwards the server refuses to remove the device
  if (uid) await pauseReminders(uid).catch(() => {});
  await firebaseSignOut(getFirebaseAuth());
}

/** Sending can be retried from the account banner without creating another account. */
export async function sendVerificationEmail(): Promise<void> {
  const user = getFirebaseAuth().currentUser;
  if (!user) throw new Error('not-signed-in');
  await sendEmailVerification(user);
}
export async function refreshEmailVerification(): Promise<boolean> {
  const auth = getFirebaseAuth();
  const user = auth.currentUser;
  if (!user) return false;
  await user.reload();
  if (auth.currentUser !== user) return false;
  await user.getIdToken(true);
  return user.emailVerified;
}
