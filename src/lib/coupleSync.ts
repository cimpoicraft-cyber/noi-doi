import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  CategoryId,
  CoupleCoupon,
  FantasyChoice,
  HistoryEntry,
  IntensityLevel,
  SecretChallenge,
} from '../types';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';

export function sanitizePairCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
}

export function generatePairCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `ND-${suffix}`;
}

function getFirebaseCode(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    return String((err as {code?: string}).code || '');
  }
  return '';
}

export async function createCoupleRoom(
  rawCode: string,
  p1Name: string,
  p2Name: string
): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Autentifică-te mai întâi (Anonim sau cu Google).');
  }
  const pairCode = sanitizePairCode(rawCode);
  if (pairCode.length < 4) {
    throw new Error('Codul de asociere trebuie să aibă minim 4 caractere.');
  }

  const roomPath = `couples/${pairCode}`;
  const roomRef = doc(db, 'couples', pairCode);

  try {
    const existing = await getDoc(roomRef);
    if (existing.exists()) {
      const data = existing.data();
      if (data.ownerUid === uid || data.partnerUid === uid) {
        return pairCode;
      }
      throw new Error(
        'Acest cod există deja. Folosește "Alătură-te cu cod" sau generează altul.'
      );
    }
  } catch (err) {
    const code = getFirebaseCode(err);
    if (code === 'permission-denied') {
      throw new Error(
        'Acest cod este deja rezervat de un alt cuplu. Generează un cod nou.'
      );
    }
    if (err instanceof Error && !code) {
      throw err;
    }
  }

  try {
    await setDoc(roomRef, {
      pairCode,
      ownerUid: uid,
      partnerUid: '',
      p1Name: (p1Name || 'Partener 1').slice(0, 40),
      p2Name: (p2Name || 'Partener 2').slice(0, 40),
      updatedBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return pairCode;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, roomPath);
  }
}

