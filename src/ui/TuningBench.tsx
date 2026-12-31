import React, { useMemo } from 'react';
import { AssistPreset, VehicleCustomization, VehicleSpec, VehicleTuning } from '../core/types';
import { computeEffectiveStats } from '../core/customize';
import { createDefaultTuning, sanitizeTuning, simulateDynoMetrics } from '../core/vehicleDynamics';

interface TuningBenchProps {
  spec: VehicleSpec;
  customization: VehicleCustomization;
  onChange: (next: VehicleCustomization) => void;
}

const ASSISTS: Array<{ id: AssistPreset; label: string; desc: string }> = [
  { id: 'full', label: 'FULL', desc: 'ABS + TCS + ESC stability' },
  { id: 'sport', label: 'SPORT', desc: 'Balanced slip & quick recovery' },
  { id: 'off', label: 'OFF', desc: 'Raw tail-happy drift control' },
];

export const TuningBench: React.FC<TuningBenchProps> = ({ spec, customization, onChange }) => {
  const tuning: VehicleTuning = sanitizeTuning(customization.tuning ?? createDefaultTuning(spec), spec);

  const metrics = useMemo(() => {
    const stats = computeEffectiveStats(spec, customization);
    return simulateDynoMetrics(spec, stats, tuning, customization.upgrades.turbo);
  }, [spec, customization, tuning]);

  const updateTuning = (patch: Partial<VehicleTuning>) => {
    onChange({
      ...customization,
      tuning: { ...tuning, ...patch },
    });
  };

  const updateGear = (idx: number, val: number) => {
    const nextRatios = [...tuning.gearRatios] as [number, number, number, number, number, number];
    nextRatios[idx] = val;
    updateTuning({ gearRatios: nextRatios });
  };

  // Build normalized SVG polyline paths for HP & Torque dyno curves
  const maxHp = Math.max(100, ...metrics.powerCurve.map((p) => p.hp));
  const maxTq = Math.max(100, ...metrics.powerCurve.map((p) => p.torque));
  const maxVal = Math.max(maxHp, maxTq);
  const w = 280;
  const h = 88;
  const hpPath = metrics.powerCurve
    .map((p, i) => `${(i / (metrics.powerCurve.length - 1)) * w},${h - (p.hp / maxVal) * (h - 10) - 4}`)
    .join(' ');
  const tqPath = metrics.powerCurve
    .map((p, i) => `${(i / (metrics.powerCurve.length - 1)) * w},${h - (p.torque / maxVal) * (h - 10) - 4}`)
    .join(' ');

  return (
    <div className="space-y-3 text-[11px] font-telemetry" data-testid="tuning-bench">
      {/* Live Computed Dyno & Telemetry Readout */}
      <div className="bg-black/55 border border-white/10 p-3">
        <div className="flex items-center justify-between mb-2">
          <span className="font-display italic text-xs tracking-wide text-white uppercase">Live Dyno & Sim</span>
          <button
            type="button"
            onClick={() => updateTuning(createDefaultTuning(spec))}
            className="text-[10px] text-slate-400 hover:text-white underline cursor-pointer"
          >
            Reset Defaults
          </button>
        </div>
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-22 bg-slate-950/80 border border-white/5 mb-2">
          <line x1="0" y1={h * 0.5} x2={w} y2={h * 0.5} stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
          <polyline fill="none" stroke="#00f0ff" strokeWidth="2.2" points={hpPath} />
          <polyline fill="none" stroke="#ff2e93" strokeWidth="1.8" strokeDasharray="4 2" points={tqPath} />
        </svg>
        <div className="grid grid-cols-4 gap-1.5 text-center">
          <div className="bg-white/5 py-1.5 border border-white/5">
            <div className="text-[9px] text-slate-400">0–60 MPH</div>
            <div className="text-xs font-bold text-[#f5d000]">{metrics.zeroToSixtySec.toFixed(2)}s</div>
          </div>
          <div className="bg-white/5 py-1.5 border border-white/5">
            <div className="text-[9px] text-slate-400">1/4 MILE</div>
            <div className="text-xs font-bold text-[#00f0ff]">{metrics.quarterMileSec.toFixed(2)}s</div>
          </div>
          <div className="bg-white/5 py-1.5 border border-white/5">
            <div className="text-[9px] text-slate-400">TOP SPD</div>
            <div className="text-xs font-bold text-white">{metrics.topSpeedMph}</div>
          </div>
          <div className="bg-white/5 py-1.5 border border-white/5">
            <div className="text-[9px] text-slate-400">SKIDPAD</div>
            <div className="text-xs font-bold text-[#10b981]">{metrics.skidpadG.toFixed(2)}G</div>
          </div>
        </div>
        <div className="flex items-center justify-between text-[10px] text-slate-400 mt-2">
          <span className="text-[#00f0ff]">PEAK {metrics.peakHp} HP</span>
          <span className="text-[#ff2e93]">{metrics.peakTorqueNm} NM</span>
        </div>
      </div>

      {/* Driver Assist Profile (ABS / TCS / ESC) */}
      <div>
        <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1.5">Electronic Assists (ABS / TCS / ESC)</div>
        <div className="grid grid-cols-3 gap-1.5">
          {ASSISTS.map((a) => (
            <button
              key={a.id}
              type="button"
              data-testid={`assist-${a.id}`}
              onClick={() => updateTuning({ assistPreset: a.id })}
              className={`px-2 py-1.5 border text-left cursor-pointer transition-colors ${
                tuning.assistPreset === a.id
                  ? 'bg-[#00f0ff] text-black border-[#00f0ff] font-bold'
                  : 'bg-white/5 text-slate-200 border-white/10 hover:border-white/30'
              }`}
            >
              <div className="text-[11px]">{a.label}</div>
              <div className={`text-[9px] ${tuning.assistPreset === a.id ? 'text-black/75' : 'text-slate-400'}`}>{a.desc}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Suspension, Aero & Diff Sliders */}
      <div className="space-y-2 bg-black/35 border border-white/10 p-3">
        {[
          { label: 'Final Drive Ratio', val: tuning.finalDrive, min: 0.8, max: 1.25, step: 0.01, key: 'finalDrive' as const, fmt: (n: number) => `${n.toFixed(2)}x` },
          { label: 'Spring Stiffness', val: tuning.springStiffness, min: 0.7, max: 1.4, step: 0.02, key: 'springStiffness' as const, fmt: (n: number) => `${Math.round(n * 100)}%` },
          { label: 'Damper Rebound', val: tuning.damperRebound, min: 0.7, max: 1.4, step: 0.02, key: 'damperRebound' as const, fmt: (n: number) => `${Math.round(n * 100)}%` },
          { label: 'Brake Bias (Front)', val: tuning.brakeBiasFront, min: 0.45, max: 0.78, step: 0.01, key: 'brakeBiasFront' as const, fmt: (n: number) => `${Math.round(n * 100)}% F` },
          { label: 'LSD Diff Lock', val: tuning.lsdLock, min: 0, max: 1, step: 0.02, key: 'lsdLock' as const, fmt: (n: number) => `${Math.round(n * 100)}%` },
          { label: 'Rear Wing Downforce', val: tuning.wingAngle, min: 0, max: 1, step: 0.02, key: 'wingAngle' as const, fmt: (n: number) => `${Math.round(n * 100)}%` },
        ].map((s) => (
          <div key={s.key}>
            <div className="flex justify-between text-[10px] mb-0.5">
              <span className="text-slate-300 uppercase">{s.label}</span>
              <span className="text-[#00f0ff] font-bold">{s.fmt(s.val)}</span>
            </div>
            <input
              type="range"
              min={s.min}
              max={s.max}
              step={s.step}
              value={s.val}
              data-testid={`tune-${s.key}`}
              onChange={(e) => updateTuning({ [s.key]: Number(e.target.value) })}
              className="w-full accent-[#00f0ff] cursor-pointer"
            />
          </div>
        ))}
      </div>

      {/* Individual 6-Speed Gear Ratios */}
      <div className="bg-black/35 border border-white/10 p-3">
        <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-2">Individual Gear Ratios (1–6)</div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-2">
          {tuning.gearRatios.map((gr, idx) => (
            <div key={idx}>
              <div className="flex justify-between text-[10px]">
                <span className="text-slate-300">G{idx + 1}</span>
                <span className="text-[#f5d000]">{gr.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.72}
                max={1.38}
                step={0.02}
                value={gr}
                onChange={(e) => updateGear(idx, Number(e.target.value))}
                className="w-full accent-[#f5d000] cursor-pointer"
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
