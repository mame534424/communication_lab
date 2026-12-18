import { useEffect, useMemo, useState } from 'react';
import type { Data } from 'plotly.js';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Info,
  Maximize2,
  Radio,
  Sliders,
  Volume2,
} from 'lucide-react';
import { ControlSlider } from '../ControlSlider';
import { PlotlyChart } from '../PlotlyChart';
import { Fm3DViewport } from './Fm3DViewport';
import {
  getFmDetectorDisplayLabel,
  getFmDetectorShortLabel,
  getFmStageInfo,
  type FmNodeId,
} from './fmStageMetadata';
import { SIGNAL_COLORS } from '../../dsp/signalColors';
import type { FmAudioPlaybackResult, FmParams, FmSimulationResult } from '../../dsp/fm';
import type { SpectrumResult } from '../../dsp/types';

export interface Fm3DReceiverPanelProps {
  params: FmParams;
  onParamChange: <K extends keyof FmParams>(key: K, value: FmParams[K]) => void;
  result: FmSimulationResult;
  inputSource: 'math' | 'audio' | 'video';
  audioPlaybackResult?: FmAudioPlaybackResult | null;
  onNavigateTab?: (tab: 'tx' | 'performance') => void;
}

const FM_STAGE_IDS: FmNodeId[] = [1, 2, 3, 4];

function decimateIndices(length: number, maxPoints = 1200): number[] {
  if (length <= maxPoints) {
    const idx = new Array<number>(length);
    for (let i = 0; i < length; i++) idx[i] = i;
    return idx;
  }
  const step = (length - 1) / (maxPoints - 1);
  const idx = new Array<number>(maxPoints);
  for (let i = 0; i < maxPoints; i++) idx[i] = Math.round(i * step);
  return idx;
}

function sliceSpectrum(
  spec: SpectrumResult | undefined,
  fMin: number,
  fMax: number,
  maxPoints = 1100
): { f: number[]; a: number[] } {
  if (!spec) return { f: [], a: [] };
  const f: number[] = [];
  const a: number[] = [];
  const N = Math.min(spec.freqsSingle.length, spec.ampSingle.length);
  const stride = N > maxPoints ? Math.ceil(N / maxPoints) : 1;
  for (let i = 0; i < N; i += stride) {
    const fv = spec.freqsSingle[i];
    if (fv >= fMin && fv <= fMax) {
      f.push(fv);
      a.push(spec.ampSingle[i]);
    }
  }
  return { f, a };
}