export async function joinCoupleRoom(
  rawCode: string
): Promise<{pairCode: string; role: 'owner' | 'partner'}> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Autentifică-te mai întâi (Anonim sau cu Google).');
  }
  const pairCode = sanitizePairCode(rawCode);
  if (pairCode.length < 4) {
    throw new Error('Codul de asociere trebuie să aibă minim 4 caractere.');
  }

  const roomPath = `couples/${pairCode}`;
  const roomRef = doc(db, 'couples', pairCode);

  // First check if already a member (or if non-existent)
  try {
    const snap = await getDoc(roomRef);
    if (snap.exists()) {
      const data = snap.data();
      return {
        pairCode,
        role: data.ownerUid === uid ? 'owner' : 'partner',
      };
    }
    throw new Error(
      `Nu există nicio cameră cu codul ${pairCode}. Verifică literele sau creeaz-o pe primul telefon.`
    );
  } catch (err) {
    const code = getFirebaseCode(err);
    if (code !== 'permission-denied') {
      if (err instanceof Error && !code) throw err;
      handleFirestoreError(err, OperationType.GET, roomPath);
    }
  }

  // Room exists and uid is not yet listed — attempt atomic partnerUid claim
  try {
    await updateDoc(roomRef, {
      partnerUid: uid,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
    return {pairCode, role: 'partner'};
  } catch (err) {
    const code = getFirebaseCode(err);
    if (code === 'not-found') {
      throw new Error(`Nu există nicio cameră cu codul ${pairCode}.`);
    }
    if (code === 'permission-denied') {
      throw new Error(
        'Această cameră are deja ambii parteneri conectați sau autentificarea nu este permisă.'
      );
    }
    handleFirestoreError(err, OperationType.UPDATE, roomPath);
  }
}

export async function pushSecretChallengeToCloud(
  pairCode: string,
  secret: SecretChallenge
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || !pairCode) return;
  const path = `couples/${pairCode}/secretChallenges/${secret.id}`;
  try {
    const payload: Record<string, unknown> = {
      id: secret.id,
      authorUid: uid,
      fromPartnerIndex: secret.fromPartnerIndex,
      toPartnerIndex: secret.toPartnerIndex,
      teaserMessage: secret.teaserMessage.slice(0, 300),
      title: secret.title.slice(0, 200),
      description: secret.description.slice(0, 1500),
      intensity: Math.min(5, Math.max(1, Math.round(secret.intensity))),
      status: secret.status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (secret.presetId) {
      payload.presetId = secret.presetId.slice(0, 64);
    }
    await setDoc(doc(db, 'couples', pairCode, 'secretChallenges', secret.id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateSecretStatusInCloud(
  pairCode: string,
  secretId: string,
  status: SecretChallenge['status']
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || !pairCode) return;
  const path = `couples/${pairCode}/secretChallenges/${secretId}`;
  try {
    await updateDoc(doc(db, 'couples', pairCode, 'secretChallenges', secretId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function pushCouponToCloud(
  pairCode: string,
  coupon: CoupleCoupon
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || !pairCode) return;
  const path = `couples/${pairCode}/coupons/${coupon.id}`;
  try {
    const payload: Record<string, unknown> = {
      id: coupon.id,
      authorUid: uid,
      title: coupon.title.slice(0, 200),
      description: coupon.description.slice(0, 1000),
      intensity: Math.min(5, Math.max(1, Math.round(coupon.intensity))),
      fromPartnerIndex: coupon.fromPartnerIndex,
      toPartnerIndex: coupon.toPartnerIndex,
      status: coupon.status,
      isCustom: Boolean(coupon.isCustom),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (coupon.presetId) {
      payload.presetId = coupon.presetId.slice(0, 64);
    }
    await setDoc(doc(db, 'couples', pairCode, 'coupons', coupon.id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function redeemCouponInCloud(
  pairCode: string,
  couponId: string,
  redeemedAt: string
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || !pairCode) return;
  const path = `couples/${pairCode}/coupons/${couponId}`;
  try {
    await updateDoc(doc(db, 'couples', pairCode, 'coupons', couponId), {
      status: 'redeemed',
      redeemedAt: redeemedAt.slice(0, 64),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function pushHistoryToCloud(
  pairCode: string,
  entry: HistoryEntry
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || !pairCode) return;
  const path = `couples/${pairCode}/history/${entry.id}`;
  try {
    await setDoc(doc(db, 'couples', pairCode, 'history', entry.id), {
      id: entry.id,
      authorUid: uid,
      challengeId: entry.challengeId.slice(0, 128),
      title: entry.title.slice(0, 240),
      description: entry.description.slice(0, 1500),
      category: entry.category.slice(0, 64),
      intensity: Math.min(5, Math.max(1, Math.round(entry.intensity))),
      activePartner: entry.activePartner.slice(0, 64),
      targetPartner: entry.targetPartner.slice(0, 64),
      status: entry.status,
      completedAtIso: entry.completedAt.slice(0, 64),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function pushFantasyVotesToCloud(
  pairCode: string,
  partnerKey: 'p1' | 'p2',
  votes: Record<string, FantasyChoice>
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || !pairCode) return;
  const path = `couples/${pairCode}/fantasyVotes/${partnerKey}`;
  try {
    await setDoc(doc(db, 'couples', pairCode, 'fantasyVotes', partnerKey), {
      partnerKey,
      updatedBy: uid,
      votes,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export interface CoupleSyncCallbacks {
  onSecrets: (secrets: SecretChallenge[]) => void;
  onCoupons: (coupons: CoupleCoupon[]) => void;
  onHistory: (entries: HistoryEntry[]) => void;
  onFantasyVotes: (partnerKey: 'p1' | 'p2', votes: Record<string, FantasyChoice>) => void;
  onError?: (err: Error) => void;
}

export function subscribeToCoupleRoom(
  pairCode: string,
  callbacks: CoupleSyncCallbacks
): () => void {
  const secretsPath = `couples/${pairCode}/secretChallenges`;
  const couponsPath = `couples/${pairCode}/coupons`;
  const historyPath = `couples/${pairCode}/history`;
  const votesPath = `couples/${pairCode}/fantasyVotes`;

  const unsubSecrets = onSnapshot(
    query(collection(db, secretsPath), limit(100)),
    (snap) => {
      const items: SecretChallenge[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          fromPartnerIndex: data.fromPartnerIndex === 1 ? 1 : 0,
          toPartnerIndex: data.toPartnerIndex === 1 ? 1 : 0,
          teaserMessage: String(data.teaserMessage || ''),
          title: String(data.title || ''),
          description: String(data.description || ''),
          intensity: (Math.min(5, Math.max(1, Number(data.intensity) || 3)) as IntensityLevel),
          status:
            data.status === 'accepted' ||
            data.status === 'later' ||
            data.status === 'dismissed'
              ? data.status
              : 'pending',
          createdAt: new Date().toISOString(),
          presetId: typeof data.presetId === 'string' ? data.presetId : undefined,
        };
      });
      callbacks.onSecrets(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, secretsPath);
      } catch (wrapped) {
        callbacks.onError?.(wrapped as Error);
      }
    }
  );

  const unsubCoupons = onSnapshot(
    query(collection(db, couponsPath), limit(100)),
    (snap) => {
      const items: CoupleCoupon[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          presetId: typeof data.presetId === 'string' ? data.presetId : undefined,
          title: String(data.title || ''),
          description: String(data.description || ''),
          intensity: (Math.min(5, Math.max(1, Number(data.intensity) || 2)) as IntensityLevel),
          fromPartnerIndex: data.fromPartnerIndex === 1 ? 1 : 0,
          toPartnerIndex: data.toPartnerIndex === 1 ? 1 : 0,
          status: data.status === 'redeemed' ? 'redeemed' : 'available',
          createdAt: new Date().toISOString(),
          redeemedAt: typeof data.redeemedAt === 'string' ? data.redeemedAt : undefined,
          isCustom: Boolean(data.isCustom),
        };
      });
      callbacks.onCoupons(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, couponsPath);
      } catch (wrapped) {
        callbacks.onError?.(wrapped as Error);
      }
    }
  );

  const unsubHistory = onSnapshot(
    query(collection(db, historyPath), limit(100)),
    (snap) => {
      const items: HistoryEntry[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          challengeId: String(data.challengeId || ''),
          title: String(data.title || ''),
          description: String(data.description || ''),
          category: (data.category || 'seara-weekend') as CategoryId,
          intensity: (Math.min(5, Math.max(1, Number(data.intensity) || 3)) as IntensityLevel),
          activePartner: String(data.activePartner || 'Partener 1'),
          targetPartner: String(data.targetPartner || 'Partener 2'),
          completedAt: String(data.completedAtIso || new Date().toISOString()),
          status:
            data.status === 'skipped' || data.status === 'later'
              ? data.status
              : 'completed',
        };
      });
      callbacks.onHistory(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, historyPath);
      } catch (wrapped) {
        callbacks.onError?.(wrapped as Error);
      }
    }
  );

  const unsubVotes = onSnapshot(
    query(collection(db, votesPath), limit(4)),
    (snap) => {
      snap.docs.forEach((d) => {
        const data = d.data();
        const key = data.partnerKey === 'p2' ? 'p2' : 'p1';
        if (data.votes && typeof data.votes === 'object') {
          callbacks.onFantasyVotes(
            key,
            data.votes as Record<string, FantasyChoice>
          );
        }
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, votesPath);
      } catch (wrapped) {
        callbacks.onError?.(wrapped as Error);
      }
    }
  );

  return () => {
    unsubSecrets();
    unsubCoupons();
    unsubHistory();
    unsubVotes();
  };
}
