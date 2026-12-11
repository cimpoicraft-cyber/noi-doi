import {AppState, Challenge} from '../types';
import {PREDEFINED_CHALLENGES} from '../data/challenges';
import {REWARD_TIERS, RewardTier} from '../data/couponsAndRewards';
import {BUCKET_LIST_PRESETS, WISHLIST_PRESETS} from '../data/stage2Content';

const STORAGE_KEY = 'noi_doi_state_v1';

export function getTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDefaultDailyChallengeId(
  dismissedIds: string[],
  maxIntensity: number
): string {
  const available = PREDEFINED_CHALLENGES.filter(
    (c) => !dismissedIds.includes(c.id) && c.intensity <= maxIntensity
  );
  const pool = available.length > 0 ? available : PREDEFINED_CHALLENGES;
  const today = getTodayKey();
  let hash = 0;
  for (let i = 0; i < today.length; i++) {
    hash = (hash * 31 + today.charCodeAt(i)) % 100000;
  }
  return pool[hash % pool.length].id;
}

export function computeTargetTimestamp(timeStr: string): number {
  const [hStr, mStr] = (timeStr || '22:00').split(':');
  const h = Math.min(23, Math.max(0, Number(hStr) || 22));
  const m = Math.min(59, Math.max(0, Number(mStr) || 0));
  const now = new Date();
  const target = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    h,
    m,
    0,
    0
  );
  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }
  return target.getTime();
}

export const INITIAL_STATE: AppState = {
  partners: [
    {
      name: 'Andrei',
      maxIntensity: 4,
      preferences: 'Preludiu intens, dirty talk, control',
    },
    {
      name: 'Elena',
      maxIntensity: 4,
      preferences: 'Senzorial, dominare, jocuri de rol',
    },
  ],
  activePartnerIndex: 0,
  currentTurnCount: 0,
  sessionsCount: 0,
  lastSessionDate: '',
  dailyChallengeId: getDefaultDailyChallengeId([], 4),
  dailyChallengeDate: getTodayKey(),
  dailyChallengeStatus: 'pending',
  dismissedIds: [],
  laterIds: [],
  favoriteIds: [],
  customAIChallenges: [],
  history: [],
  journal: [],
  fantasyVotes: {
    p1: {},
    p2: {},
  },
  savedCombos: [],
  settings: {
    pinEnabled: false,
    pinCode: '0000',
    biometricEnabled: false,
    safeword: 'OPRIRE',
    disguiseMode: false,
    hasSeenWelcome: false,
  },
  distanceMode: false,
  secretChallenges: [],
  eveningCountdown: {
    enabled: false,
    targetTime: '22:00',
    targetTimestamp: computeTargetTimestamp('22:00'),
    customNote: '',
  },
  coupons: [
    {
      id: 'init-cp-1',
      presetId: 'cp-1',
      title: 'Bon pentru un masaj erotic complet',
      description:
        'Masaj lent cu ulei cald pe tot corpul, fără grabă, care alunecă inevitabil spre zonele cele mai sensibile.',
      intensity: 2,
      fromPartnerIndex: 0,
      toPartnerIndex: 1,
      status: 'available',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'init-cp-2',
      presetId: 'cp-2',
      title: 'Tu alegi scenariul diseară',
      description:
        'Cel care răscumpără acest cupon decide locul, ținuta, pozițiile și ritmul întregii seri fără comentarii.',
      intensity: 3,
      fromPartnerIndex: 1,
      toPartnerIndex: 0,
      status: 'available',
      createdAt: new Date().toISOString(),
    },
  ],
  rewards: {
    points: 0,
    lastDailyCheckInDate: '',
    claimedSurpriseIds: [],
  },
  savedStories: [],
  bucketList: BUCKET_LIST_PRESETS.map((b) => ({
    ...b,
    completed: false,
  })),
    wishlist: WISHLIST_PRESETS.map((w) => ({
    ...w,
    note: '',
    addedBy: 'Amândoi',
    status: 'dorim',
  })),
  customTracks: [],
  quiz: {
    p1Answers: {},
    p2Answers: {},
    p1GuessesForP2: {},
    p2GuessesForP1: {},
  },
  afterCheckIns: [],
  smartRecommendations: [],
  calendarEvents: [],
  specialDates: {
    anniversary: '',
    p1Birthday: '',
    p2Birthday: '',
  },
  sync: {
    pairCode: '',
    role: '',
    partnerSlot: 0,
    enabled: false,
    lastSyncedAt: '',
  },
};

