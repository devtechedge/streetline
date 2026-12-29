'use client';

import React, { useState } from 'react';
import { Play, Map, Wrench, ShieldAlert, Share2, Check } from 'lucide-react';
import { ThemeToggle } from './ThemeToggle';

interface TitleScreenProps {
  bankedCash: number;
  vehicleName: string;
  tier: string;
  pi: number;
  onFreeRoam: () => void;
  onPlayEvent: () => void;
  onGarage: () => void;
  onLockdown: () => void;
  onImportBuildCode?: (code: string) => boolean;
}

export function TitleScreen({
  bankedCash,
  vehicleName,
  tier,
  pi,
  onFreeRoam,
  onPlayEvent,
  onGarage,
  onLockdown,
  onImportBuildCode,
}: TitleScreenProps) {
  const [showBuildBox, setShowBuildBox] = useState(false);
  const [buildCode, setBuildCode] = useState('');
  const [buildMsg, setBuildMsg] = useState('');

  const handleApplyBuild = () => {
    if (!onImportBuildCode) return;
    const ok = onImportBuildCode(buildCode.trim());
    if (ok) {
      setBuildMsg('Build imported! Opening Garage...');
      setBuildCode('');
    } else {
      setBuildMsg('Invalid SL1 build code');
    }
  };

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-6 md:p-10 bg-gradient-to-r from-[#090b10]/85 via-[#090b10]/35 to-transparent">
      {/* Top quiet stats row + theme toggle */}
      <div className="flex items-center justify-between gap-2 text-xs font-telemetry tracking-wide text-slate-200 hud-text-stroke">
        <span className="truncate min-w-0">
          BAYSHORE · {vehicleName} · {tier} {pi}
        </span>
        <div className="flex items-center gap-2.5 pointer-events-auto shrink-0">
          <span className="text-[#f5d000] font-bold">${bankedCash.toLocaleString()}</span>
          <ThemeToggle />
        </div>
      </div>

      {/* Left-third negative space bespoke SVG title lockup & primary CTAs */}
      <div className="max-w-2xl pointer-events-auto my-auto">
        <svg
          viewBox="0 0 540 138"
          className="w-full max-w-[470px] mb-5 overflow-visible"
          role="img"
          aria-label="STREETLINE: OVERDRIVE"
        >
          <polygon points="0,12 522,0 506,84 8,96" fill="#0c0e12" fillOpacity="0.9" />
          <polygon points="10,98 486,87 478,128 2,138" fill="#f5d000" />
          <polygon points="494,86 520,85 512,126 486,127" fill="#00f0ff" />
          <text
            x="24"
            y="68"
            fill="#f4f6f8"
            fontFamily="ui-sans-serif, system-ui, Arial Black, sans-serif"
            fontWeight="900"
            fontSize="58"
            fontStyle="italic"
            letterSpacing="-1.5"
          >
            STREETLINE
          </text>
          <text
            x="24"
            y="121"
            fill="#0c0e12"
            fontFamily="ui-sans-serif, system-ui, Arial Black, sans-serif"
            fontWeight="900"
            fontSize="36"
            fontStyle="italic"
            letterSpacing="4"
          >
            OVERDRIVE
          </text>
        </svg>

        <div className="grid grid-cols-2 sm:flex sm:flex-nowrap items-center gap-3 mb-4">
          <button
            type="button"
            data-start="true"
            onClick={onFreeRoam}
            className="skew-accent bg-[#f5d000] hover:bg-[#ffe135] text-[#0c0e12] font-display text-base uppercase px-7 py-3.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
          >
            <span className="unskew-text inline-flex items-center gap-2">
              <Play className="w-4 h-4 fill-current" />
              Free Roam
            </span>
          </button>

          <button
            type="button"
            onClick={onPlayEvent}
            className="skew-accent bg-[#12161d] hover:bg-[#1c2330] border border-white/25 text-white font-display text-sm uppercase px-5 py-3.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
          >
            <span className="unskew-text inline-flex items-center gap-2">
              <Map className="w-4 h-4 text-[#00f0ff]" />
              Play Event
            </span>
          </button>

          <button
            type="button"
            onClick={onGarage}
            className="skew-accent bg-[#12161d] hover:bg-[#1c2330] border border-white/25 text-white font-display text-sm uppercase px-5 py-3.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
          >
            <span className="unskew-text inline-flex items-center gap-2">
              <Wrench className="w-4 h-4 text-[#f5d000]" />
              Garage
            </span>
          </button>

          <button
            type="button"
            onClick={onLockdown}
            className="skew-accent bg-[#ff1f5a] hover:bg-[#ff3b70] text-white font-display text-sm uppercase px-5 py-3.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
          >
            <span className="unskew-text inline-flex items-center gap-2">
              <ShieldAlert className="w-4 h-4" />
              Lockdown
            </span>
          </button>
        </div>

        {onImportBuildCode && (
          <div className="mt-2">
            {!showBuildBox ? (
              <button
                type="button"
                onClick={() => {
                  setShowBuildBox(true);
                  setBuildMsg('');
                }}
                className="inline-flex items-center gap-1.5 text-[11px] font-telemetry uppercase text-slate-200 hover:text-[#f5d000] hud-text-stroke cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5 text-[#00f0ff]" /> Paste Build Code
              </button>
            ) : (
              <div className="hud-panel max-w-md p-2.5 flex flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="Paste SL1:... build code"
                    aria-label="Build code"
                    value={buildCode}
                    onChange={(e) => setBuildCode(e.target.value)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') handleApplyBuild();
                      if (e.key === 'Escape') setShowBuildBox(false);
                    }}
                    className="flex-1 min-w-0 bg-black/60 border border-white/20 px-2.5 py-1.5 text-[11px] font-telemetry text-white"
                  />
                  <button
                    type="button"
                    onClick={handleApplyBuild}
                    className="px-3 py-1.5 bg-[#10b981] text-[#0c0e12] text-[11px] font-display uppercase inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Check className="w-3.5 h-3.5" /> Apply
                  </button>
                </div>
                {buildMsg && <div className="text-[11px] font-telemetry text-[#f5d000]">{buildMsg}</div>}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Flat borderless inline control hint */}
      <div className="text-[11px] font-telemetry text-slate-300/90 tracking-wide hud-text-stroke">
        WASD Drive · Space Handbrake · Shift Nitrous · E Burst · 1/2/3 Pursuit Tech · C Camera · M Map · Esc Pause
      </div>
    </div>
  );
}
