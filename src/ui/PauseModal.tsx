'use client';

import React, { useState } from 'react';
import { Play, RotateCcw, Home, Wrench, Map, Trophy, AlertTriangle, Camera, Video, Square } from 'lucide-react';
import { ModeResultSummary } from '../core/types';
import { ThemeToggle } from './ThemeToggle';

interface PauseModalProps {
  onResume: () => void;
  onRestart: () => void;
  onGarage: () => void;
  onMap: () => void;
  onTitle: () => void;
  onCapturePhoto?: () => boolean;
  onEnterPhotoMode?: () => void;
  onEnterReplay?: () => void;
  replayAvailable?: boolean;
  isRecording?: boolean;
  recordingSupported?: boolean;
  onToggleRecord?: () => void;
}

export function PauseModal({
  onResume,
  onRestart,
  onGarage,
  onMap,
  onTitle,
  onCapturePhoto,
  onEnterPhotoMode,
  onEnterReplay,
  replayAvailable = false,
  isRecording = false,
  recordingSupported = false,
  onToggleRecord,
}: PauseModalProps) {
  const [photoMsg, setPhotoMsg] = useState('');

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-4">
      <div className="hud-panel w-full max-w-sm max-h-[90vh] overflow-y-auto sl-scroll p-6">
        <div className="flex items-start justify-between gap-2 mb-1">
          <h2 className="font-display text-3xl italic text-[#f5d000] uppercase leading-none">Paused</h2>
          <ThemeToggle />
        </div>
        <p className="text-xs font-telemetry text-slate-400 mb-5">BAYSHORE SESSION SUSPENDED</p>
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="skew-accent bg-[#f5d000] text-[#0c0e12] font-display text-sm uppercase py-3 cursor-pointer"
          >
            <span className="unskew-text inline-flex items-center justify-center gap-2">
              <Play className="w-4 h-4 fill-current" /> Resume
            </span>
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="skew-accent bg-[#1c2330] hover:bg-[#263042] text-white font-display text-sm uppercase py-2.5 border border-white/15 cursor-pointer"
          >
            <span className="unskew-text inline-flex items-center justify-center gap-2">
              <RotateCcw className="w-4 h-4" /> Restart Event
            </span>
          </button>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onGarage}
              className="skew-accent bg-[#151a24] hover:bg-[#1e2636] text-white font-display text-xs uppercase py-2.5 border border-white/15 cursor-pointer"
            >
              <span className="unskew-text inline-flex items-center justify-center gap-1.5">
                <Wrench className="w-3.5 h-3.5 text-[#f5d000]" /> Garage
              </span>
            </button>
            <button
              type="button"
              onClick={onMap}
              className="skew-accent bg-[#151a24] hover:bg-[#1e2636] text-white font-display text-xs uppercase py-2.5 border border-white/15 cursor-pointer"
            >
              <span className="unskew-text inline-flex items-center justify-center gap-1.5">
                <Map className="w-3.5 h-3.5 text-[#00f0ff]" /> City Map
              </span>
            </button>
          </div>
          {(onEnterPhotoMode || onEnterReplay) && (
            <div className="grid grid-cols-2 gap-2.5">
              {onEnterPhotoMode && (
                <button
                  type="button"
                  data-testid="open-photo-mode"
                  onClick={onEnterPhotoMode}
                  className="bg-[#151a24] hover:bg-[#1e2636] text-white font-display text-[11px] uppercase py-2 border border-[#00f0ff]/45 cursor-pointer inline-flex items-center justify-center gap-1.5"
                >
                  <Camera className="w-3.5 h-3.5 text-[#00f0ff]" /> Photo Mode
                </button>
              )}
              {onEnterReplay && (
                <button
                  type="button"
                  data-testid="open-replay"
                  disabled={!replayAvailable}
                  onClick={onEnterReplay}
                  className={`font-display text-[11px] uppercase py-2 border inline-flex items-center justify-center gap-1.5 ${
                    replayAvailable
                      ? 'bg-[#151a24] hover:bg-[#1e2636] text-white border-[#f5d000]/45 cursor-pointer'
                      : 'bg-[#151a24]/50 text-slate-500 border-white/10 cursor-not-allowed'
                  }`}
                >
                  <Play className="w-3.5 h-3.5 text-[#f5d000]" /> Action Replay
                </button>
              )}
            </div>
          )}
          {(onCapturePhoto || onToggleRecord) && (
            <div className="grid grid-cols-2 gap-2.5">
              {onCapturePhoto && (
                <button
                  type="button"
                  onClick={() => {
                    const ok = onCapturePhoto();
                    setPhotoMsg(ok ? 'Saved PNG snapshot!' : 'Snapshot unavailable');
                  }}
                  className="bg-[#151a24] hover:bg-[#1e2636] text-white font-display text-[11px] uppercase py-2 border border-white/15 cursor-pointer inline-flex items-center justify-center gap-1.5"
                >
                  <Camera className="w-3.5 h-3.5 text-[#10b981]" /> Photo PNG
                </button>
              )}
              {onToggleRecord && (
                <button
                  type="button"
                  disabled={!recordingSupported && !isRecording}
                  onClick={onToggleRecord}
                  className={`font-display text-[11px] uppercase py-2 border inline-flex items-center justify-center gap-1.5 ${
                    isRecording
                      ? 'bg-[#ff1f5a] text-white border-[#ff1f5a] cursor-pointer'
                      : recordingSupported
                        ? 'bg-[#151a24] hover:bg-[#1e2636] text-white border-white/15 cursor-pointer'
                        : 'bg-[#151a24]/50 text-slate-400 border-white/10 cursor-not-allowed'
                  }`}
                >
                  {isRecording ? (
                    <>
                      <Square className="w-3 h-3 fill-current" /> Save WebM
                    </>
                  ) : (
                    <>
                      <Video className="w-3.5 h-3.5 text-[#ff5f00]" /> Record Clip
                    </>
                  )}
                </button>
              )}
            </div>
          )}
          {photoMsg && <p className="text-[11px] font-telemetry text-[#10b981] text-center">{photoMsg}</p>}
          <button
            type="button"
            onClick={onTitle}
            className="mt-1 text-xs font-telemetry uppercase text-slate-400 hover:text-white py-2 cursor-pointer inline-flex items-center justify-center gap-1.5"
          >
            <Home className="w-3.5 h-3.5" /> Return to Title
          </button>
        </div>
      </div>
    </div>
  );
}

