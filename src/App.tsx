import {useEffect, useState} from 'react';
import {onAuthStateChanged, User} from 'firebase/auth';
import {
  BookOpen,
  EyeOff,
  Flame,
  HeartHandshake,
  Home,
  Settings,
  ShieldAlert,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import {DisguiseScreen} from './components/DisguiseScreen';
import {FantasyMatchView} from './components/FantasyMatchView';
import {HomeView} from './components/HomeView';
import {JournalStatsView} from './components/JournalStatsView';
import {MoreSubTab, MoreView} from './components/MoreView';
import {PinLockScreen} from './components/PinLockScreen';
import {PlaySubMode, PlayView} from './components/PlayView';
import {SettingsView} from './components/SettingsView';
import {WelcomeScreen} from './components/WelcomeScreen';
import {formatChallengeText} from './data/challenges';
import {REWARD_TIERS} from './data/couponsAndRewards';
import {useOnlineStatus} from './hooks/useOnlineStatus';
import {
  pushCouponToCloud,
  pushFantasyVotesToCloud,
  pushHistoryToCloud,
  pushSecretChallengeToCloud,
  redeemCouponInCloud,
  subscribeToCoupleRoom,
  updateSecretStatusInCloud,
} from './lib/coupleSync';
import {auth, signOutFirebase} from './lib/firebase';
import {
  clearAllAppStorage,
  getAllChallenges,
  getDefaultDailyChallengeId,
  getEffectiveMaxIntensity,
  getTodayKey,
  INITIAL_STATE,
  loadAppState,
  saveAppState,
} from './lib/storage';
import {
  AppSettings,
  AppState,
  Challenge,
  CoupleCoupon,
  FantasyChoice,
  FantasyCombo,
  HistoryEntry,
  JournalEntry,
  NavTab,
  PartnerProfile,
  SecretChallenge,
} from './types';

function mergeById<T extends {id: string}>(
  localItems: T[],
  cloudItems: T[]
): T[] {
  const map = new Map<string, T>();
  localItems.forEach((item) => map.set(item.id, item));
  cloudItems.forEach((item) => map.set(item.id, item));
  return Array.from(map.values());
}

export default function App() {
  const [state, setState] = useState<AppState>(() => loadAppState());
  const [isUnlocked, setIsUnlocked] = useState<boolean>(
    () => !loadAppState().settings.pinEnabled
  );
  const [activeTab, setActiveTab] = useState<NavTab>('acasa');
  const [playSubMode, setPlaySubMode] = useState<PlaySubMode>('deck');
  const [moreSubTab, setMoreSubTab] = useState<MoreSubTab>('overview');
  const [focusedChallenge, setFocusedChallenge] = useState<Challenge | null>(
    null
  );
  const [focusedPoseId, setFocusedPoseId] = useState<string | null>(null);
  const [safewordTriggered, setSafewordTriggered] = useState(false);

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const isOnline = useOnlineStatus();

  useEffect(() => {
    saveAppState(state);
  }, [state]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authReady || !firebaseUser || !state.sync.enabled || !state.sync.pairCode) {
      return;
    }
    const unsubscribe = subscribeToCoupleRoom(state.sync.pairCode, {
      onSecrets: (cloudSecrets) => {
        setState((prev) => ({
          ...prev,
          secretChallenges: mergeById(prev.secretChallenges, cloudSecrets),
        }));
      },
      onCoupons: (cloudCoupons) => {
        setState((prev) => ({
          ...prev,
          coupons: mergeById(prev.coupons, cloudCoupons),
        }));
      },
      onHistory: (cloudHistory) => {
        setState((prev) => {
          const merged = mergeById(prev.history, cloudHistory).sort((a, b) =>
            b.completedAt.localeCompare(a.completedAt)
          );
          return {
            ...prev,
            history: merged,
          };
        });
      },
      onFantasyVotes: (partnerKey, votes) => {
        setState((prev) => ({
          ...prev,
          fantasyVotes: {
            ...prev.fantasyVotes,
            [partnerKey]: {
              ...prev.fantasyVotes[partnerKey],
              ...votes,
            },
          },
        }));
      },
      onError: () => {
        // Structured Firestore error already logged by handleFirestoreError
      },
    });
    return unsubscribe;
  }, [authReady, firebaseUser, state.sync.enabled, state.sync.pairCode]);

  // Quick Disguise Mode overrides everything
  if (state.settings.disguiseMode) {
    return (
      <DisguiseScreen
        onExitDisguise={() =>
          setState((prev) => ({
            ...prev,
            settings: {...prev.settings, disguiseMode: false},
          }))
        }
      />
    );
  }

  // PIN Lock Gate
  if (state.settings.pinEnabled && !isUnlocked) {
    return (
      <PinLockScreen
        expectedPin={state.settings.pinCode}
        biometricEnabled={state.settings.biometricEnabled}
        onUnlock={() => setIsUnlocked(true)}
        onDisguise={() =>
          setState((prev) => ({
            ...prev,
            settings: {...prev.settings, disguiseMode: true},
          }))
        }
        onResetPin={() => {
          setState((prev) => ({
            ...prev,
            settings: {...prev.settings, pinEnabled: false, pinCode: '0000'},
          }));
          setIsUnlocked(true);
        }}
      />
    );
  }

  // Welcome / Start Screen
  if (!state.settings.hasSeenWelcome) {
    return (
      <WelcomeScreen
        partners={state.partners}
        onStart={(name1, name2) =>
          setState((prev) => ({
            ...prev,
            partners: [
              {...prev.partners[0], name: name1},
              {...prev.partners[1], name: name2},
            ],
            settings: {...prev.settings, hasSeenWelcome: true},
          }))
        }
      />
    );
  }

  const canCloudSync = Boolean(
    firebaseUser && state.sync.enabled && state.sync.pairCode
  );

  const recordChallengeCompletion = (challenge: Challenge) => {
    const today = getTodayKey();
    const activeP = state.partners[state.activePartnerIndex];
    const targetP = state.partners[state.activePartnerIndex === 0 ? 1 : 0];
    const entry: HistoryEntry = {
      id: `h-${Date.now()}`,
      challengeId: challenge.id,
      title: formatChallengeText(
        challenge.title,
        activeP.name,
        targetP.name
      ),
      description: formatChallengeText(
        challenge.description,
        activeP.name,
        targetP.name
      ),
      category: challenge.category,
      intensity: challenge.intensity,
      activePartner: activeP.name,
      targetPartner: targetP.name,
      completedAt: new Date().toISOString(),
      status: 'completed',
    };

    setState((prev) => {
      const isNewSessionDay = prev.lastSessionDate !== today;
      return {
        ...prev,
        activePartnerIndex: prev.activePartnerIndex === 0 ? 1 : 0,
        currentTurnCount: prev.currentTurnCount + 1,
        sessionsCount: isNewSessionDay
          ? prev.sessionsCount + 1
          : prev.sessionsCount,
        lastSessionDate: today,
        laterIds: prev.laterIds.filter((id) => id !== challenge.id),
        rewards: {
          ...prev.rewards,
          points: prev.rewards.points + 20,
        },
        dailyChallengeStatus:
          challenge.id === prev.dailyChallengeId
            ? 'accepted'
            : prev.dailyChallengeStatus,
        history: [entry, ...prev.history],
      };
    });

    if (canCloudSync) {
      pushHistoryToCloud(state.sync.pairCode, entry).catch(() => {});
    }
  };

  const handleToggleFavorite = (id: string) => {
    setState((prev) => ({
      ...prev,
      favoriteIds: prev.favoriteIds.includes(id)
        ? prev.favoriteIds.filter((fid) => fid !== id)
        : [id, ...prev.favoriteIds],
    }));
  };

  const handleDismissPermanent = (id: string) => {
    setState((prev) => ({
      ...prev,
      dismissedIds: prev.dismissedIds.includes(id)
        ? prev.dismissedIds
        : [...prev.dismissedIds, id],
      laterIds: prev.laterIds.filter((lid) => lid !== id),
      favoriteIds: prev.favoriteIds.filter((fid) => fid !== id),
    }));
  };

  const handleSaveLater = (id: string) => {
    setState((prev) => ({
      ...prev,
      laterIds: prev.laterIds.includes(id)
        ? prev.laterIds
        : [id, ...prev.laterIds],
    }));
  };

  const handleChangeDaily = () => {
    setState((prev) => {
      const all = getAllChallenges(prev);
      const cap = getEffectiveMaxIntensity(prev);
      const pool = all.filter(
        (c) =>
          !prev.dismissedIds.includes(c.id) &&
          c.intensity <= cap &&
          c.id !== prev.dailyChallengeId
      );
      const pick =
        pool.length > 0
          ? pool[Math.floor(Math.random() * pool.length)].id
          : getDefaultDailyChallengeId(prev.dismissedIds, cap);
      return {
        ...prev,
        dailyChallengeId: pick,
        dailyChallengeStatus: 'pending',
      };
    });
  };

  const handleSwapTurn = () => {
    setState((prev) => ({
      ...prev,
      activePartnerIndex: prev.activePartnerIndex === 0 ? 1 : 0,
    }));
  };

  const handleSafewordStop = () => {
    setFocusedChallenge(null);
    setFocusedPoseId(null);
    setActiveTab('acasa');
    setSafewordTriggered(true);
  };

  const handleOpenKamasutraPose = (poseId: string) => {
    setFocusedChallenge(null);
    setFocusedPoseId(poseId);
    setPlaySubMode('kamasutra');
    setActiveTab('joaca');
  };

  const navItems: {id: NavTab; label: string; icon: typeof Home}[] = [
    {id: 'acasa', label: 'Acasă', icon: Home},
    {id: 'joaca', label: 'Joacă', icon: Flame},
    {id: 'fantezii', label: 'Fantezii', icon: HeartHandshake},
    {id: 'maimult', label: 'Mai mult', icon: Sparkles},
    {id: 'jurnal', label: 'Jurnal', icon: BookOpen},
    {id: 'setari', label: 'Setări', icon: Settings},
  ];

  return (
    <div className="min-h-dvh bg-[#070507] text-[#F7F1F3] flex flex-col">
      {/* Compact Sticky Top Header (48px mobile) */}
      <header className="sticky top-0 z-30 h-12 sm:h-14 bg-[#070507]/90 backdrop-blur-md border-b border-white/10">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={() => setActiveTab('acasa')}
            className="font-display text-lg sm:text-xl font-semibold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            Noi Doi
          </button>

          {/* Desktop Navigation */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-rose-200/75">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`whitespace-nowrap shrink-0 transition-colors py-1 border-b-2 ${
                  activeTab === item.id
                    ? 'text-white border-[#E11D48]'
                    : 'border-transparent hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Emergency Safeword & Quick Disguise */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleSafewordStop}
              className="min-h-[40px] px-3 rounded-xl border border-[#E11D48]/40 bg-[#250A13] text-rose-100 text-xs font-semibold flex items-center gap-1.5 hover:bg-[#3A0E1D] active:scale-95 transition-all whitespace-nowrap shrink-0"
              title="Oprește imediat sesiunea curentă"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-[#E11D48]" />
              <span>{state.settings.safeword || 'OPRIRE'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setState((prev) => ({
                  ...prev,
                  settings: {...prev.settings, disguiseMode: true},
                }))
              }
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-white/10 bg-[#12090D] text-rose-200/75 hover:text-white active:scale-95 transition-all"
              aria-label="Ascunde rapid aplicația"
              title="Ascundere rapidă"
            >
              <EyeOff className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-24 md:pb-10">
        {activeTab === 'acasa' && (
          <HomeView
            state={state}
            onSwapTurn={handleSwapTurn}
            onAcceptDaily={(ch) => {
              recordChallengeCompletion(ch);
              setFocusedChallenge(ch);
              setPlaySubMode('deck');
              setActiveTab('joaca');
            }}
            onChangeDaily={handleChangeDaily}
            onLaterDaily={handleSaveLater}
            onToggleFavorite={handleToggleFavorite}
            onDismissPermanent={handleDismissPermanent}
            onOpenPlayMode={(mode) => {
              setFocusedChallenge(null);
              setFocusedPoseId(null);
              setPlaySubMode(mode);
              setActiveTab('joaca');
            }}
            onOpenKamasutraPose={handleOpenKamasutraPose}
            onResumeLater={(ch) => {
              setFocusedChallenge(ch);
              setFocusedPoseId(null);
              setPlaySubMode('deck');
              setActiveTab('joaca');
            }}
            onRemoveLater={(id) =>
              setState((prev) => ({
                ...prev,
                laterIds: prev.laterIds.filter((lid) => lid !== id),
              }))
            }
            onOpenMoreTab={(subTab) => {
              setMoreSubTab(subTab);
              setActiveTab('maimult');
            }}
          />
        )}

        {activeTab === 'joaca' && (
          <PlayView
            state={state}
            subMode={playSubMode}
            onChangeSubMode={(mode) => {
              if (mode !== 'kamasutra') {
                setFocusedPoseId(null);
              }
              setPlaySubMode(mode);
            }}
            focusedChallenge={focusedChallenge}
            focusedPoseId={focusedPoseId}
            onClearFocused={() => {
              setFocusedChallenge(null);
              setFocusedPoseId(null);
            }}
            onOpenKamasutraPose={handleOpenKamasutraPose}
            onCompleteChallenge={recordChallengeCompletion}
            onToggleFavorite={handleToggleFavorite}
            onDismissPermanent={handleDismissPermanent}
            onSaveLater={handleSaveLater}
            onSaveAIChallenges={(newChallenges) =>
              setState((prev) => ({
                ...prev,
                customAIChallenges: [
                  ...newChallenges,
                  ...prev.customAIChallenges,
                ].slice(0, 60),
              }))
            }
            onSwapTurn={handleSwapTurn}
          />
        )}

        {activeTab === 'fantezii' && (
          <FantasyMatchView
            state={state}
            onVoteFantasy={(
              partnerKey: 'p1' | 'p2',
              fantasyId: string,
              choice: FantasyChoice
            ) => {
              const nextVotes = {
                ...state.fantasyVotes[partnerKey],
                [fantasyId]: choice,
              };
              setState((prev) => ({
                ...prev,
                fantasyVotes: {
                  ...prev.fantasyVotes,
                  [partnerKey]: nextVotes,
                },
              }));
              if (canCloudSync) {
                pushFantasyVotesToCloud(
                  state.sync.pairCode,
                  partnerKey,
                  nextVotes
                ).catch(() => {});
              }
            }}
            onSaveCombos={(combos: FantasyCombo[]) =>
              setState((prev) => ({
                ...prev,
                savedCombos: combos,
              }))
            }
          />
        )}

        {activeTab === 'maimult' && (
          <MoreView
            state={state}
            subTab={moreSubTab}
            firebaseUser={firebaseUser}
            authReady={authReady}
            onChangeSubTab={setMoreSubTab}
            onCreateSecret={(secret) => {
              const created: SecretChallenge = {
                ...secret,
                id: `sec-${Date.now()}`,
                status: 'pending',
                createdAt: new Date().toISOString(),
              };
              setState((prev) => ({
                ...prev,
                secretChallenges: [created, ...prev.secretChallenges],
              }));
              if (canCloudSync) {
                pushSecretChallengeToCloud(state.sync.pairCode, created).catch(
                  () => {}
                );
              }
            }}
            onRespondSecret={(id, action, presetId) => {
              setState((prev) => ({
                ...prev,
                secretChallenges: prev.secretChallenges.map((s) =>
                  s.id === id ? {...s, status: action} : s
                ),
                dismissedIds:
                  action === 'dismissed' && presetId
                    ? prev.dismissedIds.includes(presetId)
                      ? prev.dismissedIds
                      : [...prev.dismissedIds, presetId]
                    : prev.dismissedIds,
                rewards:
                  action === 'accepted'
                    ? {...prev.rewards, points: prev.rewards.points + 15}
                    : prev.rewards,
              }));
              if (canCloudSync) {
                updateSecretStatusInCloud(state.sync.pairCode, id, action).catch(
                  () => {}
                );
              }
            }}
            onUpdateCountdown={(patch) =>
              setState((prev) => ({
                ...prev,
                eveningCountdown: {...prev.eveningCountdown, ...patch},
              }))
            }
            onToggleDistanceMode={(enabled) =>
              setState((prev) => ({
                ...prev,
                distanceMode: enabled,
              }))
            }
            onCompleteChallenge={recordChallengeCompletion}
            onOfferCoupon={(coupon) => {
              const created: CoupleCoupon = {
                ...coupon,
                id: `cp-${Date.now()}`,
                status: 'available',
                createdAt: new Date().toISOString(),
              };
              setState((prev) => ({
                ...prev,
                coupons: [created, ...prev.coupons],
                rewards: {
                  ...prev.rewards,
                  points: prev.rewards.points + 10,
                },
              }));
              if (canCloudSync) {
                pushCouponToCloud(state.sync.pairCode, created).catch(() => {});
              }
            }}
            onRedeemCoupon={(id) => {
              const redeemedAt = new Date().toISOString();
              setState((prev) => ({
                ...prev,
                coupons: prev.coupons.map((c) =>
                  c.id === id
                    ? {
                        ...c,
                        status: 'redeemed',
                        redeemedAt,
                      }
                    : c
                ),
                rewards: {
                  ...prev.rewards,
                  points: prev.rewards.points + 25,
                },
              }));
              if (canCloudSync) {
                redeemCouponInCloud(state.sync.pairCode, id, redeemedAt).catch(
                  () => {}
                );
              }
            }}
            onDailyCheckIn={() =>
              setState((prev) => {
                const today = getTodayKey();
                if (prev.rewards.lastDailyCheckInDate === today) return prev;
                return {
                  ...prev,
                  rewards: {
                    ...prev.rewards,
                    lastDailyCheckInDate: today,
                    points: prev.rewards.points + 15,
                  },
                };
              })
            }
            onClaimSurprise={(tierId) => {
              const tier = REWARD_TIERS.find((t) => t.id === tierId);
              if (!tier) return;
              recordChallengeCompletion({
                id: tier.id,
                category: 'seara-weekend',
                intensity: tier.intensity,
                title: `Surpriză deblocată: ${tier.surpriseTitle}`,
                description: tier.surpriseDescription,
              });
              setState((prev) => ({
                ...prev,
                rewards: {
                  ...prev.rewards,
                  claimedSurpriseIds: prev.rewards.claimedSurpriseIds.includes(
                    tierId
                  )
                    ? prev.rewards.claimedSurpriseIds
                    : [...prev.rewards.claimedSurpriseIds, tierId],
                },
              }));
            }}
            onSaveStory={(story) =>
              setState((prev) => {
                const exists = prev.savedStories.some((s) => s.id === story.id);
                return {
                  ...prev,
                  savedStories: exists
                    ? prev.savedStories.map((s) =>
                        s.id === story.id ? story : s
                      )
                    : [story, ...prev.savedStories],
                  rewards: {
                    ...prev.rewards,
                    points: prev.rewards.points + (exists ? 5 : 15),
                  },
                };
              })
            }
            onDeleteStory={(id) =>
              setState((prev) => ({
                ...prev,
                savedStories: prev.savedStories.filter((s) => s.id !== id),
              }))
            }
            onToggleBucketItem={(id, completedDate) =>
              setState((prev) => {
                let delta = 0;
                const nextBucket = prev.bucketList.map((b) => {
                  if (b.id !== id) return b;
                  const nextDone = !b.completed;
                  delta = nextDone ? 25 : 0;
                  return {
                    ...b,
                    completed: nextDone,
                    completedDate: nextDone ? completedDate : undefined,
                  };
                });
                return {
                  ...prev,
                  bucketList: nextBucket,
                  rewards: {
                    ...prev.rewards,
                    points: prev.rewards.points + delta,
                  },
                };
              })
            }
            onAddBucketItem={(item) =>
              setState((prev) => ({
                ...prev,
                bucketList: [
                  {
                    ...item,
                    id: `bl-c-${Date.now()}`,
                    completed: false,
                  },
                  ...prev.bucketList,
                ],
              }))
            }
            onAddCustomTrack={(track) =>
              setState((prev) => ({
                ...prev,
                customTracks: [
                  {
                    ...track,
                    id: `tr-c-${Date.now()}`,
                  },
                  ...prev.customTracks,
                ],
              }))
            }
            onUpdateWishlistStatus={(id, status, note) =>
              setState((prev) => {
                const target = prev.wishlist.find((w) => w.id === id);
                const earnedPoint =
                  target && target.status !== 'incercat' && status === 'incercat'
                    ? 20
                    : 0;
                return {
                  ...prev,
                  wishlist: prev.wishlist.map((w) =>
                    w.id === id
                      ? {
                          ...w,
                          status,
                          note: note !== undefined ? note : w.note,
                          updatedAt: new Date().toISOString(),
                        }
                      : w
                  ),
                  rewards: {
                    ...prev.rewards,
                    points: prev.rewards.points + earnedPoint,
                  },
                };
              })
            }
            onAddWishlistItem={(item) =>
              setState((prev) => ({
                ...prev,
                wishlist: [
                  {
                    ...item,
                    id: `wl-c-${Date.now()}`,
                    status: 'dorim',
                    updatedAt: new Date().toISOString(),
                  },
                  ...prev.wishlist,
                ],
              }))
            }
            onToggleFavorite={handleToggleFavorite}
            onDismissPermanent={handleDismissPermanent}
            onSwapTurn={handleSwapTurn}
            onOpenKamasutraPose={handleOpenKamasutraPose}
            onSaveQuiz={(nextQuiz, pointsEarned) =>
              setState((prev) => ({
                ...prev,
                quiz: nextQuiz,
                rewards: {
                  ...prev.rewards,
                  points: prev.rewards.points + pointsEarned,
                },
              }))
            }
            onAddCheckIn={(entry) =>
              setState((prev) => ({
                ...prev,
                afterCheckIns: [
                  {
                    ...entry,
                    id: `ci-${Date.now()}`,
                    date: new Date().toISOString(),
                  },
                  ...prev.afterCheckIns,
                ],
                rewards: {
                  ...prev.rewards,
                  points: prev.rewards.points + 15,
                },
              }))
            }
            onDeleteCheckIn={(id) =>
              setState((prev) => ({
                ...prev,
                afterCheckIns: prev.afterCheckIns.filter((c) => c.id !== id),
              }))
            }
            onSaveRecommendations={(recs) =>
              setState((prev) => ({
                ...prev,
                smartRecommendations: recs,
              }))
            }
            onAddCalendarEvent={(ev) =>
              setState((prev) => ({
                ...prev,
                calendarEvents: [
                  {
                    ...ev,
                    id: `cal-${Date.now()}`,
                  },
                  ...prev.calendarEvents,
                ],
              }))
            }
            onDeleteCalendarEvent={(id) =>
              setState((prev) => ({
                ...prev,
                calendarEvents: prev.calendarEvents.filter((e) => e.id !== id),
              }))
            }
            onUpdateSpecialDates={(dates) =>
              setState((prev) => ({
                ...prev,
                specialDates: dates,
              }))
            }
            onUpdateSync={(patch) =>
              setState((prev) => ({
                ...prev,
                sync: {...prev.sync, ...patch},
              }))
            }
            onPushAllNow={async (pairCode) => {
              const tasks: Promise<unknown>[] = [];
              state.secretChallenges
                .slice(0, 20)
                .forEach((sec) =>
                  tasks.push(pushSecretChallengeToCloud(pairCode, sec))
                );
              state.coupons
                .filter((c) => c.status === 'available')
                .slice(0, 30)
                .forEach((cp) => tasks.push(pushCouponToCloud(pairCode, cp)));
              state.history
                .slice(0, 25)
                .forEach((h) => tasks.push(pushHistoryToCloud(pairCode, h)));
              if (Object.keys(state.fantasyVotes.p1).length > 0) {
                tasks.push(
                  pushFantasyVotesToCloud(pairCode, 'p1', state.fantasyVotes.p1)
                );
              }
              if (Object.keys(state.fantasyVotes.p2).length > 0) {
                tasks.push(
                  pushFantasyVotesToCloud(pairCode, 'p2', state.fantasyVotes.p2)
                );
              }
              await Promise.allSettled(tasks);
            }}
            onRestoreBackup={(restored) => {
              setState(restored);
              setMoreSubTab('overview');
              setActiveTab('acasa');
            }}
            onQuickWipeAll={() => {
              clearAllAppStorage();
              signOutFirebase().catch(() => {});
              setState({
                ...INITIAL_STATE,
                settings: {...INITIAL_STATE.settings, hasSeenWelcome: true},
              });
              setMoreSubTab('overview');
              setActiveTab('acasa');
            }}
          />
        )}

        {activeTab === 'jurnal' && (
          <JournalStatsView
            state={state}
            onAddJournal={(entry: Omit<JournalEntry, 'id' | 'date'>) =>
              setState((prev) => ({
                ...prev,
                journal: [
                  {
                    ...entry,
                    id: `j-${Date.now()}`,
                    date: new Date().toISOString(),
                  },
                  ...prev.journal,
                ],
              }))
            }
            onDeleteJournal={(id: string) =>
              setState((prev) => ({
                ...prev,
                journal: prev.journal.filter((j) => j.id !== id),
              }))
            }
            onToggleFavorite={handleToggleFavorite}
            onPlayFavorite={(ch) => {
              setFocusedChallenge(ch);
              setPlaySubMode(ch.id.startsWith('km-') ? 'kamasutra' : 'deck');
              setActiveTab('joaca');
            }}
          />
        )}

        {activeTab === 'setari' && (
          <SettingsView
            state={state}
            onUpdatePartner={(idx: 0 | 1, patch: Partial<PartnerProfile>) =>
              setState((prev) => {
                const nextPartners: [PartnerProfile, PartnerProfile] = [
                  idx === 0 ? {...prev.partners[0], ...patch} : prev.partners[0],
                  idx === 1 ? {...prev.partners[1], ...patch} : prev.partners[1],
                ];
                return {
                  ...prev,
                  partners: nextPartners,
                };
              })
            }
            onUpdateSettings={(patch: Partial<AppSettings>) =>
              setState((prev) => ({
                ...prev,
                settings: {...prev.settings, ...patch},
              }))
            }
            onResetDismissed={() =>
              setState((prev) => ({
                ...prev,
                dismissedIds: [],
              }))
            }
            onResetAll={() => {
              clearAllAppStorage();
              signOutFirebase().catch(() => {});
              setState({
                ...INITIAL_STATE,
                settings: {...INITIAL_STATE.settings, hasSeenWelcome: true},
              });
            }}
            onOpenSecuritySync={() => {
              setMoreSubTab('sincronizare');
              setActiveTab('maimult');
            }}
          />
        )}
      </main>

      {/* Mobile Bottom Tab Bar (64px height, natural thumb zone) */}
      <nav
        aria-label="Navigare principală"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0B0608]/95 backdrop-blur-md border-t border-white/10 pb-safe"
      >
        <div className="grid grid-cols-6 h-16 items-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`h-full min-h-[44px] flex flex-col items-center justify-center gap-1 transition-colors ${
                  active ? 'text-[#E11D48]' : 'text-rose-200/60'
                }`}
              >
                <Icon
                  className={`w-5 h-5 ${active ? 'stroke-[2.3]' : 'stroke-[1.8]'}`}
                />
                <span className="text-[10px] font-medium tracking-tight whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Non-intrusive Offline Indicator */}
      {!isOnline && (
        <div className="fixed bottom-20 md:bottom-4 left-4 z-40 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-[#1B1206]/95 px-3 py-2 text-xs text-amber-200 shadow-lg">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>Mod offline · Provocările predefinite funcționează</span>
        </div>
      )}

      {/* Safeword Pause Modal */}
      {safewordTriggered && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-5">
          <div className="w-full max-w-sm rounded-3xl border border-[#E11D48]/40 bg-[#12090D] p-6 text-center space-y-4 shadow-2xl">
            <div className="w-12 h-12 rounded-2xl bg-[#2A0B15] flex items-center justify-center mx-auto">
              <ShieldAlert className="w-6 h-6 text-[#E11D48]" />
            </div>
            <h2 className="font-display text-2xl font-semibold text-white">
              Sesiune oprită imediat
            </h2>
            <p className="text-sm text-rose-100/80 leading-relaxed">
              Cuvântul de oprire (<strong>{state.settings.safeword}</strong>) a fost activat. Orice provocare și cronometru s-au închis. Luați-vă timp să respirați și să vorbiți.
            </p>
            <button
              type="button"
              onClick={() => setSafewordTriggered(false)}
              className="w-full min-h-[48px] rounded-2xl bg-[#E11D48] text-white text-sm font-semibold"
            >
              Suntem bine · Înapoi
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
