import React, {useRef, useState} from 'react';
import {User} from 'firebase/auth';
import {
  CheckCircle2,
  Cloud,
  Copy,
  Download,
  KeyRound,
  Link2,
  LogOut,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  createCoupleRoom,
  generatePairCode,
  joinCoupleRoom,
  sanitizePairCode,
} from '../lib/coupleSync';
import {decryptAppBackup, encryptAppBackup} from '../lib/cryptoBackup';
import {
  signInAnonymouslySafe,
  signInWithGoogle,
  signOutFirebase,
} from '../lib/firebase';
import {AppState, SyncConfig} from '../types';

interface Props {
  state: AppState;
  firebaseUser: User | null;
  authReady: boolean;
  onUpdateSync: (patch: Partial<SyncConfig>) => void;
  onPushAllNow: (pairCode: string) => Promise<void>;
  onRestoreBackup: (restoredState: AppState) => void;
  onQuickWipeAll: () => void;
}

export const SyncAndSecurityPanel: React.FC<Props> = ({
  state,
  firebaseUser,
  authReady,
  onUpdateSync,
  onPushAllNow,
  onRestoreBackup,
  onQuickWipeAll,
}) => {
  // Firebase Auth & Pairing UI state
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [anonConsoleHint, setAnonConsoleHint] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState(state.sync.pairCode || '');
  const [syncStatusMsg, setSyncStatusMsg] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);

  // Encrypted Backup UI state
  const [exportPass, setExportPass] = useState('');
  const [exportMsg, setExportMsg] = useState('');
  const [importPass, setImportPass] = useState('');
  const [importMsg, setImportMsg] = useState('');
  const [importFileText, setImportFileText] = useState('');
  const [importFileName, setImportFileName] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Double-confirmation wipe state (0 = idle, 1 = first click, 2 = final confirm)
  const [wipeStep, setWipeStep] = useState<0 | 1 | 2>(0);

  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    setAuthError('');
    setAnonConsoleHint(false);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Eroare la conectare.';
      setAuthError(msg);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAnonymousSignIn = async () => {
    setAuthBusy(true);
    setAuthError('');
    setAnonConsoleHint(false);
    try {
      await signInAnonymouslySafe();
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as {code?: string}).code)
          : '';
      if (
        code.includes('admin-restricted-operation') ||
        code.includes('operation-not-allowed')
      ) {
        setAnonConsoleHint(true);
        setAuthError(
          'Autentificarea anonimă nu este încă activată în Firebase Console pentru acest proiect. O poți activa în 10 secunde sau folosește Google Sign-In.'
        );
      } else {
        setAuthError(
          err instanceof Error ? err.message : 'Eroare la conectarea anonimă.'
        );
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCreateRoom = async () => {
    setSyncBusy(true);
    setSyncStatusMsg('');
    try {
      const newCode = generatePairCode();
      await createCoupleRoom(
        newCode,
        state.partners[0].name,
        state.partners[1].name
      );
      onUpdateSync({
        pairCode: newCode,
        role: 'owner',
        enabled: true,
        lastSyncedAt: new Date().toISOString(),
      });
      await onPushAllNow(newCode);
      setJoinCodeInput(newCode);
      setSyncStatusMsg(
        `Cameră creată cu codul ${newCode}. Trimite acest cod partenerului!`
      );
    } catch (err) {
      setSyncStatusMsg(
        err instanceof Error ? err.message : 'Nu am putut crea camera.'
      );
    } finally {
      setSyncBusy(false);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizePairCode(joinCodeInput);
    if (cleaned.length < 4) {
      setSyncStatusMsg('Introdu un cod valid de minim 4 caractere.');
      return;
    }
    setSyncBusy(true);
    setSyncStatusMsg('');
    try {
      const res = await joinCoupleRoom(cleaned);
      onUpdateSync({
        pairCode: res.pairCode,
        role: res.role,
        enabled: true,
        lastSyncedAt: new Date().toISOString(),
      });
      setSyncStatusMsg(
        `Conectat la camera ${res.pairCode}. Istoricul, provocările secrete, cupoanele și Fantasy Match se sincronizează acum!`
      );
    } catch (err) {
      setSyncStatusMsg(
        err instanceof Error ? err.message : 'Eroare la conectarea cu cod.'
      );
    } finally {
      setSyncBusy(false);
    }
  };

  const handleCopyCode = () => {
    if (!state.sync.pairCode) return;
    navigator.clipboard?.writeText(state.sync.pairCode).catch(() => {});
    setSyncStatusMsg('Codul de asociere a fost copiat.');
  };

  const handleExportEncrypted = async (e: React.FormEvent) => {
    e.preventDefault();
    setExportMsg('');
    try {
      const content = await encryptAppBackup(state, exportPass);
      const blob = new Blob([content], {type: 'application/json'});
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const today = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `noi-doi-backup-${today}.noidoi`;
      a.click();
      URL.revokeObjectURL(url);
      setExportPass('');
      setExportMsg(
        'Backup criptat AES-256 descărcat. Trimite-l pe noul telefon și păstrează parola!'
      );
    } catch (err) {
      setExportMsg(
        err instanceof Error ? err.message : 'Eroare la exportul criptat.'
      );
    }
  };

  const handlePickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFileName(file.name);
    setImportMsg('');
    const reader = new FileReader();
    reader.onload = () => {
      setImportFileText(String(reader.result || ''));
    };
    reader.readAsText(file);
  };

  const handleImportEncrypted = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportMsg('');
    if (!importFileText) {
      setImportMsg('Selectează mai întâi fișierul .noidoi.');
      return;
    }
    try {
      const restored = await decryptAppBackup(importFileText, importPass);
      onRestoreBackup(restored);
      setImportPass('');
      setImportFileText('');
      setImportFileName('');
      setImportMsg('Datele au fost decriptate și restaurate complet!');
    } catch (err) {
      setImportMsg(
        err instanceof Error ? err.message : 'Nu am putut decripta fișierul.'
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Sincronizare intre două telefoane */}
      <section className="rounded-3xl border border-white/10 bg-[#12090D] p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-semibold text-white">
              Sincronizare între două telefoane
            </h2>
            <p className="text-xs text-rose-200/75 mt-1 leading-relaxed">
              Sincronizează în timp real între telefoanele voastre: istoricul comun, provocările secrete, cuponașele și voturile Fantasy Match.
            </p>
          </div>
          <Cloud className="w-6 h-6 text-[#E11D48] shrink-0" />
        </div>

        {/* Step A: Which partner is on this phone */}
        <div className="rounded-2xl border border-white/10 bg-[#0A0608] p-4 space-y-2.5">
          <div className="text-xs font-medium text-rose-200/80">
            Cine folosește ACEST telefon?
          </div>
          <div className="grid grid-cols-2 gap-2">
            {([0, 1] as const).map((idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => onUpdateSync({partnerSlot: idx})}
                className={`min-h-[44px] rounded-xl text-xs font-semibold border transition-colors ${
                  state.sync.partnerSlot === idx
                    ? 'border-[#E11D48] bg-[#E11D48] text-white'
                    : 'border-white/10 bg-[#140A10] text-rose-100/80'
                }`}
              >
                Telefonul lui {state.partners[idx].name}
              </button>
            ))}
          </div>
        </div>

        {/* Step B: Firebase Auth */}
        {!authReady ? (
          <div className="text-xs text-rose-200/60 py-2">
            Se verifică sesiunea Firebase...
          </div>
        ) : !firebaseUser ? (
          <div className="rounded-2xl border border-[#D4AF37]/30 bg-[#180E0A] p-4 space-y-3">
            <p className="text-xs text-[#FDE68A] leading-relaxed">
              Pasul 1: Autentifică acest dispozitiv pentru conexiunea privată Firebase (anonim sau cu Google).
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleAnonymousSignIn}
                disabled={authBusy}
                className="min-h-[46px] rounded-xl bg-[#E11D48] text-white text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <KeyRound className="w-4 h-4" />
                <span>Conectare anonimă</span>
              </button>
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={authBusy}
                className="min-h-[46px] rounded-xl border border-white/20 bg-white/10 text-white text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Cloud className="w-4 h-4" />
                <span>Conectare cu Google</span>
              </button>
            </div>
            {authError && (
              <p className="text-xs text-rose-300 leading-relaxed">{authError}</p>
            )}
            {anonConsoleHint && (
              <div className="rounded-xl bg-[#0A0608] border border-amber-500/30 p-3 text-[11px] text-amber-100/85 space-y-1">
                <strong>Cum activezi Conectarea Anonimă (opțional):</strong>
                <p>
                  Intră în Firebase Console → Authentication → Sign-in method → Add new provider → <strong>Anonymous</strong> → Enable → Save. Sau folosește direct butonul „Conectare cu Google”.
                </p>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-950/20 p-3.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-emerald-200 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="truncate">
                  Conectat:{' '}
                  {firebaseUser.isAnonymous
                    ? `Sesiune anonimă (${firebaseUser.uid.slice(0, 6)}...)`
                    : firebaseUser.email || 'Cont Google'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  onUpdateSync({enabled: false});
                  signOutFirebase().catch(() => {});
                }}
                className="min-h-[38px] px-3 rounded-xl bg-white/10 text-xs text-white flex items-center gap-1.5 shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Deconectează</span>
              </button>
            </div>

            {state.sync.enabled && state.sync.pairCode ? (
              <div className="rounded-2xl border border-[#E11D48]/40 bg-[#220A13] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] text-[#FDE68A]">
                      Cod de asociere activ
                    </div>
                    <div className="font-mono-nums text-2xl font-bold tracking-wider text-white">
                      {state.sync.pairCode}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="min-h-[44px] px-3.5 rounded-xl bg-white/10 text-xs text-white flex items-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copiază</span>
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={syncBusy}
                    onClick={async () => {
                      setSyncBusy(true);
                      setSyncStatusMsg('');
                      try {
                        await onPushAllNow(state.sync.pairCode);
                        onUpdateSync({lastSyncedAt: new Date().toISOString()});
                        setSyncStatusMsg(
                          'Istoricul, provocările secrete, cupoanele și voturile Fantasy Match au fost trimise.'
                        );
                      } catch (err) {
                        setSyncStatusMsg(
                          err instanceof Error
                            ? err.message
                            : 'Eroare la sincronizare.'
                        );
                      } finally {
                        setSyncBusy(false);
                      }
                    }}
                    className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#E11D48] text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Sincronizează datele acum</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSync({enabled: false, pairCode: '', role: ''})
                    }
                    className="min-h-[44px] px-4 rounded-xl border border-white/15 bg-white/5 text-xs text-rose-100"
                  >
                    Ieși din cameră
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="rounded-2xl border border-white/10 bg-[#0A0608] p-4 space-y-3">
                  <h3 className="text-sm font-semibold text-white">
                    Telefon 1: Generează cod nou
                  </h3>
                  <p className="text-xs text-rose-200/65">
                    Creează o cameră privată și trimite codul partenerului.
                  </p>
                  <button
                    type="button"
                    disabled={syncBusy}
                    onClick={handleCreateRoom}
                    className="w-full min-h-[46px] rounded-xl bg-[#E11D48] text-white text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    <Link2 className="w-4 h-4" />
                    <span>Creează cod de asociere</span>
                  </button>
                </div>

                <form
                  onSubmit={handleJoinRoom}
                  className="rounded-2xl border border-white/10 bg-[#0A0608] p-4 space-y-3"
                >
                  <h3 className="text-sm font-semibold text-white">
                    Telefon 2: Introdu codul primit
                  </h3>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={joinCodeInput}
                      onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                      placeholder="Ex: ND-8492AB"
                      className="flex-1 min-h-[44px] rounded-xl border border-white/15 bg-[#12090D] px-3 text-sm font-mono-nums text-white uppercase focus:outline-none focus:border-[#E11D48]"
                    />
                    <button
                      type="submit"
                      disabled={syncBusy}
                      className="min-h-[44px] px-4 rounded-xl bg-[#D4AF37] text-[#070507] text-xs font-semibold shrink-0 disabled:opacity-60"
                    >
                      Conectează
                    </button>
                  </div>
                </form>
              </div>
            )}

            {syncStatusMsg && (
              <p className="text-xs text-[#FDE68A] leading-relaxed">
                {syncStatusMsg}
              </p>
            )}
          </div>
        )}
      </section>

      {/* 2. Export & Import Backup Criptat */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form
          onSubmit={handleExportEncrypted}
          className="rounded-3xl border border-white/10 bg-[#12090D] p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Download className="w-5 h-5 text-[#D4AF37]" />
            <h3 className="font-display text-xl font-semibold text-white">
              Export & Backup criptat
            </h3>
          </div>
          <p className="text-xs text-rose-200/70 leading-relaxed">
            Salvează toate datele (jurnal, istoric, povești, wishlist, calendar, cupoane, chestionar) într-un fișier protejat cu parolă AES-256.
          </p>
          <input
            type="password"
            value={exportPass}
            onChange={(e) => setExportPass(e.target.value)}
            placeholder="Alege o parolă (min. 4 caractere)"
            className="w-full min-h-[46px] rounded-xl border border-white/15 bg-[#0A0608] px-3.5 text-sm text-white focus:outline-none focus:border-[#E11D48]"
          />
          {exportMsg && (
            <p className="text-xs text-[#FDE68A] leading-relaxed">{exportMsg}</p>
          )}
          <button
            type="submit"
            className="w-full min-h-[48px] rounded-2xl bg-[#D4AF37] text-[#070507] text-xs font-semibold flex items-center justify-center gap-2"
          >
            <Download className="w-4 h-4" />
            <span>Descarcă backup criptat (.noidoi)</span>
          </button>
        </form>

        <form
          onSubmit={handleImportEncrypted}
          className="rounded-3xl border border-white/10 bg-[#12090D] p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Upload className="w-5 h-5 text-[#FB7185]" />
            <h3 className="font-display text-xl font-semibold text-white">
              Importă backup pe telefon nou
            </h3>
          </div>
          <p className="text-xs text-rose-200/70 leading-relaxed">
            Încarcă fișierul <span className="font-mono-nums">.noidoi</span> și introdu parola aleasă la export pentru a muta totul aici.
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept=".noidoi,.json"
            onChange={handlePickFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full min-h-[46px] rounded-xl border border-dashed border-white/25 bg-[#0A0608] px-3.5 text-xs text-rose-100 hover:border-[#E11D48]/60"
          >
            {importFileName
              ? `Fișier selectat: ${importFileName}`
              : 'Alege fișierul de backup (.noidoi)'}
          </button>

          <input
            type="password"
            value={importPass}
            onChange={(e) => setImportPass(e.target.value)}
            placeholder="Parola backup-ului"
            className="w-full min-h-[46px] rounded-xl border border-white/15 bg-[#0A0608] px-3.5 text-sm text-white focus:outline-none focus:border-[#E11D48]"
          />

          {importMsg && (
            <p className="text-xs text-[#FDE68A] leading-relaxed">{importMsg}</p>
          )}

          <button
            type="submit"
            className="w-full min-h-[48px] rounded-2xl border border-[#E11D48]/45 bg-[#2A0B15] text-white text-xs font-semibold flex items-center justify-center gap-2"
          >
            <Upload className="w-4 h-4" />
            <span>Decriptează și restaurează datele</span>
          </button>
        </form>
      </section>

      {/* 3. Stergere rapida cu dubla confirmare */}
      <section className="rounded-3xl border border-rose-500/35 bg-[#18080D] p-5 space-y-4">
        <div className="flex items-start gap-3">
          <ShieldAlert className="w-6 h-6 text-red-400 shrink-0 mt-0.5" />
          <div>
            <h3 className="font-display text-xl font-semibold text-white">
              Ștergere rapidă a tuturor datelor
            </h3>
            <p className="text-xs text-rose-200/75 mt-1 leading-relaxed">
              Curăță instantaneu tot istoricul, jurnalul, poveștile, fotografiile de preferințe, check-in-urile, cupoanele și deconectează sincronizarea de pe acest dispozitiv.
            </p>
          </div>
        </div>

        {wipeStep === 0 && (
          <button
            type="button"
            onClick={() => setWipeStep(1)}
            className="w-full sm:w-auto min-h-[48px] px-5 rounded-2xl border border-red-500/45 bg-red-950/50 text-red-200 text-xs font-semibold flex items-center justify-center gap-2"
          >
            <Trash2 className="w-4 h-4" />
            <span>Șterge toate datele (Pasul 1/2)</span>
          </button>
        )}

        {wipeStep === 1 && (
          <div className="rounded-2xl border border-red-500/50 bg-[#2A0A10] p-4 space-y-3">
            <p className="text-xs text-red-100 font-medium">
              Confirmarea 1: Ești sigur(ă) că vrei să ștergi ireversibil toate datele locale din „Noi Doi”?
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setWipeStep(2)}
                className="min-h-[44px] px-4 rounded-xl bg-red-600 text-white text-xs font-semibold"
              >
                Da, mergi la confirmarea finală
              </button>
              <button
                type="button"
                onClick={() => setWipeStep(0)}
                className="min-h-[44px] px-4 rounded-xl bg-white/10 text-xs text-white"
              >
                Anulează
              </button>
            </div>
          </div>
        )}

        {wipeStep === 2 && (
          <div className="rounded-2xl border border-red-500 bg-red-950/80 p-4 space-y-3">
            <p className="text-xs text-white font-semibold">
              Confirmarea 2 (finală): Această acțiune golește complet dispozitivul imediat.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  onQuickWipeAll();
                  setWipeStep(0);
                }}
                className="min-h-[46px] px-5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold"
              >
                ȘTERGE DEFINITIV TOT ACUM
              </button>
              <button
                type="button"
                onClick={() => setWipeStep(0)}
                className="min-h-[46px] px-4 rounded-xl bg-white/15 text-xs text-white"
              >
                Renunță
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
