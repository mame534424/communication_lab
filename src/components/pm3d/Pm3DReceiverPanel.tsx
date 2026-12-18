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
import { Pm3DViewport } from './Pm3DViewport';
import { getPmStageInfo, type PmNodeId } from './pmStageMetadata';
import { SIGNAL_COLORS } from '../../dsp/signalColors';
import type { PmAudioPlaybackResult, PmParams, PmSimulationResult } from '../../dsp/pm';
import type { SpectrumResult } from '../../dsp/types';

export interface Pm3DReceiverPanelProps {
  params: PmParams;
  onParamChange: <K extends keyof PmParams>(key: K, value: PmParams[K]) => void;
  result: PmSimulationResult;
  inputSource: 'math' | 'audio' | 'video';
  audioPlaybackResult?: PmAudioPlaybackResult | null;
  onNavigateTab?: (tab: 'tx' | 'performance') => void;
}

const PM_STAGE_IDS: PmNodeId[] = [1, 2, 3, 4, 5, 6, 7];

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

export function Pm3DReceiverPanel({
  params,
  onParamChange,
  result,
  inputSource,
  audioPlaybackResult = null,
  onNavigateTab,
}: Pm3DReceiverPanelProps) {
  const [selectedStage, setSelectedStage] = useState<PmNodeId>(5);
  const [isInspecting, setIsInspecting] = useState(false);

  const m = result.metrics;
  const fc = m.carrierFrequencyHz;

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

  const handleSelectNode = (nodeId: PmNodeId, inspect: boolean) => {
    setSelectedStage(nodeId);
    setIsInspecting(inspect);
  };

  const stageInfo = useMemo(
    () => getPmStageInfo(selectedStage, params, result, inputSource),
    [selectedStage, params, result, inputSource]
  );

  const totalMs = (result.t[result.t.length - 1] ?? 0.04) * 1000;
  const carrierZoomMs = Math.min(totalMs, Math.max(2.5, (14 / Math.max(100, fc)) * 1000));

  const primaryPlot = useMemo<{ title: string; data: Data[]; zoomMs?: number; yTitle: string }>(() => {
    const idxs = decimateIndices(result.t.length, 1200);
    const xMs = idxs.map((i) => result.t[i] * 1000);

    switch (selectedStage) {
      case 1:
        return {
          title: 'Stage 1 Time-Domain: Received PM r(t) vs Transmitted s_PM(t)',
          zoomMs: Math.min(totalMs, Math.max(8, carrierZoomMs * 2)),
          yTitle: 'Amplitude (V)',
          data: [
            {
              x: xMs,
              y: idxs.map((i) => result.pmSignal[i]),
              type: 'scatter',
              mode: 'lines',
              name: 'Transmitted PM s(t)',
              line: { color: '#94a3b8', width: 1.4, dash: 'dot' },
            },
            {
              x: xMs,
              y: idxs.map((i) => result.received[i]),
              type: 'scatter',
              mode: 'lines',
              name: 'Received PM r(t)',
              line: { color: '#0284c7', width: 1.9 },
            },
          ],
        };

      case 2:
        return {
          title: `Stage 2 Time-Domain: Raw r(t) vs ${params.limiterEnabled ? 'Limited r_lim(t)' : 'Limiter Bypassed'}`,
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

      case 3:
        return {
          title: 'Stage 3 PLL Phase Detector Inputs: Limited PM r_lim(t) vs Tracked Carrier',
          zoomMs: carrierZoomMs,
          yTitle: 'Amplitude (V)',
          data: [
            {
              x: xMs,
              y: idxs.map((i) => result.limitedSignal[i]),
              type: 'scatter',
              mode: 'lines',
              name: 'Input A: Limited PM r_lim(t)',
              line: { color: '#0284c7', width: 1.6 },
            },
            {
              x: xMs,
              y: idxs.map((i) => result.pllTrackedCarrier[i]),
              type: 'scatter',
              mode: 'lines',
              name: 'Input B: Tracked Carrier Feedback',
              line: { color: '#14b8a6', width: 1.9 },
            },
          ],
        };

      case 4:
        return {
          title: 'Stage 4 PLL Loop Filter: Raw Phase Detector Error vs Filtered Steering Output',
          yTitle: 'Amplitude / Control (V)',
          data: [
            {
              x: xMs,
              y: idxs.map((i) => result.pllPhaseDetectorOut[i]),
              type: 'scatter',
              mode: 'lines',
              name: 'Phase Detector Out e_PD(t)',
              line: { color: '#818cf8', width: 1.4 },
            },
            {
              x: xMs,
              y: idxs.map((i) => result.pllLoopFilterOut[i]),
              type: 'scatter',
              mode: 'lines',
              name: 'Loop Filter Out v_LF(t)',
              line: { color: '#0d9488', width: 2.1 },
            },
          ],
        };

      case 5:
        return {
          title: 'Stage 5 Phase Recovery: True Phase Δφ(t) vs PLL Unwrapped Tracked Phase Δθ̂(t)',
          yTitle: 'Phase Deviation (rad)',
          data: [
            {
              x: xMs,
              y: idxs.map((i) => result.phaseDeviationRad[i]),
              type: 'scatter',
              mode: 'lines',
              name: 'True Phase Dev Δφ(t) = kp·m(t)',
              line: { color: SIGNAL_COLORS.originalMessage, width: 1.9, dash: 'dash' },
            },
            {
              x: xMs,
              y: idxs.map((i) => result.pllTrackedPhaseDevRad[i]),
              type: 'scatter',
              mode: 'lines',
              name: 'PLL Tracked Phase Δθ̂(t)',
              line: { color: '#14b8a6', width: 2.1 },
            },
          ],
        };

      case 6:
        return {
          title: 'Stage 6 Time-Domain: Original m(t) vs PLL Recovered PM Message m̂_PLL(t)',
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
              y: idxs.map((i) => result.recoveredMessagePll[i]),
              type: 'scatter',
              mode: 'lines',
              name: 'PLL Recovered m̂_PLL(t)',
              line: { color: SIGNAL_COLORS.recoveredSignal, width: 2.2 },
            },
          ],
        };

      case 7:
      default:
        return {
          title: 'Alt Path Step 1: Frequency Detector Output fi(t) − fc (Proportional to dm/dt)',
          yTitle: 'Freq Dev (Hz)',
          data: [
            {
              x: xMs,
              y: idxs.map((i) => result.freqDeviationHz[i]),
              type: 'scatter',
              mode: 'lines',
              name: 'True Inst Freq Dev (kp/2π)·dm/dt',
              line: { color: '#94a3b8', width: 1.5, dash: 'dot' },
            },
            {
              x: xMs,
              y: idxs.map((i) => result.freqDetectorHz[i]),
              type: 'scatter',
              mode: 'lines',
              name: 'Alt Freq Detector Out (Hz)',
              line: { color: '#0284c7', width: 2.0 },
            },
          ],
        };
    }
  }, [selectedStage, result, params.limiterEnabled, totalMs, carrierZoomMs]);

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
      const sTx = sliceSpectrum(result.spectrumPm, fMin, fMax);
      const sRx = sliceSpectrum(result.spectrumReceived, fMin, fMax);
      return {
        title:
          selectedStage === 1
            ? `Stage 1 PM RF Spectrum (fc=${fc.toFixed(0)} Hz, Carson B_PM=${m.carsonBandwidthHz.toFixed(1)} Hz)`
            : 'Stage 2 Channel RF Spectrum vs Transmitted Bessel Envelope',
        xTitle: 'Frequency (Hz)',
        yTitle: 'Magnitude (V)',
        xRange: [fMin, fMax],
        data: [
          {
            x: sTx.f,
            y: sTx.a,
            type: 'scatter',
            mode: 'lines',
            name: 'Transmitted PM Spectrum',
            line: { color: '#94a3b8', width: 1.5, dash: 'dot' },
          },
          {
            x: sRx.f,
            y: sRx.a,
            type: 'scatter',
            mode: 'lines',
            name: 'Received PM Spectrum r(f)',
            line: { color: '#0284c7', width: 2.0 },
          },
        ],
      };
    }

    if (selectedStage === 3) {
      return {
        title: 'Stage 3 Phase Detector Output e_PD(t) Sent to Loop Filter',
        xTitle: 'Time t (ms)',
        yTitle: 'Phase Error (V)',
        data: [
          {
            x: xMs,
            y: idxs.map((i) => result.pllPhaseDetectorOut[i]),
            type: 'scatter',
            mode: 'lines',
            name: 'PLL Phase Detector Out e_PD(t)',
            line: { color: '#6366f1', width: 2.0 },
          },
        ],
      };
    }

    if (selectedStage === 4) {
      return {
        title: 'Stage 4 Loop Filter Output vs Normalized Message Profile',
        xTitle: 'Time t (ms)',
        yTitle: 'Amplitude (V)',
        data: [
          {
            x: xMs,
            y: idxs.map((i) => result.pllLoopFilterOut[i]),
            type: 'scatter',
            mode: 'lines',
            name: 'PLL Loop Filter Out v_LF(t)',
            line: { color: '#0d9488', width: 2.0 },
          },
        ],
      };
    }

    if (selectedStage === 5) {
      return {
        title: 'Stage 5 Tracked VCO Carrier Feedback Waveform (Zoomed)',
        xTitle: 'Time t (ms)',
        yTitle: 'Carrier (V)',
        xRange: [0, carrierZoomMs],
        data: [
          {
            x: xMs,
            y: idxs.map((i) => result.limitedSignal[i]),
            type: 'scatter',
            mode: 'lines',
            name: 'Limited RX PM r_lim(t)',
            line: { color: '#94a3b8', width: 1.5, dash: 'dot' },
          },
          {
            x: xMs,
            y: idxs.map((i) => result.pllTrackedCarrier[i]),
            type: 'scatter',
            mode: 'lines',
            name: 'Tracked VCO Carrier Feedback',
            line: { color: '#14b8a6', width: 2.0 },
          },
        ],
      };
    }

    if (selectedStage === 6) {
      const fMax = Math.min(
        m.sampleRateHz * 0.48,
        Math.max(params.lpfCutoffHz * 1.6, m.messageBandwidthHz * 3.2, 600)
      );
      const sMsg = sliceSpectrum(result.spectrumMessage, 0, fMax);
      const sRec = sliceSpectrum(result.spectrumRecovered, 0, fMax);
      return {
        title: 'Stage 6 Baseband Spectrum: Original m(f) vs PLL Recovered m̂(f)',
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
            name: 'PLL Recovered m̂(f)',
            line: { color: SIGNAL_COLORS.recoveredSignal, width: 2.0 },
          },
        ],
      };
    }

    // Stage 7: Alt Path Integrator Drift vs DC-Blocked vs PLL Comparison
    return {
      title: 'Alt Path Comparison: Raw Integrator Drift vs DC-Blocked Freq+Int vs Direct PLL',
      xTitle: 'Time t (ms)',
      yTitle: 'Amplitude (V)',
      data: [
        {
          x: xMs,
          y: idxs.map((i) => result.message[i]),
          type: 'scatter',
          mode: 'lines',
          name: 'Original m(t)',
          line: { color: SIGNAL_COLORS.originalMessage, width: 1.7, dash: 'dash' },
        },
        {
          x: xMs,
          y: idxs.map((i) => result.recoveredMessageFreqIntRaw[i]),
          type: 'scatter',
          mode: 'lines',
          name: 'Raw Integrator (DC Drift)',
          line: { color: '#d97706', width: 1.8 },
        },
        {
          x: xMs,
          y: idxs.map((i) => result.recoveredMessageFreqInt[i]),
          type: 'scatter',
          mode: 'lines',
          name: 'DC-Blocked Freq+Int',
          line: { color: '#9333ea', width: 1.7, dash: 'dot' },
        },
        {
          x: xMs,
          y: idxs.map((i) => result.recoveredMessagePll[i]),
          type: 'scatter',
          mode: 'lines',
          name: 'PLL Phase Recovery',
          line: { color: SIGNAL_COLORS.recoveredSignal, width: 2.1 },
        },
      ],
    };
  }, [selectedStage, result, fc, m, params.lpfCutoffHz, carrierZoomMs]);

  const renderStageControls = () => {
    switch (selectedStage) {
      case 1:
        return (
          <div className="space-y-3">
            <div className="rounded border border-slate-200 bg-white p-2.5 text-xs text-slate-600 space-y-1 font-mono text-[11px] tabular-nums">
              <div className="font-sans font-semibold text-slate-800">
                Received PM Passband Telemetry
              </div>
              <div>Peak Phase Dev Δφ: ±{m.peakPhaseDeviationRad.toFixed(3)} rad</div>
              <div>Peak Deriv Freq Δf_p: ±{m.peakFrequencyDeviationHz.toFixed(1)} Hz</div>
              <div>Mod Index βp: {m.pmModulationIndex.toFixed(3)} · Carson B_PM: {m.carsonBandwidthHz.toFixed(1)} Hz</div>
              <div>Channel SNR: {m.measuredChannelSnrDb.toFixed(1)} dB · P_rx: {m.receivedPowerW.toFixed(3)} W</div>
            </div>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('tx')}
                className="inline-flex items-center text-[11px] font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
              >
                Inspect PM Transmitter &amp; Bessel Spectrum Tab →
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
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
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
              <div>Status: {params.limiterEnabled ? 'Hard Limiting Active' : 'Bypassed'}</div>
            </div>
          </div>
        );

      case 3:
      case 4:
      case 5:
        return (
          <div className="space-y-3">
            <ControlSlider
              label="PLL Loop Bandwidth"
              value={params.pllBandwidthHz}
              min={30}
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
              max={3.0}
              step={0.1}
              unit="×"
              decimals={1}
              onChange={(v) => onParamChange('pllLoopGain', v)}
            />
            <ControlSlider
              label="PLL Tracking Range"
              value={params.pllTrackingRangeHz}
              min={40}
              max={inputSource === 'audio' ? 5000 : 500}
              step={10}
              unit="Hz"
              decimals={0}
              onChange={(v) => onParamChange('pllTrackingRangeHz', v)}
            />
            <div className="rounded border border-slate-200 bg-white p-2.5 font-mono text-[11px] text-slate-600 space-y-1 tabular-nums">
              <div>
                PLL Status:{' '}
                <strong className={m.pllLocked ? 'text-emerald-700' : 'text-rose-700'}>
                  {m.pllLocked ? 'LOCKED' : 'UNLOCKED'}
                </strong>
              </div>
              <div>Phase Est Error: {m.phaseEstimationErrorRadRms.toFixed(3)} rad RMS</div>
              <div>Steady-State Phase Err: {m.pllSteadyStatePhaseErrDeg.toFixed(2)}°</div>
            </div>
          </div>
        );

      case 6:
        return (
          <div className="space-y-3">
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
            <div className="rounded border border-slate-200 bg-white p-2.5 text-xs text-slate-600 space-y-1 font-mono text-[11px] tabular-nums">
              <div className="font-sans font-semibold text-slate-800">PLL PM Recovery Quality</div>
              <div>
                Correlation ρ = <strong className="text-emerald-700">{m.correlation.toFixed(4)}</strong>
              </div>
              <div>
                MSE = {m.mseV2.toExponential(2)} V² · RMSE = {m.rmseV.toFixed(4)} V
              </div>
              <div>
                Output SNR = {m.recoveredSnrDb >= 99 ? '> 95' : m.recoveredSnrDb.toFixed(2)} dB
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
          </div>
        );

      case 7:
      default:
        return (
          <div className="space-y-3">
            <div className="rounded border border-amber-200 bg-amber-50/70 p-2.5 text-xs text-amber-950 space-y-1 font-mono text-[11px] tabular-nums">
              <div className="font-sans font-semibold text-amber-900">
                PLL vs Freq Detector + Integrator
              </div>
              <div>
                PLL Phase Recovery: ρ = <strong className="text-emerald-800">{m.correlation.toFixed(4)}</strong> · RMSE {m.rmseV.toFixed(4)} V
              </div>
              <div>
                Freq Det + Int (Alt): ρ = <strong className="text-amber-800">{m.freqIntCorrelation.toFixed(4)}</strong> · RMSE {m.freqIntRmseV.toFixed(4)} V
              </div>
              <div>Channel Δf Offset: {params.channelFreqOffsetHz} Hz</div>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-600">
              In PM, frequency deviation equals the derivative of phase. Integrating a Frequency
              Detector introduces cumulative DC ramp drift whenever offset or noise exists—visible on
              the amber trace while PLL phase recovery stays anchored.
            </p>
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
            <span className="rounded bg-blue-100 px-2 py-0.5 font-semibold text-blue-900">
              TX (Direct PM Modulator)
            </span>
            <span className="font-mono text-[11px] text-slate-600">
              fc={fc.toFixed(0)} Hz · kp={m.kpRadPerV.toFixed(2)} rad/V · Δφ=±{m.peakPhaseDeviationRad.toFixed(2)} rad
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
            <span className="rounded bg-cyan-100 px-2 py-0.5 font-semibold text-cyan-900">
              Channel ({params.channelMode ?? 'impaired'})
            </span>
            <span className="font-mono text-[11px] text-slate-600">
              Δf={params.channelFreqOffsetHz} Hz · {params.noiseEnabled ? `SNR ${m.measuredChannelSnrDb.toFixed(1)} dB` : 'Noise Off'}
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
            <span className="rounded bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-900">
              3D Coherent PLL PM Receiver
            </span>
          </div>
          <div className="font-mono text-[11px] text-slate-600 tabular-nums">
            B_PM={m.carsonBandwidthHz.toFixed(0)} Hz · βp={m.pmModulationIndex.toFixed(2)}
          </div>
        </div>
      </div>

      {/* Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <Radio className="h-4 w-4 text-blue-600" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Interactive 3D PM Receiver Laboratory (Coherent PLL + Alt Freq/Int Branch)
            </h2>
            <p className="text-[11px] text-slate-500">
              Click any receiver module on the RF bench to trace phase limiting, PLL closed-loop carrier tracking, and frequency-integration drift.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums text-slate-600">
          <span>
            Δφ <strong className="text-slate-900">±{m.peakPhaseDeviationRad.toFixed(2)} rad</strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            PLL{' '}
            <strong className={m.pllLocked ? 'text-emerald-700' : 'text-rose-700'}>
              {m.pllLocked ? 'LOCKED' : 'UNLOCKED'}
            </strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            PLL ρ <strong className="text-emerald-700">{m.correlation.toFixed(4)}</strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            Alt ρ <strong className="text-amber-700">{m.freqIntCorrelation.toFixed(4)}</strong>
          </span>
        </div>
      </div>

      {/* 3D Three.js RF Bench Viewport */}
      <Pm3DViewport
        params={params}
        result={result}
        inputSource={inputSource}
        selectedNode={selectedStage}
        isInspecting={isInspecting}
        onSelectNode={handleSelectNode}
      />

      {/* Clickable 7-Module Selector Strip (Stages 1..6 + Alt Path) */}
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-7">
        {PM_STAGE_IDS.map((id) => {
          const st = getPmStageInfo(id, params, result, inputSource);
          const active = id === selectedStage;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => handleSelectNode(id, true)}
              className={`flex flex-col items-start rounded-md border px-2.5 py-2 text-left transition-all cursor-pointer ${
                active
                  ? id === 7
                    ? 'border-amber-600 bg-amber-600 text-white shadow-xs ring-2 ring-amber-600/20'
                    : 'border-blue-600 bg-blue-600 text-white shadow-xs ring-2 ring-blue-600/20'
                  : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-white'
              }`}
            >
              <span
                className={`font-mono text-[10px] font-bold ${
                  active ? 'text-white/90' : id === 7 ? 'text-amber-700' : 'text-slate-500'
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

      {/* Diagnostic Alert Banners */}
      {(!m.pllLocked || !params.limiterEnabled) && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950 space-y-1">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div className="space-y-0.5">
              {!m.pllLocked && (
                <div>
                  <strong>PLL Cycle Slip / Unlock Alert:</strong> Carrier frequency offset (
                  {params.channelFreqOffsetHz} Hz) or noise exceeds PLL lock bounds (Phase Err{' '}
                  {m.phaseEstimationErrorRadRms.toFixed(3)} rad RMS). Increase PLL Tracking Range or Bandwidth.
                </div>
              )}
              {!params.limiterEnabled && (
                <div>
                  <strong>Amplitude Limiter Bypassed:</strong> Envelope ripple (
                  {m.envelopeAfterLimiterVarPct.toFixed(2)}%) passes unclipped into the PLL Phase Detector.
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
                className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700 hover:bg-blue-100 cursor-pointer"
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
            <div className="pt-0.5 font-mono text-[11px] tabular-nums text-blue-700">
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

        {/* 5-Box Live PM Receiver Telemetry Strip */}
        <div className="grid grid-cols-2 gap-2.5 pt-1 sm:grid-cols-5 font-mono text-[11px] tabular-nums">
          <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
            <div className="text-[10px] text-slate-500">Phase Dev / βp</div>
            <div className="font-semibold text-slate-900">
              ±{m.peakPhaseDeviationRad.toFixed(2)} rad · {m.pmModulationIndex.toFixed(2)}
            </div>
          </div>
          <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
            <div className="text-[10px] text-slate-500">Limiter Env Var</div>
            <div className="font-semibold text-slate-900">
              {m.envelopeBeforeLimiterVarPct.toFixed(1)}% → {m.envelopeAfterLimiterVarPct.toFixed(1)}%
            </div>
          </div>
          <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
            <div className="text-[10px] text-slate-500">PLL Lock / Steady Err</div>
            <div className={`font-semibold ${m.pllLocked ? 'text-emerald-700' : 'text-rose-700'}`}>
              {m.pllLocked ? 'LOCK' : 'SLIP'} · {m.pllSteadyStatePhaseErrDeg.toFixed(1)}°
            </div>
          </div>
          <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
            <div className="text-[10px] text-slate-500">PLL Output ρ / SNR</div>
            <div className="font-semibold text-emerald-700">
              {m.correlation.toFixed(4)} · {m.recoveredSnrDb >= 99 ? '>95' : m.recoveredSnrDb.toFixed(1)} dB
            </div>
          </div>
          <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
            <div className="text-[10px] text-slate-500">Alt Freq+Int ρ / RMSE</div>
            <div className="font-semibold text-amber-700">
              {m.freqIntCorrelation.toFixed(4)} · {m.freqIntRmseV.toFixed(3)} V
            </div>
          </div>
        </div>
      </div>

      {/* Stage Parameter Controls + Live Stage Plots */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="rounded-md border border-slate-200 bg-slate-50/50 p-3.5 xl:col-span-4 space-y-3">
          <div className="flex items-center gap-1.5 border-b border-slate-200 pb-2 text-xs font-semibold text-slate-800">
            <Sliders className="h-3.5 w-3.5 text-blue-600" />
            <span>
              {selectedStage === 7
                ? 'Alt Branch Comparison Controls'
                : `Stage ${selectedStage} PM Receiver Controls`}
            </span>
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
