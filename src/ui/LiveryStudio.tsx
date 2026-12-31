import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react';
import { VehicleCustomization, WrapLayer } from '../core/types';

interface LiveryStudioProps {
  customization: VehicleCustomization;
  onChange: (next: VehicleCustomization) => void;
}

const SHAPES: Array<WrapLayer['shape']> = [
  'stripe', 'chevron', 'bolt', 'block', 'circle', 'slash', 'checkers', 'number', 'star', 'wing',
];
const FINISHES: Array<'gloss' | 'matte' | 'chrome'> = ['gloss', 'matte', 'chrome'];
const COLORS = ['#f5d000', '#00f0ff', '#ff2e93', '#ffffff', '#111827', '#ef4444', '#10b981', '#a855f7'];

export const LiveryStudio: React.FC<LiveryStudioProps> = ({ customization, onChange }) => {
  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const wraps = customization.wraps;
  const active = wraps[selectedIdx] ?? wraps[0] ?? null;

  const setWraps = (next: WrapLayer[]) => {
    onChange({ ...customization, wraps: next.slice(0, 12) });
  };

  const addLayer = () => {
    if (wraps.length >= 12) return;
    const layer: WrapLayer = {
      id: `l_${Date.now().toString(36)}`,
      shape: 'stripe',
      x: 0.5,
      y: 0.5,
      scale: 0.85,
      rotation: 0,
      color: COLORS[wraps.length % COLORS.length],
      opacity: 0.92,
      finish: 'gloss',
      mirror: false,
    };
    const next = [...wraps, layer];
    setWraps(next);
    setSelectedIdx(next.length - 1);
  };

  const updateActive = (patch: Partial<WrapLayer>) => {
    if (!active) return;
    const next = wraps.map((w, i) => (i === selectedIdx ? { ...w, ...patch } : w));
    setWraps(next);
  };

  const duplicateActive = () => {
    if (!active || wraps.length >= 12) return;
    const copy: WrapLayer = { ...active, id: `l_${Date.now().toString(36)}`, x: Math.min(0.95, active.x + 0.05) };
    const next = [...wraps, copy];
    setWraps(next);
    setSelectedIdx(next.length - 1);
  };

  const removeActive = () => {
    if (!active) return;
    const next = wraps.filter((_, i) => i !== selectedIdx);
    setWraps(next);
    setSelectedIdx(Math.max(0, selectedIdx - 1));
  };

  const moveLayer = (dir: -1 | 1) => {
    const target = selectedIdx + dir;
    if (target < 0 || target >= wraps.length) return;
    const next = [...wraps];
    const tmp = next[selectedIdx];
    next[selectedIdx] = next[target];
    next[target] = tmp;
    setWraps(next);
    setSelectedIdx(target);
  };

  return (
    <div className="space-y-3 text-[11px] font-telemetry" data-testid="livery-studio">
      <div className="flex items-center justify-between">
        <span className="font-display italic text-xs text-white uppercase">Vinyl Wrap Layers ({wraps.length}/12)</span>
        <button
          type="button"
          data-testid="livery-add-layer"
          onClick={addLayer}
          disabled={wraps.length >= 12}
          className="flex items-center gap-1 px-2.5 py-1 bg-[#f5d000] text-black font-bold uppercase text-[10px] disabled:opacity-40 cursor-pointer"
        >
          <Plus className="w-3 h-3" /> Add Layer
        </button>
      </div>

      {/* Layer Stack */}
      <div className="max-h-36 overflow-y-auto space-y-1 bg-black/45 border border-white/10 p-1.5">
        {wraps.length === 0 && (
          <div className="text-center text-slate-500 py-4">No decal layers yet. Add one to paint custom graphics!</div>
        )}
        {wraps.map((w, i) => (
          <button
            key={w.id}
            type="button"
            onClick={() => setSelectedIdx(i)}
            className={`w-full flex items-center justify-between px-2 py-1 border text-left cursor-pointer ${
              i === selectedIdx ? 'bg-white/15 border-[#00f0ff] text-white' : 'bg-white/5 border-white/5 text-slate-300'
            }`}
          >
            <span className="flex items-center gap-2 uppercase">
              <span className="w-3 h-3 inline-block border border-white/30" style={{ backgroundColor: w.color }} />
              {i + 1}. {w.shape} {w.mirror ? '· MIR' : ''}
            </span>
            <span className="text-[9px] text-slate-400 uppercase">{w.finish ?? 'gloss'}</span>
          </button>
        ))}
      </div>

      {active && (
        <div className="space-y-2.5 bg-black/40 border border-white/10 p-3">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase text-[#00f0ff]">Edit Layer {selectedIdx + 1}</span>
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => moveLayer(-1)} className="p-1 border border-white/15 hover:bg-white/10 cursor-pointer" aria-label="Move layer up"><ArrowUp className="w-3 h-3" /></button>
              <button type="button" onClick={() => moveLayer(1)} className="p-1 border border-white/15 hover:bg-white/10 cursor-pointer" aria-label="Move layer down"><ArrowDown className="w-3 h-3" /></button>
              <button type="button" onClick={duplicateActive} className="p-1 border border-white/15 hover:bg-white/10 cursor-pointer" aria-label="Duplicate layer"><Copy className="w-3 h-3" /></button>
              <button type="button" onClick={removeActive} className="p-1 border border-[#ff2e93]/50 text-[#ff2e93] hover:bg-[#ff2e93]/20 cursor-pointer" aria-label="Delete layer"><Trash2 className="w-3 h-3" /></button>
            </div>
          </div>

          <div className="grid grid-cols-5 gap-1">
            {SHAPES.map((sh) => (
              <button
                key={sh}
                type="button"
                onClick={() => updateActive({ shape: sh })}
                className={`py-1 border text-[9px] uppercase cursor-pointer ${
                  active.shape === sh ? 'bg-[#00f0ff] text-black border-[#00f0ff] font-bold' : 'bg-white/5 border-white/10 text-slate-300'
                }`}
              >
                {sh}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => updateActive({ color: c })}
                className={`w-5 h-5 border cursor-pointer ${active.color === c ? 'border-white scale-110' : 'border-white/25'}`}
                style={{ backgroundColor: c }}
                aria-label={`Color ${c}`}
              />
            ))}
            <div className="ml-auto flex items-center gap-1">
              {FINISHES.map((fn) => (
                <button
                  key={fn}
                  type="button"
                  onClick={() => updateActive({ finish: fn })}
                  className={`px-1.5 py-0.5 border text-[9px] uppercase cursor-pointer ${
                    (active.finish ?? 'gloss') === fn ? 'bg-[#f5d000] text-black border-[#f5d000] font-bold' : 'bg-white/5 border-white/15 text-slate-300'
                  }`}
                >
                  {fn}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
            <label className="text-[10px] text-slate-300">
              X Pos ({Math.round(active.x * 100)}%)
              <input type="range" min={0} max={1} step={0.02} value={active.x} onChange={(e) => updateActive({ x: Number(e.target.value) })} className="w-full accent-[#00f0ff]" />
            </label>
            <label className="text-[10px] text-slate-300">
              Y Pos ({Math.round(active.y * 100)}%)
              <input type="range" min={0} max={1} step={0.02} value={active.y} onChange={(e) => updateActive({ y: Number(e.target.value) })} className="w-full accent-[#00f0ff]" />
            </label>
            <label className="text-[10px] text-slate-300">
              Scale ({active.scale.toFixed(2)})
              <input type="range" min={0.15} max={2.0} step={0.05} value={active.scale} onChange={(e) => updateActive({ scale: Number(e.target.value) })} className="w-full accent-[#f5d000]" />
            </label>
            <label className="text-[10px] text-slate-300">
              Angle ({Math.round(active.rotation)}°)
              <input type="range" min={-180} max={180} step={5} value={active.rotation} onChange={(e) => updateActive({ rotation: Number(e.target.value) })} className="w-full accent-[#f5d000]" />
            </label>
            <label className="text-[10px] text-slate-300">
              Opacity ({Math.round(active.opacity * 100)}%)
              <input type="range" min={0.1} max={1} step={0.05} value={active.opacity} onChange={(e) => updateActive({ opacity: Number(e.target.value) })} className="w-full accent-[#ff2e93]" />
            </label>
            <div className="flex items-end">
              <button
                type="button"
                onClick={() => updateActive({ mirror: !active.mirror })}
                className={`w-full py-1 border text-[10px] uppercase cursor-pointer ${
                  active.mirror ? 'bg-[#ff2e93] text-white border-[#ff2e93] font-bold' : 'bg-white/5 border-white/15 text-slate-300'
                }`}
              >
                Mirror: {active.mirror ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
