'use client';

import React, { useRef, useState } from 'react';
import { Camera, Eye, EyeOff, RotateCcw, X } from 'lucide-react';
import { TimeOfDay, WeatherPreset } from '../core/types';

interface PhotoModeOverlayProps {
  fov: number;
  tiltDeg: number;
  exposureBias: number;
  vignette: boolean;
  letterbox: boolean;
  grid: boolean;
  headlights: boolean;
  timeOfDay: TimeOfDay;
  weather: WeatherPreset;
  onOrbit: (dx: number, dy: number) => void;
  onZoom: (delta: number) => void;
  onPatch: (patch: {
    fov?: number;
    tiltDeg?: number;
    exposureBias?: number;
    vignette?: boolean;
    letterbox?: boolean;
    grid?: boolean;
    headlights?: boolean;
  }) => void;
  onTimeOfDay: (tod: TimeOfDay) => void;
  onWeather: (weather: WeatherPreset) => void;
  onCapture: () => void;
  onExit: () => void;
}

export function PhotoModeOverlay({
  fov,
  tiltDeg,
  exposureBias,
  vignette,
  letterbox,
  grid,
  headlights,
  timeOfDay,
  weather,
  onOrbit,
  onZoom,
  onPatch,
  onTimeOfDay,
  onWeather,
  onCapture,
  onExit,
}: PhotoModeOverlayProps) {
  const [hideUi, setHideUi] = useState(false);
  const [capturedMsg, setCapturedMsg] = useState<string | null>(null);
  const dragRef = useRef<{ active: boolean; x: number; y: number }>({ active: false, x: 0, y: 0 });

  const handleCapture = () => {
    onCapture();
    setCapturedMsg('Saved PNG');
    window.setTimeout(() => setCapturedMsg(null), 1600);
  };

  return (
    <div
      className="fixed inset-0 z-40 select-none"
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button, input')) return;
        dragRef.current = { active: true, x: e.clientX, y: e.clientY };
      }}
      onPointerMove={(e) => {
        if (!dragRef.current.active) return;
        const dx = e.clientX - dragRef.current.x;
        const dy = e.clientY - dragRef.current.y;
        dragRef.current.x = e.clientX;
        dragRef.current.y = e.clientY;
        onOrbit(-dx * 0.008, dy * 0.006);
      }}
      onPointerUp={() => {
        dragRef.current.active = false;
      }}
      onPointerLeave={() => {
        dragRef.current.active = false;
      }}
      onWheel={(e) => {
        onZoom(e.deltaY * 0.008);
      }}
    >
      {/* Optional cinematic vignette & letterbox framing */}
      {vignette && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background: 'radial-gradient(ellipse at center, transparent 52%, rgba(0,0,0,0.58) 100%)',
          }}
        />
      )}
      {letterbox && (
        <>
          <div className="pointer-events-none fixed inset-x-0 top-0 h-14 bg-black" />
          <div className="pointer-events-none fixed inset-x-0 bottom-0 h-14 bg-black" />
        </>
      )}
      {grid && (
        <div className="pointer-events-none fixed inset-0">
          <div className="absolute inset-y-0 left-1/3 w-px bg-white/30" />
          <div className="absolute inset-y-0 left-2/3 w-px bg-white/30" />
          <div className="absolute inset-x-0 top-1/3 h-px bg-white/30" />
          <div className="absolute inset-x-0 top-2/3 h-px bg-white/30" />
        </div>
      )}

      {/* Top minimal bar */}
      <div className="pointer-events-auto fixed top-3 inset-x-3 flex items-center justify-between gap-2">
        <div className="hud-panel px-3 py-1.5 text-[11px] font-telemetry uppercase tracking-[0.18em] text-white">
          Photo Mode · Drag to Orbit · Scroll to Zoom
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setHideUi((v) => !v)}
            className="hud-panel px-2.5 py-1.5 text-[11px] font-telemetry uppercase text-white hover:border-[#00f0ff] flex items-center gap-1.5 cursor-pointer"
          >
            {hideUi ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            {hideUi ? 'Show Controls' : 'Hide UI'}
          </button>
          <button
            type="button"
            onClick={handleCapture}
            className="bg-[#f5d000] text-[#08090d] px-3 py-1.5 text-[11px] font-display uppercase tracking-wider flex items-center gap-1.5 hover:bg-[#ffe135] cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
            {capturedMsg ?? 'Capture PNG'}
          </button>
          <button
            type="button"
            aria-label="Exit Photo Mode"
            data-testid="exit-photo-mode"
            onClick={onExit}
            className="hud-panel p-1.5 text-white hover:border-[#ff1f5a] hover:text-[#ff1f5a] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Bottom photography controls */}
      {!hideUi && (
        <div className="pointer-events-auto fixed bottom-3 inset-x-3 mx-auto max-w-5xl hud-panel p-3 flex flex-wrap items-center justify-between gap-3 text-[10px] font-telemetry uppercase tracking-wider text-white">
          <label className="flex flex-col gap-1 min-w-[115px]">
            <span className="flex justify-between text-slate-300">
              <span>FOV</span>
              <span className="text-white">{Math.round(fov)}°</span>
            </span>
            <input
              type="range"
              min={24}
              max={90}
              step={1}
              value={fov}
              onChange={(e) => onPatch({ fov: Number(e.target.value) })}
              className="sl-slider cursor-pointer"
            />
          </label>
          <label className="flex flex-col gap-1 min-w-[115px]">
            <span className="flex justify-between text-slate-300">
              <span>Tilt</span>
              <span className="text-white">{tiltDeg.toFixed(0)}°</span>
            </span>
            <input
              type="range"
              min={-20}
              max={20}
              step={1}
              value={tiltDeg}
              onChange={(e) => onPatch({ tiltDeg: Number(e.target.value) })}
              className="sl-slider cursor-pointer"
            />
          </label>
          <label className="flex flex-col gap-1 min-w-[115px]">
            <span className="flex justify-between text-slate-300">
              <span>Exposure</span>
              <span className="text-white">{exposureBias >= 0 ? `+${exposureBias.toFixed(2)}` : exposureBias.toFixed(2)}</span>
            </span>
            <input
              type="range"
              min={-0.5}
              max={0.6}
              step={0.05}
              value={exposureBias}
              onChange={(e) => onPatch({ exposureBias: Number(e.target.value) })}
              className="sl-slider cursor-pointer"
            />
          </label>
          <div className="flex items-center gap-1">
            {([
              { id: 'day' as TimeOfDay, label: 'Day' },
              { id: 'sunset' as TimeOfDay, label: 'Sun' },
              { id: 'night' as TimeOfDay, label: 'Night' },
              { id: 'blackout' as TimeOfDay, label: 'Blk' },
            ]).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onTimeOfDay(t.id)}
                className={`px-2 py-1 border cursor-pointer ${
                  timeOfDay === t.id
                    ? 'bg-[#00f0ff] text-[#08090d] border-[#00f0ff] font-bold'
                    : 'border-white/20 text-slate-300 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            {([
              { id: 'clear' as WeatherPreset, label: 'Clr' },
              { id: 'overcast' as WeatherPreset, label: 'Cld' },
              { id: 'rain' as WeatherPreset, label: 'Rain' },
              { id: 'storm' as WeatherPreset, label: 'Stm' },
            ]).map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => onWeather(w.id)}
                className={`px-2 py-1 border cursor-pointer ${
                  weather === w.id
                    ? 'bg-[#f5d000] text-[#08090d] border-[#f5d000] font-bold'
                    : 'border-white/20 text-slate-300 hover:text-white'
                }`}
              >
                {w.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            {([
              { label: '24mm', fov: 68, tiltDeg: 0 },
              { label: '35mm', fov: 50, tiltDeg: 0 },
              { label: '85mm', fov: 28, tiltDeg: 0 },
              { label: 'Dutch', fov: 44, tiltDeg: -10 },
            ]).map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => onPatch({ fov: preset.fov, tiltDeg: preset.tiltDeg })}
                className={`px-1.5 py-1 border cursor-pointer ${
                  Math.abs(fov - preset.fov) < 2 && Math.abs(tiltDeg - preset.tiltDeg) < 2
                    ? 'border-[#00f0ff] text-[#00f0ff]'
                    : 'border-white/20 text-slate-300 hover:text-white'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onPatch({ vignette: !vignette })}
              className={`px-2 py-1 border cursor-pointer ${vignette ? 'border-[#00f0ff] text-[#00f0ff]' : 'border-white/20 text-slate-300'}`}
            >
              VIG
            </button>
            <button
              type="button"
              onClick={() => onPatch({ letterbox: !letterbox })}
              className={`px-2 py-1 border cursor-pointer ${letterbox ? 'border-[#00f0ff] text-[#00f0ff]' : 'border-white/20 text-slate-300'}`}
            >
              21:9
            </button>
            <button
              type="button"
              data-testid="photo-grid-toggle"
              onClick={() => onPatch({ grid: !grid })}
              className={`px-2 py-1 border cursor-pointer ${grid ? 'border-[#f5d000] text-[#f5d000]' : 'border-white/20 text-slate-300'}`}
            >
              GRID
            </button>
            <button
              type="button"
              onClick={() => onPatch({ headlights: !headlights })}
              className={`px-2 py-1 border cursor-pointer ${headlights ? 'border-[#f5d000] text-[#f5d000]' : 'border-white/20 text-slate-300'}`}
            >
              LIGHTS
            </button>
            <button
              type="button"
              aria-label="Reset photo lens"
              onClick={() => onPatch({ fov: 44, tiltDeg: 0, exposureBias: 0, vignette: true, letterbox: false, grid: false, headlights: true })}
              className="p-1 border border-white/20 text-slate-300 hover:text-white cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