export function Fm3DReceiverPanel({
  params,
  onParamChange,
  result,
  inputSource,
  audioPlaybackResult = null,
  onNavigateTab,
}: Fm3DReceiverPanelProps) {
  const [selectedStage, setSelectedStage] = useState<FmNodeId>(3);
  const [isInspecting, setIsInspecting] = useState(false);

  const m = result.metrics;
  const fc = m.carrierFrequencyHz;
  const det = params.activeDetector;
  const activeComp =
    result.detectorComparison.find((d) => d.detector === det) ?? result.detectorComparison[0];

  useEffect(() => {
    if (!isInspecting) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsInspecting(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isInspecting]);

  const handleSelectNode = (nodeId: FmNodeId, inspect: boolean) => {
    setSelectedStage(nodeId);
    setIsInspecting(inspect);
  };

  const stageInfo = useMemo(
    () => getFmStageInfo(selectedStage, params, result, inputSource),
    [selectedStage, params, result, inputSource]
  );

  const totalMs = (result.t[result.t.length - 1] ?? 0.04) * 1000;
  const carrierZoomMs = Math.min(totalMs, Math.max(2.5, (14 / Math.max(100, fc)) * 1000));

  const primaryPlot = useMemo<{ title: string; data: Data[]; zoomMs?: number; yTitle: string }>(() => {
    const idxs = decimateIndices(result.t.length, 1200);
    const xMs = idxs.map((i) => result.t[i] * 1000);

    if (selectedStage === 1) {
      return {
        title: 'Stage 1 Time-Domain: Received FM Signal r(t) vs Transmitted s_FM(t)',
        zoomMs: Math.min(totalMs, Math.max(8, carrierZoomMs * 2)),
        yTitle: 'Amplitude (V)',
        data: [
          {
            x: xMs,
            y: idxs.map((i) => result.fmSignal[i]),
            type: 'scatter',
            mode: 'lines',
            name: 'Transmitted FM s(t)',
            line: { color: '#94a3b8', width: 1.4, dash: 'dot' },
          },
          {
            x: xMs,
            y: idxs.map((i) => result.received[i]),
            type: 'scatter',
            mode: 'lines',
            name: 'Received FM r(t)',
            line: { color: '#0284c7', width: 1.9 },
          },
        ],
      };
    }

    if (selectedStage === 2) {
      return {
        title: `Stage 2 Time-Domain: Raw r(t) vs ${params.limiterEnabled ? 'Amplitude-Limited r_lim(t)' : 'Limiter Bypassed'}`,
        zoomMs: Math.min(totalMs, Math.max(8, carrierZoomMs * 2)),
        yTitle: 'Amplitude (V)',
        data: [
          {
            x: xMs,
            y: idxs.map((i) => result.received[i]),
            type: 'scatter',
            mode: 'lines',
            name: 'Pre-Limiter r(t)',
            line: { color: '#94a3b8', width: 1.4 },
          },
          {
            x: xMs,
            y: idxs.map((i) => result.limitedSignal[i]),
            type: 'scatter',
            mode: 'lines',
            name: params.limiterEnabled ? 'Limited r_lim(t)' : 'Bypassed Output',
            line: { color: params.limiterEnabled ? '#2563eb' : '#d97706', width: 1.9 },
          },
        ],
      };
    }

    if (selectedStage === 3) {
      if (det === 'slope') {
        return {
          title: 'Stage 3 (Slope Detector): FM-to-AM Skirt Envelope & Slope Output',
          yTitle: 'Amplitude (V)',
          data: [
            {
              x: xMs,
              y: idxs.map((i) => result.slopeFmToAm[i]),
              type: 'scatter',
              mode: 'lines',
              name: 'FM-to-AM Tank Signal',
              line: { color: '#94a3b8', width: 1.4 },
            },
            {
              x: xMs,
              y: idxs.map((i) => result.recoveredSlope[i]),
              type: 'scatter',
              mode: 'lines',
              name: 'Slope Recovered m̂(t)',
              line: { color: '#d97706', width: 2.1 },
            },
          ],
        };
      }
      if (det === 'balanced') {
        return {
          title: 'Stage 3 (Balanced Discriminator): Upper vs Lower Tank Envelopes & Difference',
          yTitle: 'Branch Amplitude (V)',
          data: [
            {
              x: xMs,
              y: idxs.map((i) => result.balancedUpperBranch[i]),
              type: 'scatter',
              mode: 'lines',
              name: 'Upper Tank Envelope',
              line: { color: '#0284c7', width: 1.5 },
            },
            {
              x: xMs,
              y: idxs.map((i) => result.balancedLowerBranch[i]),
              type: 'scatter',
              mode: 'lines',
              name: 'Lower Tank Envelope',
              line: { color: '#e11d48', width: 1.5 },
            },
            {
              x: xMs,
              y: idxs.map((i) => result.balancedCombined[i]),
              type: 'scatter',
              mode: 'lines',
              name: 'Differential S-Curve Out',
              line: { color: '#9333ea', width: 2.1 },
            },
          ],
        };
      }
      if (det === 'quadrature') {
        return {
          title: 'Stage 3 (Quadrature Detector): Limited FM vs 90°-Shifted Tank Signal',
          zoomMs: carrierZoomMs,
          yTitle: 'Amplitude (V)',
          data: [
            {
              x: xMs,
              y: idxs.map((i) => result.limitedSignal[i]),
              type: 'scatter',
              mode: 'lines',
              name: 'Limited FM r_lim(t)',
              line: { color: '#0284c7', width: 1.6 },
            },
            {
              x: xMs,
              y: idxs.map((i) => result.quadShiftedSignal[i]),
              type: 'scatter',
              mode: 'lines',
              name: '90° Quadrature Tank r_quad(t)',
              line: { color: '#0d9488', width: 2.0 },
            },
          ],
        };
      }
      // PLL internal Phase Detector + Tracking Error
      return {
        title: 'Stage 3 (PLL Internal): Phase Detector Output & VCO Phase Tracking Error',
        yTitle: 'PD (V) / Error (rad)',
        data: [
          {
            x: xMs,
            y: idxs.map((i) => result.pllPhaseDetectorOut[i]),
            type: 'scatter',
            mode: 'lines',
            name: 'Phase Detector Out e(t)',
            line: { color: '#d97706', width: 1.7 },
          },
          {
            x: xMs,
            y: idxs.map((i) => result.pllTrackingErrorRad[i]),
            type: 'scatter',
            mode: 'lines',
            name: 'VCO Tracking Error θ_err(t) [rad]',
            line: { color: '#0284c7', width: 1.9 },
          },
        ],
      };
    }

    // Stage 4: Recovered Message vs Original
    return {
      title: `Stage 4 Time-Domain: Original m(t) vs Recovered m̂(t) (${getFmDetectorShortLabel(det)})`,
      yTitle: 'Amplitude (V)',
      data: [
        {
          x: xMs,
          y: idxs.map((i) => result.message[i]),
          type: 'scatter',
          mode: 'lines',
          name: 'Original Message m(t)',
          line: { color: SIGNAL_COLORS.originalMessage, width: 1.9, dash: 'dash' },
        },
        {
          x: xMs,
          y: idxs.map((i) => result.recoveredMessage[i]),
          type: 'scatter',
          mode: 'lines',
          name: `Recovered (${getFmDetectorShortLabel(det)})`,
          line: { color: SIGNAL_COLORS.recoveredSignal, width: 2.2 },
        },
      ],
    };
  }, [selectedStage, result, det, params.limiterEnabled, totalMs, carrierZoomMs]);

  const secondaryPlot = useMemo<{
    title: string;
    data: Data[];
    xTitle: string;
    yTitle: string;
    xRange?: [number, number];
  }>(() => {
    const idxs = decimateIndices(result.t.length, 1200);
    const xMs = idxs.map((i) => result.t[i] * 1000);

    if (selectedStage === 1 || selectedStage === 2) {
      const span = Math.max(m.carsonBandwidthHz * 1.5, m.messageBandwidthHz * 4, 1200);
      const fMin = Math.max(0, fc - span);
      const fMax = Math.min(m.sampleRateHz * 0.48, fc + span);
      const sTx = sliceSpectrum(result.spectrumFm, fMin, fMax);
      const sRx = sliceSpectrum(result.spectrumReceived, fMin, fMax);
      return {
        title:
          selectedStage === 1
            ? `Stage 1 FM RF Spectrum (fc=${fc.toFixed(0)} Hz, Carson B_FM=${m.carsonBandwidthHz.toFixed(1)} Hz)`
            : 'Stage 2 Incoming Channel RF Spectrum vs Transmitted Bessel Envelope',
        xTitle: 'Frequency (Hz)',
        yTitle: 'Magnitude (V)',
        xRange: [fMin, fMax],
        data: [
          {
            x: sTx.f,
            y: sTx.a,
            type: 'scatter',
            mode: 'lines',
            name: 'Transmitted FM Spectrum',
            line: { color: '#94a3b8', width: 1.5, dash: 'dot' },
          },
          {
            x: sRx.f,
            y: sRx.a,
            type: 'scatter',
            mode: 'lines',
            name: 'Received FM Spectrum r(f)',
            line: { color: '#0284c7', width: 2.0 },
          },
        ],
      };
    }

    if (selectedStage === 3) {
      if (det === 'slope') {
        const fArr = Array.from(result.slopeFilterFreqs);
        return {
          title: 'Stage 3 Slope LC Tank Magnitude Skirt |H(f)| vs Instantaneous Frequency Range',
          xTitle: 'Frequency (Hz)',
          yTitle: '|H(f)| Magnitude',
          xRange: fArr.length > 1 ? [fArr[0], fArr[fArr.length - 1]] : undefined,
          data: [
            {
              x: fArr,
              y: Array.from(result.slopeFilterMag),
              type: 'scatter',
              mode: 'lines',
              name: 'LC Skirt Transfer |H(f)|',
              line: { color: '#d97706', width: 2.2 },
            },
          ],
        };
      }
      if (det === 'balanced') {
        return {
          title: 'Stage 3 Balanced Discriminator Output vs Original m(t)',
          xTitle: 'Time t (ms)',
          yTitle: 'Amplitude (V)',
          data: [
            {
              x: xMs,
              y: idxs.map((i) => result.message[i]),
              type: 'scatter',
              mode: 'lines',
              name: 'Original m(t)',
              line: { color: SIGNAL_COLORS.originalMessage, width: 1.8, dash: 'dash' },
            },
            {
              x: xMs,
              y: idxs.map((i) => result.recoveredBalanced[i]),
              type: 'scatter',
              mode: 'lines',
              name: 'Balanced Discriminator Out',
              line: { color: '#9333ea', width: 2.1 },
            },
          ],
        };
      }
      if (det === 'quadrature') {
        return {
          title: 'Stage 3 Quadrature Multiplier Output & LPF Baseband Recovery',
          xTitle: 'Time t (ms)',
          yTitle: 'Amplitude (V)',
          data: [
            {
              x: xMs,
              y: idxs.map((i) => result.quadMultiplierOut[i]),
              type: 'scatter',
              mode: 'lines',
              name: 'Coincidence Multiplier Out',
              line: { color: '#94a3b8', width: 1.4 },
            },
            {
              x: xMs,
              y: idxs.map((i) => result.quadLpfOut[i]),
              type: 'scatter',
              mode: 'lines',
              name: 'Quadrature LPF Out',
              line: { color: '#0d9488', width: 2.1 },
            },
            {
              x: xMs,
              y: idxs.map((i) => result.recoveredQuadrature[i]),
              type: 'scatter',
              mode: 'lines',
              name: 'Scaled Recovered Quadrature',
              line: { color: SIGNAL_COLORS.recoveredSignal, width: 1.9, dash: 'dot' },
            },
          ],
        };
      }
      // PLL Loop Filter Out vs True Instantaneous Deviation Δfi(t)
      return {
        title: 'Stage 3 (PLL Internal): Loop Filter Frequency Estimate vs True Δfi(t) = kf·m(t)',
        xTitle: 'Time t (ms)',
        yTitle: 'Frequency Deviation (Hz)',
        data: [
          {
            x: xMs,
            y: idxs.map((i) => result.freqDeviationHz[i]),
            type: 'scatter',
            mode: 'lines',
            name: 'True Deviation Δfi(t) (Hz)',
            line: { color: SIGNAL_COLORS.originalMessage, width: 1.9, dash: 'dash' },
          },
          {
            x: xMs,
            y: idxs.map((i) => result.pllLoopFilterOutHz[i]),
            type: 'scatter',
            mode: 'lines',
            name: 'PLL Loop Filter Out (Hz)',
            line: { color: '#10b981', width: 2.1 },
          },
        ],
      };
    }

    // Stage 4 Baseband Spectrum
    const fMax = Math.min(
      m.sampleRateHz * 0.48,
      Math.max(params.lpfCutoffHz * 1.6, m.messageBandwidthHz * 3.2, 600)
    );
    const sMsg = sliceSpectrum(result.spectrumMessage, 0, fMax);
    const sRec = sliceSpectrum(result.spectrumRecovered, 0, fMax);
    return {
      title: 'Stage 4 Baseband Spectrum: Original m(f) vs Recovered m̂(f)',
      xTitle: 'Frequency (Hz)',
      yTitle: 'Magnitude (V)',
      xRange: [0, fMax],
      data: [
        {
          x: sMsg.f,
          y: sMsg.a,
          type: 'scatter',
          mode: 'lines',
          name: 'Original m(f)',
          line: { color: SIGNAL_COLORS.originalMessage, width: 1.8, dash: 'dash' },
        },
        {
          x: sRec.f,
          y: sRec.a,
          type: 'scatter',
          mode: 'lines',
          name: `Recovered (${getFmDetectorShortLabel(det)})`,
          line: { color: SIGNAL_COLORS.recoveredSignal, width: 2.0 },
        },
      ],
    };
  }, [selectedStage, result, det, fc, m, params.lpfCutoffHz]);

  const renderStageControls = () => {
    switch (selectedStage) {
      case 1:
        return (
          <div className="space-y-3">
            <div className="rounded border border-slate-200 bg-white p-2.5 text-xs text-slate-600 space-y-1 font-mono text-[11px] tabular-nums">
              <div className="font-sans font-semibold text-slate-800">
                Received FM Passband Telemetry
              </div>
              <div>Peak Freq Dev Δf: ±{m.peakFrequencyDeviationHz.toFixed(1)} Hz</div>
              <div>Mod Index βf: {m.fmModulationIndex.toFixed(3)} · D = {m.deviationRatioD.toFixed(3)}</div>
              <div>Carson BW: {m.carsonBandwidthHz.toFixed(1)} Hz ({m.significantSidebandPairs} pairs)</div>
              <div>Channel SNR: {m.measuredChannelSnrDb.toFixed(1)} dB · P_rx: {m.receivedPowerW.toFixed(3)} W</div>
            </div>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('tx')}
                className="inline-flex items-center text-[11px] font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
              >
                Inspect FM Transmitter &amp; Bessel Spectrum Tab →
              </button>
            )}
          </div>
        );

      case 2:
        return (
          <div className="space-y-3">
            <label className="flex cursor-pointer items-center justify-between gap-2 rounded border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700">
              <span>Amplitude Limiter Active</span>
              <input
                type="checkbox"
                checked={params.limiterEnabled}
                onChange={(e) => onParamChange('limiterEnabled', e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-emerald-600"
              />
            </label>
            <div className="rounded border border-slate-200 bg-white p-2.5 text-xs text-slate-600 space-y-1 font-mono text-[11px] tabular-nums">
              <div>Pre-Limiter Env Var: {m.envelopeBeforeLimiterVarPct.toFixed(2)}%</div>
              <div>
                Post-Limiter Env Var:{' '}
                <strong className={params.limiterEnabled ? 'text-blue-700' : 'text-amber-700'}>
                  {m.envelopeAfterLimiterVarPct.toFixed(2)}%
                </strong>
              </div>
              <div>
                Status: {params.limiterEnabled ? 'Hard Limiting (Constant Envelope)' : 'Bypassed'}
              </div>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-500">
              Toggle the Amplitude Limiter under AWGN channel noise to watch the 3D signal path switch
              between hard envelope normalization and the amber bypass cable.
            </p>
          </div>
        );

      case 3:
        return (
          <div className="space-y-3">
            <div className="rounded border border-slate-200 bg-white p-2.5 text-xs text-slate-700 space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Active Detector (Controlled via Left Deck)
              </div>
              <div className="font-semibold text-emerald-800">
                {getFmDetectorDisplayLabel(det)}
              </div>
              <div className="font-mono text-[11px] text-slate-600 tabular-nums">
                ρ = {activeComp?.correlation.toFixed(4) ?? '—'} · Out SNR{' '}
                {activeComp ? activeComp.outputSnrDb.toFixed(2) : '—'} dB · THD{' '}
                {activeComp ? activeComp.thdPct.toFixed(2) : '—'}%
              </div>
            </div>

            {det === 'pll' && (
              <>
                <ControlSlider
                  label="PLL Loop Bandwidth"
                  value={params.pllBandwidthHz}
                  min={40}
                  max={inputSource === 'audio' ? 5000 : 600}
                  step={10}
                  unit="Hz"
                  decimals={0}
                  onChange={(v) => onParamChange('pllBandwidthHz', v)}
                />
                <ControlSlider
                  label="PLL Loop Gain"
                  value={params.pllLoopGain}
                  min={0.2}
                  max={4.0}
                  step={0.1}
                  unit="×"
                  decimals={1}
                  onChange={(v) => onParamChange('pllLoopGain', v)}
                />
                <ControlSlider
                  label="PLL Tracking Range"
                  value={params.pllTrackingRangeHz}
                  min={50}
                  max={inputSource === 'audio' ? 6000 : 800}
                  step={10}
                  unit="Hz"
                  decimals={0}
                  onChange={(v) => onParamChange('pllTrackingRangeHz', v)}
                />
              </>
            )}

            <ControlSlider
              label="Post-Detection LPF Cutoff"
              value={params.lpfCutoffHz}
              min={40}
              max={inputSource === 'audio' ? 4500 : 400}
              step={10}
              unit="Hz"
              decimals={0}
              onChange={(v) => onParamChange('lpfCutoffHz', v)}
            />
          </div>
        );

      case 4:
      default:
        return (
          <div className="space-y-3">
            <div className="rounded border border-slate-200 bg-white p-2.5 text-xs text-slate-600 space-y-1.5">
              <div className="font-semibold text-slate-800">
                Active Recovery Readout ({getFmDetectorShortLabel(det)})
              </div>
              <div className="font-mono text-[11px] tabular-nums">
                Correlation ρ = <strong className="text-emerald-700">{m.correlation.toFixed(4)}</strong>
              </div>
              <div className="font-mono text-[11px] tabular-nums">
                MSE = {m.mseV2.toExponential(2)} V² · RMSE = {m.rmseV.toFixed(4)} V
              </div>
              <div className="font-mono text-[11px] tabular-nums">
                Output SNR = {m.recoveredSnrDb >= 99 ? '> 95' : m.recoveredSnrDb.toFixed(2)} dB · THD{' '}
                {activeComp?.thdPct.toFixed(2) ?? '—'}%
              </div>
            </div>
            {inputSource === 'audio' && audioPlaybackResult && (
              <div className="flex items-start gap-2 rounded border border-emerald-200 bg-emerald-50/70 p-2.5 text-xs text-emerald-900">
                <Volume2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                <div>
                  <div className="font-semibold">Audio Monitor Active</div>
                  <div className="mt-0.5 font-mono text-[11px] tabular-nums">
                    Audio ρ={audioPlaybackResult.correlation.toFixed(3)} · Out SNR{' '}
                    {audioPlaybackResult.outputSnrDb.toFixed(1)} dB
                  </div>
                </div>
              </div>
            )}
            <ControlSlider
              label="Post-Detection LPF Cutoff"
              value={params.lpfCutoffHz}
              min={40}
              max={inputSource === 'audio' ? 4500 : 400}
              step={10}
              unit="Hz"
              decimals={0}
              onChange={(v) => onParamChange('lpfCutoffHz', v)}
            />
          </div>
        );
    }
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
      {/* Compact Transmitter -> Channel -> 3D Receiver Signal Chain Context */}
      <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-slate-700">
            <span className="rounded bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-900">
              TX ({params.txMethod === 'armstrong' ? 'Armstrong Indirect' : 'Direct VCO'})
            </span>
            <span className="font-mono text-[11px] text-slate-600">
              fc={fc.toFixed(0)} Hz · kf={m.kfHzPerV.toFixed(1)} Hz/V · Δf=±{m.peakFrequencyDeviationHz.toFixed(1)} Hz
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
            <span className="rounded bg-cyan-100 px-2 py-0.5 font-semibold text-cyan-900">
              Channel ({params.channelMode ?? 'impaired'})
            </span>
            <span className="font-mono text-[11px] text-slate-600">
              {params.noiseEnabled ? `SNR ${m.measuredChannelSnrDb.toFixed(1)} dB` : 'Noise Off'}
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
            <span className="rounded bg-blue-100 px-2 py-0.5 font-semibold text-blue-900">
              3D FM Receiver ({getFmDetectorShortLabel(det)})
            </span>
          </div>
          <div className="font-mono text-[11px] text-slate-600 tabular-nums">
            B_FM={m.carsonBandwidthHz.toFixed(0)} Hz · βf={m.fmModulationIndex.toFixed(2)}
          </div>
        </div>
      </div>

      {/* Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <Radio className="h-4 w-4 text-emerald-600" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Interactive 3D FM Receiver Laboratory ({getFmDetectorDisplayLabel(det)})
            </h2>
            <p className="text-[11px] text-slate-500">
              Click any receiver module on the RF bench to inspect live signals, limiter clipping, and the active FM detector topology.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums text-slate-600">
          <span>
            Δf <strong className="text-slate-900">±{m.peakFrequencyDeviationHz.toFixed(1)} Hz</strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            Limiter{' '}
            <strong className={params.limiterEnabled ? 'text-blue-700' : 'text-amber-700'}>
              {params.limiterEnabled ? 'ON' : 'BYPASS'}
            </strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            PLL{' '}
            <strong className={m.pllLocked ? 'text-emerald-700' : 'text-rose-700'}>
              {m.pllLocked ? 'LOCK' : 'SLIP'}
            </strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            ρ <strong className="text-emerald-700">{m.correlation.toFixed(4)}</strong>
          </span>
        </div>
      </div>

      {/* 3D Three.js RF Bench Viewport */}
      <Fm3DViewport
        params={params}
        result={result}
        inputSource={inputSource}
        selectedNode={selectedStage}
        isInspecting={isInspecting}
        onSelectNode={handleSelectNode}
      />

      {/* Clickable 4-Stage Hardware Selector Strip */}
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {FM_STAGE_IDS.map((id) => {
          const st = getFmStageInfo(id, params, result, inputSource);
          const active = id === selectedStage;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => handleSelectNode(id, true)}
              className={`flex flex-col items-start rounded-md border px-2.5 py-2 text-left transition-all cursor-pointer ${
                active
                  ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs ring-2 ring-emerald-600/20'
                  : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-white'
              }`}
            >
              <span
                className={`font-mono text-[10px] font-bold ${
                  active ? 'text-emerald-100' : 'text-slate-500'
                }`}
              >
                {st.code}
              </span>
              <span
                className={`mt-0.5 text-[11px] font-semibold leading-tight ${
                  active ? 'text-white' : 'text-slate-800'
                }`}
              >
                {st.shortTitle}
              </span>
            </button>
          );
        })}
      </div>

      {/* Diagnostic Warning Banners */}
      {(!params.limiterEnabled || (det === 'pll' && !m.pllLocked)) && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950 space-y-1">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div className="space-y-0.5">
              {!params.limiterEnabled && (
                <div>
                  <strong>Amplitude Limiter Bypassed:</strong> Envelope variations (
                  {m.envelopeAfterLimiterVarPct.toFixed(2)}%) pass directly into the FM detector.
                </div>
              )}
              {det === 'pll' && !m.pllLocked && (
                <div>
                  <strong>PLL Unlock / Cycle-Slip Detected:</strong> Tracking error{' '}
                  {m.pllTrackingErrorRadRms.toFixed(3)} rad RMS exceeds stable lock bounds; widen PLL
                  Bandwidth or Tracking Range.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Stage Inspection Detail Card */}
      <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900">{stageInfo.title}</h3>
            {isInspecting ? (
              <button
                type="button"
                onClick={() => setIsInspecting(false)}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <ArrowLeft className="h-3 w-3" />
                <span>Overview</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIsInspecting(true)}
                className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100 cursor-pointer"
              >
                <Maximize2 className="h-3 w-3" />
                <span>Focus 3D Unit</span>
              </button>
            )}
          </div>
          <span className="rounded border border-slate-200 bg-white px-2.5 py-1 font-mono text-[11px] text-slate-700">
            {stageInfo.equation}
          </span>
        </div>

        {stageInfo.topologyCallout && (
          <div className="flex items-start gap-2.5 rounded border border-sky-200 bg-sky-50/70 px-3 py-2 text-xs text-slate-700">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
            <div>
              <div className="font-semibold text-slate-900">{stageInfo.topologyCallout.title}</div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">
                {stageInfo.topologyCallout.detail}
              </p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
          <div className="rounded border border-slate-200 bg-white p-2.5 text-xs space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              Stage Inputs &amp; Metrics
            </div>
            {stageInfo.inputsDesc.map((line, i) => (
              <div key={i} className="text-[11px] font-medium text-slate-800">
                {line}
              </div>
            ))}
            <div className="pt-0.5 font-mono text-[11px] tabular-nums text-slate-600">
              {stageInfo.inputFreqLabel}
            </div>
            <div className="font-mono text-[11px] tabular-nums text-slate-500">
              In: {stageInfo.inputStats.rmsV.toFixed(3)} Vrms ·{' '}
              {stageInfo.inputStats.powerDbm.toFixed(1)} dBm
            </div>
          </div>

          <div className="rounded border border-slate-200 bg-white p-2.5 text-xs space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              Stage Outputs &amp; Power
            </div>
            {stageInfo.outputsDesc.map((line, i) => (
              <div key={i} className="text-[11px] font-medium text-slate-800">
                {line}
              </div>
            ))}
            <div className="pt-0.5 font-mono text-[11px] tabular-nums text-emerald-700">
              {stageInfo.outputFreqLabel}
            </div>
            <div className="font-mono text-[11px] tabular-nums text-slate-600">
              Out: {stageInfo.outputStats.rmsV.toFixed(3)} Vrms (Pk{' '}
              {stageInfo.outputStats.peakV.toFixed(3)} V) ·{' '}
              {stageInfo.outputStats.powerDbm.toFixed(1)} dBm
            </div>
          </div>

          <div className="rounded border border-slate-200 bg-white p-2.5 text-xs space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              How It Works &amp; Parameter Effects
            </div>
            <p className="text-[11px] leading-relaxed text-slate-700">
              {stageInfo.beginnerExplanation}
            </p>
            <p className="text-[11px] leading-relaxed text-slate-500">
              <strong className="text-slate-700">Effect of Parameters:</strong>{' '}
              {stageInfo.parameterEffects}
            </p>
          </div>
        </div>

        {/* 5-Box Live FM Receiver Telemetry Strip */}
        <div className="grid grid-cols-2 gap-2.5 pt-1 sm:grid-cols-5 font-mono text-[11px] tabular-nums">
          <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
            <div className="text-[10px] text-slate-500">Deviation / βf</div>
            <div className="font-semibold text-slate-900">
              ±{m.peakFrequencyDeviationHz.toFixed(1)} Hz · {m.fmModulationIndex.toFixed(2)}
            </div>
          </div>
          <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
            <div className="text-[10px] text-slate-500">Limiter Env Var</div>
            <div className="font-semibold text-slate-900">
              {m.envelopeBeforeLimiterVarPct.toFixed(1)}% → {m.envelopeAfterLimiterVarPct.toFixed(1)}%
            </div>
          </div>
          <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
            <div className="text-[10px] text-slate-500">Active Detector</div>
            <div className="font-semibold text-emerald-700">
              {getFmDetectorShortLabel(det)}
            </div>
          </div>
          <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
            <div className="text-[10px] text-slate-500">PLL Lock / Err</div>
            <div className={`font-semibold ${m.pllLocked ? 'text-emerald-700' : 'text-rose-700'}`}>
              {m.pllLocked ? 'LOCK' : 'SLIP'} · {m.pllTrackingErrorRadRms.toFixed(3)} rad
            </div>
          </div>
          <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
            <div className="text-[10px] text-slate-500">Output ρ / SNR</div>
            <div className="font-semibold text-emerald-700">
              {m.correlation.toFixed(4)} · {m.recoveredSnrDb >= 99 ? '>95' : m.recoveredSnrDb.toFixed(1)} dB
            </div>
          </div>
        </div>
      </div>

      {/* Stage Parameter Controls + Live Stage Plots */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="rounded-md border border-slate-200 bg-slate-50/50 p-3.5 xl:col-span-4 space-y-3">
          <div className="flex items-center gap-1.5 border-b border-slate-200 pb-2 text-xs font-semibold text-slate-800">
            <Sliders className="h-3.5 w-3.5 text-emerald-600" />
            <span>Stage {selectedStage} FM Receiver Controls</span>
          </div>
          {renderStageControls()}
        </div>

        <div className="space-y-4 xl:col-span-8">
          <div className="rounded-md border border-slate-200 bg-white p-2.5">
            <PlotlyChart
              height={255}
              data={primaryPlot.data}
              layout={{
                title: { text: primaryPlot.title },
                xaxis: {
                  title: { text: 'Time t (ms)' },
                  ...(primaryPlot.zoomMs ? { range: [0, primaryPlot.zoomMs] } : {}),
                },
                yaxis: { title: { text: primaryPlot.yTitle } },
              }}
            />
          </div>

          <div className="rounded-md border border-slate-200 bg-white p-2.5">
            <PlotlyChart
              height={265}
              data={secondaryPlot.data}
              layout={{
                title: { text: secondaryPlot.title },
                xaxis: {
                  title: { text: secondaryPlot.xTitle },
                  ...(secondaryPlot.xRange ? { range: secondaryPlot.xRange } : {}),
                },
                yaxis: { title: { text: secondaryPlot.yTitle } },
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
