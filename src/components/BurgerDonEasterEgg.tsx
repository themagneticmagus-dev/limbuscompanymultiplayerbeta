import { useEffect, useRef, useState } from 'react';

const BURGER_DON_IMG_URL = '/assets/aistudio/don_quixote__1__ab0fa814.jpe';
const BURGER_DON_SFX_URL = '/assets/aistudio/battle_special_10315_1_2_41e86481.wav';

interface BurgerDonEasterEggProps {
  hasMobileNav?: boolean;
}

export function BurgerDonEasterEgg({ hasMobileNav = false }: BurgerDonEasterEggProps) {
  const [enabled, setEnabled] = useState(false);
  const [imgError, setImgError] = useState(false);

  const btnRef = useRef<HTMLButtonElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioBufferRef = useRef<AudioBuffer | null>(null);
  const fallbackAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    if (!fallbackAudioRef.current) {
      const el = new Audio(BURGER_DON_SFX_URL);
      el.preload = 'auto';
      el.volume = 0.75;
      fallbackAudioRef.current = el;
    }

    let cancelled = false;
    const loadWebAudio = async () => {
      try {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!Ctx) return;

        if (!audioCtxRef.current) {
          audioCtxRef.current = new Ctx();
        }
        if (audioBufferRef.current) return;

        const resp = await fetch(BURGER_DON_SFX_URL);
        if (!resp.ok) return;
        const arrayBuf = await resp.arrayBuffer();
        if (cancelled || !audioCtxRef.current) return;
        const decoded = await audioCtxRef.current.decodeAudioData(arrayBuf);
        if (!cancelled) {
          audioBufferRef.current = decoded;
        }
      } catch {
        // HTMLAudioElement fallback handles playback if Web Audio fails
      }
    };

    void loadWebAudio();

    return () => {
      cancelled = true;
    };
  }, [enabled]);

  const playBurgerSound = () => {
    const ctx = audioCtxRef.current;
    const buf = audioBufferRef.current;
    if (ctx && buf) {
      try {
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
        const source = ctx.createBufferSource();
        const gain = ctx.createGain();
        gain.gain.value = 0.75;
        source.buffer = buf;
        source.connect(gain);
        gain.connect(ctx.destination);
        source.start(0);
        return;
      } catch {
        // Fall through to HTMLAudioElement
      }
    }

    try {
      const base = fallbackAudioRef.current;
      if (base && base.readyState >= 2) {
        const clone = base.cloneNode(true) as HTMLAudioElement;
        clone.volume = 0.75;
        clone.play().catch(() => {});
      } else {
        const fresh = new Audio(BURGER_DON_SFX_URL);
        fresh.volume = 0.75;
        fresh.play().catch(() => {});
      }
    } catch {
      // Ignore audio errors
    }
  };

  const triggerSquish = () => {
    const el = btnRef.current;
    if (!el) return;
    el.classList.remove('animate-burger-don-zoom');
    void el.offsetWidth;
    el.classList.add('animate-burger-don-zoom');
  };

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    triggerSquish();
    playBurgerSound();
  };

  return (
    <div
      className={`fixed left-3 z-50 flex flex-col-reverse items-start gap-1.5 select-none pointer-events-none ${
        hasMobileNav ? 'bottom-12 md:bottom-3' : 'bottom-3'
      }`}
    >
      <label className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#16080b]/90 border border-[#eab308]/40 text-[11px] font-semibold text-[#f5ebd6] shadow-lg backdrop-blur cursor-pointer">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => {
            setEnabled(e.target.checked);
            setImgError(false);
          }}
          className="w-3.5 h-3.5 accent-[#eab308] cursor-pointer"
        />
        <span>Enable Burger Don</span>
      </label>

      {enabled && (
        <button
          ref={btnRef}
          type="button"
          onClick={handleClick}
          className="pointer-events-auto cursor-pointer touch-manipulation focus:outline-none rounded-xl transition-transform hover:scale-105 filter drop-shadow-[0_4px_12px_rgba(234,179,8,0.4)]"
          title="Click Burger Don!"
          aria-label="Click Burger Don"
        >
          {imgError ? (
            <div className="w-20 h-20 sm:w-28 sm:h-28 rounded-xl border-2 border-[#eab308]/80 bg-[#16080b] flex items-center justify-center text-xs font-bold text-[#facc15] p-2 text-center">
              Burger Don
            </div>
          ) : (
            <img
              src={BURGER_DON_IMG_URL}
              alt="Burger Don"
              draggable={false}
              onError={() => setImgError(true)}
              className="w-20 h-20 sm:w-28 sm:h-28 rounded-xl object-cover border-2 border-[#eab308]/80 bg-[#16080b] pointer-events-none"
            />
          )}
        </button>
      )}
    </div>
  );
}