export function loadAppState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_STATE;
    const parsed = JSON.parse(raw) as Partial<AppState>;
    const today = getTodayKey();

    const partners: AppState['partners'] =
      Array.isArray(parsed.partners) && parsed.partners.length === 2
        ? [
            {...INITIAL_STATE.partners[0], ...parsed.partners[0]},
            {...INITIAL_STATE.partners[1], ...parsed.partners[1]},
          ]
        : INITIAL_STATE.partners;

    const effectiveMax = Math.min(
      partners[0].maxIntensity,
      partners[1].maxIntensity
    );
    const dismissedIds = Array.isArray(parsed.dismissedIds)
      ? parsed.dismissedIds
      : [];

    const needsNewDaily = parsed.dailyChallengeDate !== today;

    return {
      ...INITIAL_STATE,
      ...parsed,
      partners,
      dismissedIds,
      laterIds: Array.isArray(parsed.laterIds) ? parsed.laterIds : [],
      favoriteIds: Array.isArray(parsed.favoriteIds) ? parsed.favoriteIds : [],
      customAIChallenges: Array.isArray(parsed.customAIChallenges)
        ? parsed.customAIChallenges
        : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      journal: Array.isArray(parsed.journal) ? parsed.journal : [],
      fantasyVotes: {
        p1: parsed.fantasyVotes?.p1 ?? {},
        p2: parsed.fantasyVotes?.p2 ?? {},
      },
      savedCombos: Array.isArray(parsed.savedCombos) ? parsed.savedCombos : [],
      settings: {
        ...INITIAL_STATE.settings,
        ...(parsed.settings ?? {}),
      },
      distanceMode: Boolean(parsed.distanceMode),
      secretChallenges: Array.isArray(parsed.secretChallenges)
        ? parsed.secretChallenges
        : [],
      eveningCountdown: {
        ...INITIAL_STATE.eveningCountdown,
        ...(parsed.eveningCountdown ?? {}),
      },
      coupons: Array.isArray(parsed.coupons)
        ? parsed.coupons
        : INITIAL_STATE.coupons,
      rewards: {
        ...INITIAL_STATE.rewards,
        ...(parsed.rewards ?? {}),
        claimedSurpriseIds: Array.isArray(parsed.rewards?.claimedSurpriseIds)
          ? parsed.rewards.claimedSurpriseIds
          : [],
      },
      savedStories: Array.isArray(parsed.savedStories)
        ? parsed.savedStories
        : [],
      bucketList: Array.isArray(parsed.bucketList)
        ? parsed.bucketList
        : INITIAL_STATE.bucketList,
      wishlist: Array.isArray(parsed.wishlist)
        ? parsed.wishlist
        : INITIAL_STATE.wishlist,
      customTracks: Array.isArray(parsed.customTracks)
        ? parsed.customTracks
        : [],
      quiz: {
        p1Answers: parsed.quiz?.p1Answers ?? {},
        p2Answers: parsed.quiz?.p2Answers ?? {},
        p1GuessesForP2: parsed.quiz?.p1GuessesForP2 ?? {},
        p2GuessesForP1: parsed.quiz?.p2GuessesForP1 ?? {},
      },
      afterCheckIns: Array.isArray(parsed.afterCheckIns)
        ? parsed.afterCheckIns
        : [],
      smartRecommendations: Array.isArray(parsed.smartRecommendations)
        ? parsed.smartRecommendations
        : [],
      calendarEvents: Array.isArray(parsed.calendarEvents)
        ? parsed.calendarEvents
        : [],
      specialDates: {
        ...INITIAL_STATE.specialDates,
        ...(parsed.specialDates ?? {}),
      },
      sync: {
        ...INITIAL_STATE.sync,
        ...(parsed.sync ?? {}),
      },
      dailyChallengeDate: today,
      dailyChallengeId: needsNewDaily
        ? getDefaultDailyChallengeId(dismissedIds, effectiveMax)
        : parsed.dailyChallengeId ||
          getDefaultDailyChallengeId(dismissedIds, effectiveMax),
      dailyChallengeStatus: needsNewDaily
        ? 'pending'
        : parsed.dailyChallengeStatus ?? 'pending',
    };
  } catch {
    return INITIAL_STATE;
  }
}

export function saveAppState(state: AppState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function clearAllAppStorage(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
    sessionStorage.clear();
  } catch {
    // Ignore storage errors
  }
}

export function getAllChallenges(state: AppState): Challenge[] {
  return [...state.customAIChallenges, ...PREDEFINED_CHALLENGES];
}

export function getEffectiveMaxIntensity(state: AppState): number {
  return Math.min(
    state.partners[0].maxIntensity,
    state.partners[1].maxIntensity
  );
}

export function getCurrentRewardTier(points: number): {
  current: RewardTier;
  next: RewardTier | null;
} {
  let current = REWARD_TIERS[0];
  let next: RewardTier | null = REWARD_TIERS[1] ?? null;
  for (let i = 0; i < REWARD_TIERS.length; i++) {
    if (points >= REWARD_TIERS[i].pointsRequired) {
      current = REWARD_TIERS[i];
      next = REWARD_TIERS[i + 1] ?? null;
    }
  }
  return {current, next};
}
