import React, { useState, useEffect, useRef } from 'react';
import {
  Play,
  Pause,
  Plus,
  Trash2,
  Copy,
  ChevronLeft,
  ChevronRight,
  Upload,
  RotateCw,
  Sliders,
  Volume2,
  Sparkles,
  Layers,
  Repeat,
  Check,
  Film,
  Mic,
  X,
  Zap,
} from 'lucide-react';
import {
  AnimationKeyframe,
  AnimationSequence,
  GameConfig,
  SFXConfig,
  Skill,
} from '../shared/gameTypes.ts';
import { SIN_COLORS, skillUsesAttackType } from '../shared/gameConfig.ts';
import {
  createPlayableSfx,
  playAttackHitSfx,
  playClashPingSfx,
  playSfx,
} from '../audio/sfxEngine.ts';

interface AnimationKeyframeEditorProps {
  config: GameConfig;
  onUpdateConfig: (nextConfig: GameConfig) => void;
  isMobile?: boolean;
}

// Default starter frame when creating a sequence
function createDefaultFrame(index: number, pngUrl = ''): AnimationKeyframe {
  return {
    id: `kf_${Date.now()}_${index}`,
    pngUrl: pngUrl || '',
    pngName: `Frame ${index + 1}`,
    durationMs: 120,
    scale: 1,
    flipX: false,
    offsetX: 0,
    offsetY: 0,
    rotationDeg: 0,
    opacity: 1,
    sfxCue: index === 0 ? 'whoosh' : index === 1 ? 'hit' : 'none',
  };
}

function createNewSequence(name = 'New Attack Sequence'): AnimationSequence {
  const id = `anim_${Date.now().toString(36)}`;
  return {
    id,
    name,
    loop: false,
    fps: 12,
    keyframes: [
      createDefaultFrame(0),
      {
        ...createDefaultFrame(1),
        durationMs: 140,
        scale: 1.15,
        sfxCue: 'hit',
      },
    ],
  };
}