interface ResultModalProps {
  summary: ModeResultSummary;
  onPlayAgain: () => void;
  onFreeRoam: () => void;
  onGarage: () => void;
  onMap: () => void;
}

export function ResultModal({ summary, onPlayAgain, onFreeRoam, onGarage, onMap }: ResultModalProps) {
  const [ghostCopied, setGhostCopied] = useState('');

  const handleCopyGhost = (asUrl: boolean) => {
    if (!summary.lastGhostCode) return;
    const text = asUrl
      ? `${window.location.origin}${window.location.pathname}#ghost=${encodeURIComponent(summary.lastGhostCode)}`
      : summary.lastGhostCode;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => setGhostCopied(asUrl ? 'Copied #ghost= URL!' : 'Copied G1: code!'))
        .catch(() => setGhostCopied('Clipboard blocked — copy manually'));
    } else {
      setGhostCopied(asUrl ? 'Hash ready in URL bar' : 'Ready to share');
    }
    if (asUrl) {
      window.location.hash = `ghost=${encodeURIComponent(summary.lastGhostCode)}`;
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/72 p-4">
      <div className="hud-panel w-full max-w-md max-h-[90vh] overflow-y-auto sl-scroll p-6">
        <div className="flex items-center gap-3 mb-2">
          {summary.won ? (
            <Trophy className="w-8 h-8 text-[#f5d000]" />
          ) : (
            <AlertTriangle className="w-8 h-8 text-[#ff1f5a]" />
          )}
          <div>
            <h2
              className={`font-display text-3xl italic uppercase leading-none ${
                summary.won ? 'text-[#f5d000]' : 'text-[#ff1f5a]'
              }`}
            >
              {summary.won ? 'Victory' : summary.title === 'BUSTED' ? 'Busted' : 'Event Over'}
            </h2>
            <p className="text-xs font-telemetry text-slate-300 mt-1">{summary.title}</p>
          </div>
        </div>

        <p className="text-sm text-slate-200 mb-3">{summary.reason}</p>
        {summary.photoFinish && summary.photoFinishMarginSec !== undefined && (
          <div className="mb-3 px-2.5 py-1 bg-[#f5d000]/15 border border-[#f5d000]/50 text-[11px] font-telemetry text-[#f5d000] uppercase">
            Photo Finish Margin · {summary.photoFinishMarginSec.toFixed(2)}s
          </div>
        )}
        {summary.sideBetOutcome && (
          <p className="text-xs font-telemetry text-[#00f0ff] mb-3">{summary.sideBetOutcome}</p>
        )}
        {summary.copRankXpEarned !== undefined && summary.copRankXpEarned > 0 && (
          <p className="text-xs font-telemetry text-[#38bdf8] mb-3">
            +{summary.copRankXpEarned} Cop Rank XP Earned
          </p>
        )}

        <div className="grid grid-cols-3 gap-2.5 mb-4 text-center font-telemetry">
          <div className="bg-black/45 p-3 border border-white/10">
            <div className="text-[10px] text-slate-400">CASH</div>
            <div className="text-lg font-bold text-[#10b981]">
              +${summary.cashEarned.toLocaleString()}
            </div>
          </div>
          <div className="bg-black/45 p-3 border border-white/10">
            <div className="text-[10px] text-slate-400">TIME</div>
            <div className="text-lg font-bold text-white">{summary.timeSec.toFixed(1)}s</div>
          </div>
          <div className="bg-black/45 p-3 border border-white/10">
            <div className="text-[10px] text-slate-400">
              {summary.score !== undefined ? 'SCORE' : 'PASS XP'}
            </div>
            <div className="text-lg font-bold text-[#f5d000]">
              {summary.score !== undefined ? summary.score.toLocaleString() : `+${summary.xpEarned}`}
            </div>
          </div>
        </div>

        {summary.lastGhostCode && (
          <div className="mb-4 flex flex-col gap-1.5">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleCopyGhost(false)}
                className="py-1.5 bg-black/50 border border-[#00f0ff]/45 text-[#00f0ff] hover:bg-[#00f0ff] hover:text-[#0c0e12] text-[10px] font-display uppercase cursor-pointer"
              >
                Copy Ghost Code
              </button>
              <button
                type="button"
                onClick={() => handleCopyGhost(true)}
                className="py-1.5 bg-black/50 border border-[#f5d000]/45 text-[#f5d000] hover:bg-[#f5d000] hover:text-[#0c0e12] text-[10px] font-display uppercase cursor-pointer"
              >
                Share #ghost= URL
              </button>
            </div>
            {ghostCopied && (
              <div className="text-[10px] font-telemetry text-[#10b981] text-center">{ghostCopied}</div>
            )}
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            data-start="true"
            onClick={onPlayAgain}
            className="skew-accent bg-[#f5d000] text-[#0c0e12] font-display text-sm uppercase py-3 cursor-pointer"
          >
            <span className="unskew-text inline-flex items-center justify-center gap-2">
              <RotateCcw className="w-4 h-4" /> Play Again
            </span>
          </button>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={onFreeRoam}
              className="bg-[#1c2330] hover:bg-[#263042] text-white text-xs font-display uppercase py-2.5 cursor-pointer border border-white/10"
            >
              Roam
            </button>
            <button
              type="button"
              onClick={onGarage}
              className="bg-[#1c2330] hover:bg-[#263042] text-white text-xs font-display uppercase py-2.5 cursor-pointer border border-white/10"
            >
              Garage
            </button>
            <button
              type="button"
              onClick={onMap}
              className="bg-[#1c2330] hover:bg-[#263042] text-white text-xs font-display uppercase py-2.5 cursor-pointer border border-white/10"
            >
              Map
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
