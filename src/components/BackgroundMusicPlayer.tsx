import { useEffect } from 'react';
import type { RoomState } from '../shared/gameTypes.ts';
import { Music, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { bgmEngine, useBgmState } from '../audio/bgmManager.ts';

interface BackgroundMusicPlayerProps {
  room: RoomState | null;
  yourPlayerId?: string;
}

export function BackgroundMusicPlayer({
  room,
  yourPlayerId = '',
}: BackgroundMusicPlayerProps) {
  const {
    mode,
    currentTrackName,
    isPlaying,
    volume,
    isAutoplayBlocked,
  } = useBgmState();

  // Synchronize BGM mode & conditional rules with current room state
  useEffect(() => {
    bgmEngine.syncWithGameState(room, yourPlayerId);
  }, [room, yourPlayerId]);

  const handleNextTrack = () => {
    bgmEngine.playNextTrack();
  };

  const handleUnlockClick = () => {
    bgmEngine.unlockAudio();
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    bgmEngine.setVolume(Number(e.target.value));
  };

  return (
    <div className="flex items-center gap-2 px-2.5 py-1 rounded bg-[#16080b] border border-[#2a1014] text-xs select-none">
      <button
        type="button"
        onClick={handleUnlockClick}
        title={
          isAutoplayBlocked
            ? 'Browser blocked autoplay — click anywhere or tap here to enable music'
            : isPlaying
              ? 'Music playing'
              : 'Resume music'
        }
        className="flex items-center gap-1.5 focus:outline-none"
      >
        <Music
          className={`w-3.5 h-3.5 text-[#facc15] ${
            isPlaying ? 'animate-pulse' : isAutoplayBlocked ? 'text-[#ef4444]' : ''
          } shrink-0`}
        />
        {isAutoplayBlocked && (
          <span className="px-1.5 py-0.5 rounded bg-[#991b1b] text-[#fef08a] text-[10px] font-bold animate-bounce whitespace-nowrap">
            Tap to Play
          </span>
        )}
      </button>

      <div className="min-w-0 max-w-[130px] sm:max-w-[170px] truncate text-[11px]">
        <span className="text-[#cbb5a2]">
          {mode === 'conditional'
            ? 'Event: '
            : mode === 'arena'
              ? 'Arena: '
              : 'Lobby: '}
        </span>
        <span className="font-semibold text-[#facc15] truncate" title={currentTrackName}>
          {currentTrackName}
        </span>
      </div>

      <div className="hidden sm:flex items-center gap-1">
        {volume === 0 ? (
          <VolumeX className="w-3 h-3 text-[#cbb5a2]" />
        ) : (
          <Volume2 className="w-3 h-3 text-[#cbb5a2]" />
        )}
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={volume}
          onChange={handleVolumeChange}
          className="w-12 h-1 accent-[#eab308] cursor-pointer"
          title={`BGM Volume: ${Math.round(volume * 100)}%`}
        />
      </div>

      {mode !== 'conditional' && (
        <button
          type="button"
          onClick={handleNextTrack}
          title="Next Track"
          className="p-1 rounded bg-[#290e13] hover:bg-[#3b141b] text-[#fef08a] inline-flex items-center gap-1 text-[10px] shrink-0 cursor-pointer"
        >
          <SkipForward className="w-3 h-3" />
        </button>
      )}
    </div>
  );
}