export const AnimationKeyframeEditor: React.FC<AnimationKeyframeEditorProps> = ({
  config,
  onUpdateConfig,
  isMobile = false,
}) => {
  const sequences = config.animationSequences || {};
  const sequenceList = Object.values(sequences);

  // Active sequence selection
  const [activeSeqId, setActiveSeqId] = useState<string>(() => {
    return sequenceList[0]?.id || '';
  });

  // If no sequences exist, initialize one on first load
  useEffect(() => {
    if (sequenceList.length === 0) {
      const initial = createNewSequence('Starter Slash Combo');
      onUpdateConfig({
        ...config,
        animationSequences: {
          [initial.id]: initial,
        },
      });
      setActiveSeqId(initial.id);
    } else if (!sequences[activeSeqId] && sequenceList[0]) {
      setActiveSeqId(sequenceList[0].id);
    }
  }, [sequenceList.length, activeSeqId]);

  const activeSequence: AnimationSequence | undefined = sequences[activeSeqId];

  // Active Keyframe index
  const [selectedFrameIndex, setSelectedFrameIndex] = useState<number>(0);

  // Playback state
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackFrameIndex, setPlaybackFrameIndex] = useState<number>(0);
  const [speedMultiplier, setSpeedMultiplier] = useState<number>(1);
  const [isLooping, setIsLooping] = useState<boolean>(true);
  const [boundSkillId, setBoundSkillId] = useState<string>('');
  const [notification, setNotification] = useState<string | null>(null);

  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const activeAudiosRef = useRef<HTMLAudioElement[]>([]);

  const stopAllPreviewAudio = () => {
    for (const audio of activeAudiosRef.current) {
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch {
        // Ignore audio cleanup error
      }
    }
    activeAudiosRef.current = [];
  };

  const playTrackedSfx = (sfx?: SFXConfig) => {
    if (!sfx?.customAudioDataUrl) return;
    const audio = createPlayableSfx(sfx, false);
    if (audio) {
      activeAudiosRef.current.push(audio);
      audio.onended = () => {
        activeAudiosRef.current = activeAudiosRef.current.filter((a) => a !== audio);
      };
    }
  };

  useEffect(() => {
    return () => stopAllPreviewAudio();
  }, []);

  // Helper to update active sequence (and keep any bound skills synced)
  const updateActiveSequence = (updater: (prev: AnimationSequence) => AnimationSequence) => {
    if (!activeSequence) return;
    const nextSeq = updater(activeSequence);
    const nextSkills: Record<string, Skill> = { ...config.skills };
    let skillsChanged = false;
    for (const [sId, sk] of Object.entries(nextSkills)) {
      if (sk.animationSequenceId === nextSeq.id) {
        nextSkills[sId] = { ...sk, customAnimation: nextSeq };
        skillsChanged = true;
      }
    }
    onUpdateConfig({
      ...config,
      skills: skillsChanged ? nextSkills : config.skills,
      animationSequences: {
        ...(config.animationSequences || {}),
        [nextSeq.id]: nextSeq,
      },
    });
  };

  // Playback loop
  useEffect(() => {
    if (!isPlaying || !activeSequence || activeSequence.keyframes.length === 0) {
      if (timerRef.current) clearTimeout(timerRef.current);
      return;
    }

    const currentKf = activeSequence.keyframes[playbackFrameIndex];
    if (!currentKf) {
      setPlaybackFrameIndex(0);
      return;
    }

    // Play sequence voiceline when playback hits frame 0
    if (playbackFrameIndex === 0 && activeSequence.voicelineSfx?.customAudioDataUrl) {
      playTrackedSfx(activeSequence.voicelineSfx);
    }

    // Trigger frame audio cue or uploaded custom sound
    if (currentKf.sfxCue !== 'none') {
      if (currentKf.customSfx?.customAudioDataUrl) {
        playTrackedSfx(currentKf.customSfx);
      } else if (currentKf.sfxCue === 'clash') {
        playClashPingSfx({ volume: 0.7 }, 1);
      } else if (currentKf.sfxCue === 'hit') {
        playAttackHitSfx({ volume: 0.8 }, 'slash');
      } else if (currentKf.sfxCue === 'heavy') {
        playAttackHitSfx({ volume: 0.9 }, 'blunt');
      } else if (currentKf.sfxCue === 'whoosh') {
        playAttackHitSfx({ volume: 0.5 }, 'pierce');
      }
    }

    const duration = Math.max(30, (currentKf.durationMs || 100) / speedMultiplier);

    timerRef.current = setTimeout(() => {
      const nextIndex = playbackFrameIndex + 1;
      if (nextIndex >= activeSequence.keyframes.length) {
        if (isLooping) {
          setPlaybackFrameIndex(0);
        } else {
          setIsPlaying(false);
          setPlaybackFrameIndex(activeSequence.keyframes.length - 1);
        }
      } else {
        setPlaybackFrameIndex(nextIndex);
      }
    }, duration);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [isPlaying, playbackFrameIndex, activeSequence, speedMultiplier, isLooping]);

  // Handle single or multi-PNG upload
  const handleUploadPngs = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !activeSequence) return;

    const fileList = Array.from(files);
    let loadedCount = 0;
    const newFrames: AnimationKeyframe[] = [];

    fileList.forEach((file, idx) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          newFrames.push({
            id: `kf_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
            pngUrl: reader.result,
            pngName: file.name,
            durationMs: 120,
            scale: 1,
            flipX: false,
            offsetX: 0,
            offsetY: 0,
            rotationDeg: 0,
            opacity: 1,
            sfxCue: idx === 0 ? 'whoosh' : 'none',
          });
        }
        loadedCount++;
        if (loadedCount === fileList.length) {
          updateActiveSequence((prev) => ({
            ...prev,
            keyframes: [...prev.keyframes, ...newFrames],
          }));
          setSelectedFrameIndex(activeSequence.keyframes.length);
          setNotification(`Imported ${newFrames.length} keyframe PNG(s)!`);
          setTimeout(() => setNotification(null), 3000);
        }
      };
      reader.readAsDataURL(file);
    });
  };

  // Replace single frame PNG
  const handleReplaceFramePng = (e: React.ChangeEvent<HTMLInputElement>, frameIdx: number) => {
    const file = e.target.files?.[0];
    if (!file || !activeSequence) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const nextFrames = [...activeSequence.keyframes];
        nextFrames[frameIdx] = {
          ...nextFrames[frameIdx],
          pngUrl: reader.result,
          pngName: file.name,
        };
        updateActiveSequence((prev) => ({
          ...prev,
          keyframes: nextFrames,
        }));
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Upload sequence-level voiceline / intro audio
  const handleUploadVoiceline = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeSequence) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        updateActiveSequence((prev) => ({
          ...prev,
          voicelineSfx: {
            customAudioDataUrl: reader.result as string,
            customFileName: file.name,
            volume: prev.voicelineSfx?.volume ?? 0.85,
          },
        }));
        setNotification(`Uploaded voiceline "${file.name}"!`);
        setTimeout(() => setNotification(null), 3000);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Upload per-frame hit SFX / audio clip
  const handleUploadFrameSfx = (e: React.ChangeEvent<HTMLInputElement>, frameIdx: number) => {
    const file = e.target.files?.[0];
    if (!file || !activeSequence) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const nextFrames = [...activeSequence.keyframes];
        const prevKf = nextFrames[frameIdx];
        if (!prevKf) return;
        nextFrames[frameIdx] = {
          ...prevKf,
          sfxCue: 'custom',
          customSfx: {
            customAudioDataUrl: reader.result as string,
            customFileName: file.name,
            volume: prevKf.customSfx?.volume ?? 0.85,
          },
        };
        updateActiveSequence((prev) => ({
          ...prev,
          keyframes: nextFrames,
        }));
        setNotification(`Attached "${file.name}" to Frame #${frameIdx + 1}!`);
        setTimeout(() => setNotification(null), 3000);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Move frame in timeline
  const handleMoveFrame = (fromIndex: number, direction: 'left' | 'right') => {
    if (!activeSequence) return;
    const toIndex = direction === 'left' ? fromIndex - 1 : fromIndex + 1;
    if (toIndex < 0 || toIndex >= activeSequence.keyframes.length) return;

    const nextFrames = [...activeSequence.keyframes];
    const [moved] = nextFrames.splice(fromIndex, 1);
    nextFrames.splice(toIndex, 0, moved);

    updateActiveSequence((prev) => ({
      ...prev,
      keyframes: nextFrames,
    }));
    setSelectedFrameIndex(toIndex);
  };

  // Duplicate frame
  const handleDuplicateFrame = (frameIdx: number) => {
    if (!activeSequence) return;
    const target = activeSequence.keyframes[frameIdx];
    if (!target) return;

    const clone: AnimationKeyframe = {
      ...target,
      id: `kf_${Date.now()}_copy`,
      pngName: `${target.pngName || 'Frame'} (copy)`,
    };

    const nextFrames = [...activeSequence.keyframes];
    nextFrames.splice(frameIdx + 1, 0, clone);

    updateActiveSequence((prev) => ({
      ...prev,
      keyframes: nextFrames,
    }));
    setSelectedFrameIndex(frameIdx + 1);
  };

  // Delete frame
  const handleDeleteFrame = (frameIdx: number) => {
    if (!activeSequence || activeSequence.keyframes.length <= 1) {
      setNotification('An animation sequence must contain at least 1 keyframe.');
      setTimeout(() => setNotification(null), 3000);
      return;
    }

    const nextFrames = activeSequence.keyframes.filter((_, idx) => idx !== frameIdx);
    updateActiveSequence((prev) => ({
      ...prev,
      keyframes: nextFrames,
    }));
    setSelectedFrameIndex(Math.max(0, frameIdx - 1));
  };

  // Create new sequence
  const handleCreateNewSequence = () => {
    const seq = createNewSequence(`Sequence ${sequenceList.length + 1}`);
    onUpdateConfig({
      ...config,
      animationSequences: {
        ...(config.animationSequences || {}),
        [seq.id]: seq,
      },
    });
    setActiveSeqId(seq.id);
    setSelectedFrameIndex(0);
    setNotification(`Created new animation "${seq.name}"!`);
    setTimeout(() => setNotification(null), 3000);
  };

  // Delete sequence
  const handleDeleteSequence = (seqId: string) => {
    if (sequenceList.length <= 1) {
      setNotification('You must keep at least one animation sequence.');
      setTimeout(() => setNotification(null), 3000);
      return;
    }

    const nextSeqs = { ...(config.animationSequences || {}) };
    delete nextSeqs[seqId];

    onUpdateConfig({
      ...config,
      animationSequences: nextSeqs,
    });

    const remaining = Object.keys(nextSeqs);
    if (remaining.length > 0) {
      setActiveSeqId(remaining[0]);
    }
  };

  // Assign to skill
  const handleAssignToSkill = (skillId: string) => {
    if (!skillId || !config.skills[skillId] || !activeSequence) return;
    const targetSkill = config.skills[skillId];

    const updatedSkill: Skill = {
      ...targetSkill,
      animationSequenceId: activeSequence.id,
      customAnimation: activeSequence,
    };

    onUpdateConfig({
      ...config,
      skills: {
        ...config.skills,
        [skillId]: updatedSkill,
      },
    });

    setNotification(`Assigned "${activeSequence.name}" to Skill "${targetSkill.name}"!`);
    setTimeout(() => setNotification(null), 3500);
  };

  const currentDisplayFrame = isPlaying
    ? activeSequence?.keyframes[playbackFrameIndex]
    : activeSequence?.keyframes[selectedFrameIndex];

  const totalDurationMs =
    activeSequence?.keyframes.reduce((acc, kf) => acc + (kf.durationMs || 100), 0) || 0;

  return (
    <div className="space-y-6 text-zinc-100">
      {/* Top Banner */}
      <div className="p-4 rounded-xl bg-gradient-to-r from-amber-950/60 via-zinc-900 to-red-950/40 border border-amber-800/40 shadow-lg">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-lg bg-amber-600/30 text-amber-400 border border-amber-500/40">
              <Film className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold tracking-wide uppercase text-zinc-100">
                Keyframe Animation Editor
              </h2>
              <p className="text-xs text-zinc-400">
                Import and sequence PNGs, set frame timings, and upload custom voicelines or hit sound effects for your battle animations.
              </p>
            </div>
          </div>

          {/* Sequence Selector and Actions */}
          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={activeSeqId}
              onChange={(e) => {
                stopAllPreviewAudio();
                setActiveSeqId(e.target.value);
                setSelectedFrameIndex(0);
                setPlaybackFrameIndex(0);
                setIsPlaying(false);
              }}
              className="bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-xs font-semibold text-zinc-200 focus:outline-none focus:border-amber-500"
            >
              {sequenceList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.keyframes.length} frames)
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleCreateNewSequence}
              className="px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer shadow"
            >
              <Plus className="w-4 h-4" />
              <span>New</span>
            </button>

            {sequenceList.length > 1 && (
              <button
                type="button"
                onClick={() => handleDeleteSequence(activeSeqId)}
                title="Delete Sequence"
                className="p-2 rounded-lg bg-zinc-800 hover:bg-red-900/60 text-zinc-400 hover:text-red-300 border border-zinc-700 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {notification && (
        <div className="flex items-center gap-2 p-3 rounded-lg bg-amber-950/80 border border-amber-500/60 text-amber-200 text-sm animate-in fade-in">
          <Check className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{notification}</span>
        </div>
      )}

      {/* Editor Main Grid */}
      {activeSequence && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Live Stage Canvas & Playback Controls (7 cols) */}
          <div className="lg:col-span-7 space-y-4">
            <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between text-xs text-zinc-400 border-b border-zinc-800 pb-2">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-zinc-200 uppercase tracking-wider">Stage View</span>
                  <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-[11px] font-mono">
                    {isPlaying
                      ? `Playing Frame ${playbackFrameIndex + 1}/${activeSequence.keyframes.length}`
                      : `Inspecting Frame ${selectedFrameIndex + 1}/${activeSequence.keyframes.length}`}
                  </span>
                </div>
                <div className="font-mono text-[11px] text-amber-400 font-semibold">
                  Total: {totalDurationMs}ms
                </div>
              </div>

              {/* Stage Canvas */}
              <div className="relative w-full h-72 sm:h-80 bg-zinc-950 rounded-lg border border-zinc-800 overflow-hidden flex items-center justify-center select-none shadow-inner">
                {/* Crosshair guide lines */}
                <div className="absolute inset-0 pointer-events-none opacity-20">
                  <div className="w-full h-px bg-zinc-500 absolute top-1/2 left-0" />
                  <div className="h-full w-px bg-zinc-500 absolute left-1/2 top-0" />
                  <div className="absolute inset-0 border border-dashed border-zinc-700 m-8 rounded-lg" />
                </div>

                {/* Display Frame Sprite */}
                {currentDisplayFrame ? (
                  <div
                    className="relative transition-transform duration-75 ease-out flex items-center justify-center"
                    style={{
                      transform: `translate(${currentDisplayFrame.offsetX || 0}px, ${
                        currentDisplayFrame.offsetY || 0
                      }px) rotate(${currentDisplayFrame.rotationDeg || 0}deg) scale(${
                        (currentDisplayFrame.scale || 1) * (currentDisplayFrame.flipX ? -1 : 1)
                      }, ${currentDisplayFrame.scale || 1})`,
                      opacity: currentDisplayFrame.opacity ?? 1,
                    }}
                  >
                    {currentDisplayFrame.pngUrl ? (
                      <img
                        src={currentDisplayFrame.pngUrl}
                        alt={currentDisplayFrame.pngName || 'Frame'}
                        className="max-h-60 max-w-60 object-contain drop-shadow-[0_4px_12px_rgba(0,0,0,0.8)]"
                      />
                    ) : (
                      <div className="w-32 h-32 rounded-lg border-2 border-dashed border-amber-500/50 flex flex-col items-center justify-center text-amber-400 text-xs p-2 text-center bg-amber-950/20">
                        <Upload className="w-6 h-6 mb-1 opacity-70" />
                        <span>No PNG loaded for this frame</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-zinc-600 text-xs">No keyframe selected</div>
                )}

                {/* Audio cue indicator overlay */}
                {((currentDisplayFrame?.sfxCue && currentDisplayFrame.sfxCue !== 'none') ||
                  currentDisplayFrame?.customSfx?.customAudioDataUrl) && (
                  <div className="absolute top-3 left-3 flex items-center gap-1.5 px-2 py-1 rounded bg-amber-950/80 border border-amber-500/50 text-amber-300 text-[10px] font-bold tracking-wider max-w-[65%] truncate">
                    <Volume2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {currentDisplayFrame.customSfx?.customFileName
                        ? `SFX: ${currentDisplayFrame.customSfx.customFileName}`
                        : `Cue: ${currentDisplayFrame.sfxCue}`}
                    </span>
                  </div>
                )}

                {activeSequence.voicelineSfx?.customAudioDataUrl && (
                  <div className="absolute top-3 right-3 flex items-center gap-1 px-2 py-1 rounded bg-purple-950/80 border border-purple-500/50 text-purple-200 text-[10px] font-bold max-w-[40%] truncate">
                    <Mic className="w-3 h-3 shrink-0" />
                    <span className="truncate">
                      {activeSequence.voicelineSfx.customFileName || 'Voiceline'}
                    </span>
                  </div>
                )}
              </div>

              {/* Playback Transport Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!isPlaying) {
                        setPlaybackFrameIndex(selectedFrameIndex);
                      } else {
                        stopAllPreviewAudio();
                      }
                      setIsPlaying(!isPlaying);
                    }}
                    className={`px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer shadow transition-all ${
                      isPlaying
                        ? 'bg-amber-600 text-white hover:bg-amber-500'
                        : 'bg-emerald-600 text-white hover:bg-emerald-500'
                    }`}
                  >
                    {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    <span>{isPlaying ? 'Pause' : 'Play'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isPlaying || selectedFrameIndex <= 0}
                    onClick={() => setSelectedFrameIndex((prev) => Math.max(0, prev - 1))}
                    className="p-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 disabled:opacity-40 cursor-pointer"
                    title="Step Previous Frame"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    disabled={isPlaying || selectedFrameIndex >= activeSequence.keyframes.length - 1}
                    onClick={() =>
                      setSelectedFrameIndex((prev) =>
                        Math.min(activeSequence.keyframes.length - 1, prev + 1)
                      )
                    }
                    className="p-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 disabled:opacity-40 cursor-pointer"
                    title="Step Next Frame"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsLooping(!isLooping)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs border flex items-center gap-1 cursor-pointer transition-colors ${
                      isLooping
                        ? 'bg-amber-950/70 border-amber-600/70 text-amber-300'
                        : 'bg-zinc-800 border-zinc-700 text-zinc-400'
                    }`}
                  >
                    <Repeat className="w-3.5 h-3.5" />
                    <span>Loop</span>
                  </button>
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <span className="text-zinc-400">Speed:</span>
                  {[0.5, 1, 1.5].map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => setSpeedMultiplier(spd)}
                      className={`px-2 py-1 rounded text-xs font-mono font-bold cursor-pointer transition-colors ${
                        speedMultiplier === spd
                          ? 'bg-amber-500 text-black'
                          : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                      }`}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>
              </div>

              {/* Sequence Voiceline / Intro Audio Upload */}
              <div className="pt-2 border-t border-zinc-800 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Mic className="w-4 h-4 text-purple-400" />
                    <span className="text-xs font-semibold text-zinc-200">
                      Sequence Voiceline / Intro Audio
                    </span>
                  </div>
                  <label className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-medium text-purple-300 flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>
                      {activeSequence.voicelineSfx?.customAudioDataUrl
                        ? 'Replace Audio'
                        : 'Upload Voiceline (MP3/WAV)'}
                    </span>
                    <input
                      type="file"
                      accept="audio/*,.mp3,.wav,.ogg,.m4a"
                      onChange={handleUploadVoiceline}
                      className="hidden"
                    />
                  </label>
                </div>

                {activeSequence.voicelineSfx?.customAudioDataUrl ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-2 text-xs">
                    <span className="text-purple-200 truncate max-w-[180px] font-medium">
                      {activeSequence.voicelineSfx.customFileName || 'Uploaded Voiceline'}
                    </span>
                    <div className="flex items-center gap-2.5">
                      <label className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                        <span>Vol</span>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={activeSequence.voicelineSfx.volume ?? 0.85}
                          onChange={(e) =>
                            updateActiveSequence((prev) => ({
                              ...prev,
                              voicelineSfx: {
                                ...prev.voicelineSfx!,
                                volume: Number(e.target.value),
                              },
                            }))
                          }
                          className="w-20 accent-purple-500 cursor-pointer"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          stopAllPreviewAudio();
                          playTrackedSfx(activeSequence.voicelineSfx);
                        }}
                        className="px-2 py-1 rounded bg-purple-700 hover:bg-purple-600 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="w-3 h-3" /> Test
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          stopAllPreviewAudio();
                          updateActiveSequence((prev) => ({
                            ...prev,
                            voicelineSfx: undefined,
                          }));
                        }}
                        className="p-1 rounded text-zinc-400 hover:text-red-400 cursor-pointer"
                        title="Remove voiceline"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="text-[11px] text-zinc-500">
                    Optional voiceline plays at frame #1 and on skill cut-in during battle.
                  </div>
                )}
              </div>

              {/* Assign to Skill Selector */}
              <div className="pt-2 border-t border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Zap className="w-4 h-4 text-amber-400" />
                  <span className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                    Assign Animation to Skill:
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={boundSkillId}
                    onChange={(e) => setBoundSkillId(e.target.value)}
                    className="bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200"
                  >
                    <option value="">-- Choose Skill --</option>
                    {Object.values(config.skills).map((sk) => (
                      <option key={sk.id} value={sk.id}>
                        {sk.name} (Tier {sk.tier} -{' '}
                        {skillUsesAttackType(sk)
                          ? sk.attackType
                          : SIN_COLORS[sk.affinity]?.label ?? sk.affinity}
                        )
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!boundSkillId}
                    onClick={() => handleAssignToSkill(boundSkillId)}
                    className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white text-xs font-bold uppercase tracking-wider cursor-pointer"
                  >
                    Bind
                  </button>
                </div>
              </div>
            </div>

            {/* Filmstrip Timeline */}
            <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-amber-400" />
                  <span className="text-xs font-bold uppercase tracking-wider text-zinc-200">
                    Timeline Filmstrip ({activeSequence.keyframes.length} frames)
                  </span>
                </div>

                {/* Import PNG Frame buttons */}
                <div className="flex items-center gap-2">
                  <label className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-medium text-amber-300 flex items-center gap-1.5 cursor-pointer transition-colors">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Import PNG(s)</span>
                    <input
                      type="file"
                      multiple
                      accept="image/png,image/webp,image/jpeg"
                      onChange={handleUploadPngs}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const newFrame = createDefaultFrame(activeSequence.keyframes.length);
                      updateActiveSequence((prev) => ({
                        ...prev,
                        keyframes: [...prev.keyframes, newFrame],
                      }));
                      setSelectedFrameIndex(activeSequence.keyframes.length);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </div>
              </div>

              {/* Scrollable Filmstrip Track */}
              <div className="flex items-center gap-2 overflow-x-auto pb-2 pt-1 scrollbar-thin">
                {activeSequence.keyframes.map((frame, idx) => {
                  const isSelected = selectedFrameIndex === idx && !isPlaying;
                  const isCurrentPlay = isPlaying && playbackFrameIndex === idx;

                  return (
                    <div
                      key={frame.id}
                      onClick={() => {
                        setIsPlaying(false);
                        setSelectedFrameIndex(idx);
                      }}
                      className={`relative shrink-0 w-24 h-28 rounded-lg bg-zinc-950 border-2 cursor-pointer transition-all flex flex-col items-center justify-between p-1.5 group select-none ${
                        isCurrentPlay
                          ? 'border-emerald-400 ring-2 ring-emerald-500/50 shadow-lg'
                          : isSelected
                          ? 'border-amber-400 ring-2 ring-amber-500/40 shadow-lg'
                          : 'border-zinc-800 hover:border-zinc-600'
                      }`}
                    >
                      {/* Frame Number Badge */}
                      <div className="w-full flex items-center justify-between text-[10px] font-mono text-zinc-400">
                        <span className="font-bold text-zinc-200 flex items-center gap-1">
                          #{idx + 1}
                          {frame.hitCoinIndex !== undefined && (
                            <span
                              className="px-1 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[9px] font-bold"
                              title={`Coin #${frame.hitCoinIndex + 1} hits on this frame`}
                            >
                              C{frame.hitCoinIndex + 1}
                            </span>
                          )}
                          {(frame.customSfx?.customAudioDataUrl ||
                            (frame.sfxCue && frame.sfxCue !== 'none')) && (
                            <Volume2
                              className={`w-2.5 h-2.5 ${
                                frame.customSfx?.customAudioDataUrl
                                  ? 'text-emerald-400'
                                  : 'text-amber-400'
                              }`}
                            />
                          )}
                        </span>
                        <span className="text-amber-400 font-semibold">{frame.durationMs}ms</span>
                      </div>

                      {/* Thumbnail */}
                      <div className="w-full flex-1 flex items-center justify-center overflow-hidden my-1">
                        {frame.pngUrl ? (
                          <img
                            src={frame.pngUrl}
                            alt={`Frame ${idx + 1}`}
                            className="max-h-14 max-w-full object-contain"
                            style={{
                              transform: `rotate(${frame.rotationDeg || 0}deg) scale(${
                                (frame.scale || 1) * (frame.flipX ? -1 : 1)
                              }, ${frame.scale || 1})`,
                              opacity: frame.opacity ?? 1,
                            }}
                          />
                        ) : (
                          <span className="text-[10px] text-zinc-600">No Img</span>
                        )}
                      </div>

                      {/* Reorder / Action mini buttons */}
                      <div className="w-full flex items-center justify-between pt-0.5 border-t border-zinc-900 opacity-80 group-hover:opacity-100">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleMoveFrame(idx, 'left');
                          }}
                          className="text-zinc-500 hover:text-zinc-200 disabled:opacity-20 cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDuplicateFrame(idx);
                          }}
                          title="Duplicate"
                          className="text-zinc-500 hover:text-amber-300 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteFrame(idx);
                          }}
                          title="Delete"
                          className="text-zinc-500 hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>

                        <button
                          type="button"
                          disabled={idx === activeSequence.keyframes.length - 1}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleMoveFrame(idx, 'right');
                          }}
                          className="text-zinc-500 hover:text-zinc-200 disabled:opacity-20 cursor-pointer"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right: Keyframe Inspector (5 cols) */}
          <div className="lg:col-span-5 space-y-4">
            {activeSequence.keyframes[selectedFrameIndex] ? (
              (() => {
                const kf = activeSequence.keyframes[selectedFrameIndex];
                const updateFrame = (patch: Partial<AnimationKeyframe>) => {
                  const nextFrames = [...activeSequence.keyframes];
                  nextFrames[selectedFrameIndex] = { ...kf, ...patch };
                  updateActiveSequence((prev) => ({
                    ...prev,
                    keyframes: nextFrames,
                  }));
                };

                return (
                  <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-4 md:p-5 space-y-4">
                    <div className="border-b border-zinc-800 pb-3 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Sliders className="w-4 h-4 text-amber-400" />
                        <h3 className="text-sm font-semibold tracking-wide text-zinc-200 uppercase">
                          Frame #{selectedFrameIndex + 1} Inspector
                        </h3>
                      </div>
                      <label className="text-xs px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-amber-300 border border-zinc-700 cursor-pointer transition-colors">
                        <span>Replace PNG</span>
                        <input
                          type="file"
                          accept="image/png,image/webp,image/jpeg"
                          onChange={(e) => handleReplaceFramePng(e, selectedFrameIndex)}
                          className="hidden"
                        />
                      </label>
                    </div>

                    {/* Duration in ms */}
                    <div>
                      <div className="flex items-center justify-between text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1">
                        <span>Duration</span>
                        <span className="font-mono text-amber-400">{kf.durationMs} ms</span>
                      </div>
                      <input
                        type="range"
                        min={30}
                        max={600}
                        step={10}
                        value={kf.durationMs}
                        onChange={(e) => updateFrame({ durationMs: Number(e.target.value) })}
                        className="w-full accent-amber-500 cursor-pointer"
                      />
                      <div className="flex justify-between text-[10px] text-zinc-500 font-mono mt-0.5">
                        <span>30ms (Fast)</span>
                        <span>120ms (Standard)</span>
                        <span>600ms (Hold)</span>
                      </div>
                    </div>

                    {/* Scale */}
                    <div>
                      <div className="flex items-center justify-between text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1">
                        <span>Scale</span>
                        <span className="font-mono text-amber-400">{(kf.scale ?? 1).toFixed(2)}x</span>
                      </div>
                      <input
                        type="range"
                        min={0.3}
                        max={2.5}
                        step={0.05}
                        value={kf.scale ?? 1}
                        onChange={(e) => updateFrame({ scale: Number(e.target.value) })}
                        className="w-full accent-amber-500 cursor-pointer"
                      />
                    </div>

                    {/* Offsets X and Y */}
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <div className="flex items-center justify-between text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1">
                          <span>Offset X</span>
                          <span className="font-mono text-zinc-300">{kf.offsetX ?? 0}px</span>
                        </div>
                        <input
                          type="range"
                          min={-150}
                          max={150}
                          step={2}
                          value={kf.offsetX ?? 0}
                          onChange={(e) => updateFrame({ offsetX: Number(e.target.value) })}
                          className="w-full accent-amber-500 cursor-pointer"
                        />
                      </div>
                      <div>
                        <div className="flex items-center justify-between text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1">
                          <span>Offset Y</span>
                          <span className="font-mono text-zinc-300">{kf.offsetY ?? 0}px</span>
                        </div>
                        <input
                          type="range"
                          min={-150}
                          max={150}
                          step={2}
                          value={kf.offsetY ?? 0}
                          onChange={(e) => updateFrame({ offsetY: Number(e.target.value) })}
                          className="w-full accent-amber-500 cursor-pointer"
                        />
                      </div>
                    </div>

                    {/* Rotation and Flip */}
                    <div className="grid grid-cols-2 gap-3 items-center">
                      <div>
                        <div className="flex items-center justify-between text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1">
                          <span>Rotation</span>
                          <span className="font-mono text-zinc-300">{kf.rotationDeg ?? 0}°</span>
                        </div>
                        <input
                          type="range"
                          min={-180}
                          max={180}
                          step={5}
                          value={kf.rotationDeg ?? 0}
                          onChange={(e) => updateFrame({ rotationDeg: Number(e.target.value) })}
                          className="w-full accent-amber-500 cursor-pointer"
                        />
                      </div>

                      <div className="pt-4 flex items-center justify-center">
                        <button
                          type="button"
                          onClick={() => updateFrame({ flipX: !kf.flipX })}
                          className={`w-full py-2 px-3 rounded-lg border text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                            kf.flipX
                              ? 'bg-amber-950/80 border-amber-500 text-amber-300'
                              : 'bg-zinc-800 border-zinc-700 text-zinc-400'
                          }`}
                        >
                          <RotateCw className="w-3.5 h-3.5" />
                          <span>Flip X: {kf.flipX ? 'ON' : 'OFF'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Opacity */}
                    <div>
                      <div className="flex items-center justify-between text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1">
                        <span>Opacity</span>
                        <span className="font-mono text-zinc-300">
                          {Math.round((kf.opacity ?? 1) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.1}
                        max={1}
                        step={0.05}
                        value={kf.opacity ?? 1}
                        onChange={(e) => updateFrame({ opacity: Number(e.target.value) })}
                        className="w-full accent-amber-500 cursor-pointer"
                      />
                    </div>

                    {/* Coin Hit Timing Marker */}
                    <div className="pt-2 border-t border-zinc-800 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                          <Zap className="w-3.5 h-3.5 text-amber-400" />
                          <span>Coin Hit Timing Marker</span>
                        </label>
                        <span className="text-[10px] font-mono text-zinc-400">
                          Total Attack: {totalDurationMs}ms
                        </span>
                      </div>
                      <select
                        value={kf.hitCoinIndex !== undefined ? String(kf.hitCoinIndex) : ''}
                        onChange={(e) => {
                          const raw = e.target.value;
                          updateFrame({
                            hitCoinIndex: raw === '' ? undefined : Number(raw),
                          });
                        }}
                        className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-xs text-zinc-200 focus:outline-none focus:border-amber-500"
                      >
                        <option value="">None (Wind-up / Follow-through Frame)</option>
                        {Array.from({ length: 18 }, (_, coinIdx) => (
                          <option key={coinIdx} value={coinIdx}>
                            Coin #{coinIdx + 1} Hits on This Frame
                          </option>
                        ))}
                      </select>
                      <p className="text-[10px] text-zinc-500 leading-snug">
                        During battle, the attack lasts the full timeline ({totalDurationMs}ms) and deals each coin&apos;s damage when playback reaches its marked frame.
                      </p>
                    </div>

                    {/* Frame SFX Cue & Custom Audio Upload */}
                    <div className="space-y-2 pt-2 border-t border-zinc-800">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                          <Volume2 className="w-3.5 h-3.5 text-amber-400" />
                          <span>Frame Hit SFX / Voiceline</span>
                        </label>
                        <label className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px] font-medium text-emerald-300 inline-flex items-center gap-1 cursor-pointer">
                          <Upload className="w-3 h-3" />
                          <span>
                            {kf.customSfx?.customAudioDataUrl ? 'Replace SFX' : 'Upload Audio'}
                          </span>
                          <input
                            type="file"
                            accept="audio/*,.mp3,.wav,.ogg,.m4a"
                            onChange={(e) => handleUploadFrameSfx(e, selectedFrameIndex)}
                            className="hidden"
                          />
                        </label>
                      </div>

                      <select
                        value={kf.sfxCue || 'none'}
                        onChange={(e) =>
                          updateFrame({
                            sfxCue: e.target.value as AnimationKeyframe['sfxCue'],
                          })
                        }
                        className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-xs text-zinc-200 focus:outline-none focus:border-amber-500"
                      >
                        <option value="none">No Sound Cue</option>
                        <option value="whoosh">Whoosh / Swing (Built-in)</option>
                        <option value="hit">Slash Hit (Built-in)</option>
                        <option value="clash">Clash Ping Metal (Built-in)</option>
                        <option value="heavy">Heavy Blunt Impact (Built-in)</option>
                        <option value="custom">Custom Uploaded Audio</option>
                      </select>

                      {kf.customSfx?.customAudioDataUrl && (
                        <div className="flex flex-wrap items-center justify-between gap-2 bg-zinc-950 border border-emerald-800/50 rounded-lg px-2.5 py-2 text-xs">
                          <span className="text-emerald-300 truncate max-w-[140px] font-medium">
                            {kf.customSfx.customFileName || 'Custom Frame Audio'}
                          </span>
                          <div className="flex items-center gap-2">
                            <input
                              type="range"
                              min={0}
                              max={1}
                              step={0.05}
                              value={kf.customSfx.volume ?? 0.85}
                              onChange={(e) =>
                                updateFrame({
                                  customSfx: {
                                    ...kf.customSfx!,
                                    volume: Number(e.target.value),
                                  },
                                })
                              }
                              title="Frame SFX Volume"
                              className="w-16 accent-emerald-500 cursor-pointer"
                            />
                            <button
                              type="button"
                              onClick={() => playSfx(kf.customSfx!, false)}
                              className="px-2 py-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Play className="w-3 h-3" /> Test
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateFrame({
                                  customSfx: undefined,
                                  sfxCue: kf.sfxCue === 'custom' ? 'none' : kf.sfxCue,
                                })
                              }
                              className="p-1 rounded text-zinc-400 hover:text-red-400 cursor-pointer"
                              title="Remove custom frame audio"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Sequence Name edit */}
                    <div className="pt-2 border-t border-zinc-800">
                      <label className="text-xs font-semibold text-zinc-400 uppercase tracking-wider block mb-1">
                        Sequence Name
                      </label>
                      <input
                        type="text"
                        value={activeSequence.name}
                        onChange={(e) => updateActiveSequence((prev) => ({ ...prev, name: e.target.value }))}
                        className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-xs text-zinc-200 focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  </div>
                );
              })()
            ) : (
              <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-8 text-center text-zinc-500 text-xs">
                Select a keyframe from the timeline to edit its properties.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
