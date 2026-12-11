import React, {useState} from 'react';
import {Flame, Lock, ShieldCheck} from 'lucide-react';
import {motion} from 'motion/react';
import {PartnerProfile} from '../types';
import {PWAInstallButton} from './PWAInstallButton';

interface Props {
  partners: [PartnerProfile, PartnerProfile];
  onStart: (name1: string, name2: string) => void;
}

export const WelcomeScreen: React.FC<Props> = ({partners, onStart}) => {
  const [name1, setName1] = useState(partners[0].name);
  const [name2, setName2] = useState(partners[1].name);
  const [imgError, setImgError] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onStart(name1.trim() || 'Andrei', name2.trim() || 'Elena');
  };

  return (
    <div className="relative min-h-dvh w-full overflow-hidden bg-[#070507] flex flex-col justify-between">
      {/* Atmospheric background */}
      <div className="absolute inset-0 z-0">
        {!imgError ? (
          <img
            src="/src/assets/images/silk_crimson_backdrop_1796992672536.jpg"
            alt="Atmosferă intimă cu mătase și lumânări"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="h-full w-full object-cover opacity-55"
          />
        ) : (
          <div className="h-full w-full bg-[radial-gradient(circle_at_70%_20%,_#4C0519_0%,_#1C070F_45%,_#070507_100%)]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#070507] via-[#070507]/75 to-[#070507]/35" />
      </div>

      {/* Top discreet privacy note */}
      <header className="relative z-10 flex items-center justify-between px-5 pt-6 max-w-4xl w-full mx-auto">
        <div className="flex items-center gap-2 text-xs text-rose-200/75 tracking-wide">
          <Lock className="w-3.5 h-3.5 text-[#D4AF37]" />
          <span>18+ · Strict privat · Salvat doar pe telefon</span>
        </div>
        <PWAInstallButton compact />
      </header>

      {/* Main seductive focal area */}
      <main className="relative z-10 px-5 pb-8 pt-10 max-w-lg w-full mx-auto flex flex-col justify-end flex-1">
        <motion.div
          initial={{opacity: 0, y: 18}}
          animate={{opacity: 1, y: 0}}
          transition={{duration: 0.55, ease: [0.16, 1, 0.3, 1]}}
        >
          <div className="inline-flex items-center gap-2 text-xs font-medium text-[#D4AF37] mb-3 tracking-wider">
            <Flame className="w-4 h-4 text-[#E11D48]" />
            <span>NOI DOI · SPAȚIU PRIVAT DE CUPLU</span>
          </div>

          <h1 className="font-display text-4xl sm:text-5xl font-semibold text-white leading-[1.12] tracking-tight text-balance">
            În seara asta, singura regulă este plăcerea voastră.
          </h1>

          <p className="mt-4 text-[15px] sm:text-base text-rose-100/80 leading-relaxed">
            Provocări directe fără cenzură, fantezii bifate în secret, jocuri de dominare și scenarii AI create pe numele voastre. Fără conturi, fără cloud.
          </p>

          <form onSubmit={handleSubmit} className="mt-7 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="welcome-p1"
                  className="block text-xs text-rose-200/70 mb-1.5 font-medium"
                >
                  Partener 1
                </label>
                <input
                  id="welcome-p1"
                  type="text"
                  maxLength={24}
                  value={name1}
                  onChange={(e) => setName1(e.target.value)}
                  placeholder="Numele tău"
                  className="w-full min-h-[48px] rounded-2xl border border-white/15 bg-[#12090D]/90 px-4 text-sm text-white placeholder:text-rose-200/40 focus:outline-none focus:border-[#E11D48]"
                />
              </div>
              <div>
                <label
                  htmlFor="welcome-p2"
                  className="block text-xs text-rose-200/70 mb-1.5 font-medium"
                >
                  Partener 2
                </label>
                <input
                  id="welcome-p2"
                  type="text"
                  maxLength={24}
                  value={name2}
                  onChange={(e) => setName2(e.target.value)}
                  placeholder="Numele partenerului"
                  className="w-full min-h-[48px] rounded-2xl border border-white/15 bg-[#12090D]/90 px-4 text-sm text-white placeholder:text-rose-200/40 focus:outline-none focus:border-[#E11D48]"
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full min-h-[56px] rounded-2xl bg-gradient-to-r from-[#E11D48] via-[#BE123C] to-[#9F1239] text-white text-base font-semibold tracking-wide shadow-[0_12px_36px_-8px_rgba(225,29,72,0.65)] hover:brightness-110 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
            >
              <span>Începem</span>
            </button>
          </form>

          <div className="mt-4 flex items-center justify-center gap-2 text-xs text-rose-200/60">
            <ShieldCheck className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>Consimțământ total · Cuvânt de oprire activ oricând</span>
          </div>
        </motion.div>
      </main>
    </div>
  );
};
