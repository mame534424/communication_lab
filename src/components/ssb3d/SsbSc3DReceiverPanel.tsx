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
import { SsbSc3DViewport } from './SsbSc3DViewport';
import { getSsbStageInfo, type SsbNodeId } from './ssbStageMetadata';
import { computeDsbLpfFrequencyResponse, type DsbFilterType } from '../../dsp/dsbSc';
import { SIGNAL_COLORS } from '../../dsp/signalColors';
import type { SsbAudioPlaybackResult, SsbScParams, SsbScResult } from '../../dsp/ssbSc';
import type { SpectrumResult } from '../../dsp/types';

export interface SsbSc3DReceiverPanelProps {
  params: SsbScParams;
  onParamChange: <K extends keyof SsbScParams>(key: K, value: SsbScParams[K]) => void;
  result: SsbScResult;
  inputSource: 'math' | 'audio' | 'video';
  audioPlaybackResult?: SsbAudioPlaybackResult | null;
  onNavigateTab?: (tab: 'tx-spectrum' | 'channel-rx') => void;
}

const SSB_STAGE_IDS: SsbNodeId[] = [1, 2, 3, 4, 5, 6];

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

export function SsbSc3DReceiverPanel({
  params,
  onParamChange,
  result,
  inputSource,
  audioPlaybackResult = null,
  onNavigateTab,
}: SsbSc3DReceiverPanelProps) {
  const [selectedStage, setSelectedStage] = useState<SsbNodeId>(4);
  const [isInspecting, setIsInspecting] = useState(false);

  const m = result.metrics;
  const fc = m.carrierFrequencyHz;
  const W = m.messageBandwidthHz;
  const sb = m.activeSideband;
  const effGain = m.effectiveChannelGain ?? (params.channelMode === 'ideal' ? 1 : params.channelGain);
  const agcGain = m.agcAppliedGain ?? (params.agcEnabled === false ? 1 : 1 / Math.max(1e-6, effGain));
  const phiRad = (params.loPhaseErrorDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phiRad);
  const sinPhi = Math.sin(phiRad);
  const isPureHilbert90 = Math.abs(cosPhi) < 0.08;
  const hasPhaseErr = Math.abs(params.loPhaseErrorDeg) > 0.5;
  const hasFreqOffset = Math.abs(params.loFreqOffsetHz) > 0.05;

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

  const handleSelectNode = (nodeId: SsbNodeId, inspect: boolean) => {
    setSelectedStage(nodeId);
    setIsInspecting(inspect);
  };

  const stageInfo = useMemo(
    () => getSsbStageInfo(selectedStage, params, result, inputSource),
    [selectedStage, params, result, inputSource]
  );

  const lpfResponse = useMemo(
    () =>
      computeDsbLpfFrequencyResponse(
        m.sampleRateHz,
        params.lpfCutoffHz,
        params.lpfOrder,
        params.lpfType
      ),
    [m.sampleRateHz, params.lpfCutoffHz, params.lpfOrder, params.lpfType]
  );

  const { inLabel, outLabel, inWave, outWave, specIn, specOut, specFMin, specFMax, zoomTimeEndMs } =
    useMemo(() => {
      const totalMs = (result.t[result.t.length - 1] ?? 0.04) * 1000;
      const carrierZoomMs = Math.min(totalMs, Math.max(2.5, (14 / Math.max(100, fc)) * 1000));
      const agcWave = result.agcOutput ?? result.received;
      const rfSpan = Math.max(W * 1.8, 1200);

      switch (selectedStage) {
        case 1:
          return {
            inLabel: `Transmitted SSB-${sb} s(t)`,
            outLabel: `Received SSB-${sb} r(t)`,
            inWave: result.transmitted,
            outWave: result.received,
            specIn: result.spectrumDsb,
            specOut: result.spectrumReceived,
            specFMin: Math.max(0, fc - rfSpan),
            specFMax: Math.min(m.sampleRateHz * 0.48, fc + rfSpan),
            zoomTimeEndMs: Math.min(totalMs, Math.max(12, carrierZoomMs * 2)),
          };
        case 2:
          return {
            inLabel: 'Incoming r(t)',
            outLabel:
              params.agcEnabled === false
                ? 'AGC Bypassed Output (1.00×)'
                : `AGC Stabilized Output (${agcGain.toFixed(2)}×)`,
            inWave: result.received,
            outWave: agcWave,
            specIn: result.spectrumReceived,
            specOut: result.spectrumReceived,
            specFMin: Math.max(0, fc - rfSpan),
            specFMax: Math.min(m.sampleRateHz * 0.48, fc + rfSpan),
            zoomTimeEndMs: Math.min(totalMs, Math.max(12, carrierZoomMs * 2)),
          };
        case 3:
          return {
            inLabel: `TX Carrier Ref (${fc.toFixed(0)} Hz)`,
            outLabel: `Independent LO c_LO(t) (${(fc + params.loFreqOffsetHz).toFixed(1)} Hz)`,
            inWave: result.carrierInPhase,
            outWave: result.localOscillator,
            specIn: undefined,
            specOut: result.spectrumLocalOscillator,
            specFMin: Math.max(0, fc * 0.5),
            specFMax: Math.min(m.sampleRateHz * 0.48, fc * 1.5),
            zoomTimeEndMs: carrierZoomMs,
          };
        case 4:
          return {
            inLabel: `Input A: Received / AGC SSB-${sb} r(t)`,
            outLabel: 'Product Mixer y(t) = 2·r(t)·c_LO(t)',
            inWave: agcWave,
            outWave: result.productOutput,
            specIn: result.spectrumReceived,
            specOut: result.spectrumProduct,
            specFMin: 0,
            specFMax: Math.min(m.sampleRateHz * 0.48, 2 * fc + Math.max(W * 1.8, 1200)),
            zoomTimeEndMs: Math.min(totalMs, Math.max(8, carrierZoomMs * 2)),
          };
        case 5:
          return {
            inLabel: 'Product Mixer Output y(t)',
            outLabel: `Baseband LPF Out (fc=${params.lpfCutoffHz} Hz)`,
            inWave: result.productOutput,
            outWave: result.lpfOutput,
            specIn: result.spectrumProduct,
            specOut: result.spectrumLpf,
            specFMin: 0,
            specFMax: Math.min(m.sampleRateHz * 0.48, 2 * fc + Math.max(W * 1.8, 1200)),
            zoomTimeEndMs: totalMs,
          };
        case 6:
        default:
          return {
            inLabel: 'Original Message m(t)',
            outLabel: `Recovered Message m̂(t) (ρ=${m.correlation.toFixed(4)})`,
            inWave: result.message,
            outWave: result.recoveredMessage,
            specIn: result.spectrumMessage,
            specOut: result.spectrumRecovered,
            specFMin: 0,
            specFMax: Math.min(
              m.sampleRateHz * 0.48,
              Math.max(4500, W * 1.8 + Math.abs(params.loFreqOffsetHz), params.lpfCutoffHz * 1.2)
            ),
            zoomTimeEndMs: totalMs,
          };
      }
    }, [
      selectedStage,
      result,
      m,
      fc,
      W,
      sb,
      agcGain,
      params.agcEnabled,
      params.loFreqOffsetHz,
      params.lpfCutoffHz,
    ]);

  const timePlotData = useMemo<Data[]>(() => {
    const N = Math.min(result.t.length, inWave.length, outWave.length);
    const idxs = decimateIndices(N, 1200);
    const xMs = idxs.map((i) => result.t[i] * 1000);
    const traces: Data[] = [];

    if (selectedStage === 3) {
      traces.push({
        x: xMs,
        y: idxs.map((i) => result.carrierInPhase[i]),
        type: 'scatter',
        mode: 'lines',
        name: `TX In-Phase Ref (${fc.toFixed(0)} Hz)`,
        line: { color: '#94a3b8', width: 1.5, dash: 'dot' },
      });
      traces.push({
        x: xMs,
        y: idxs.map((i) => result.localOscillator[i]),
        type: 'scatter',
        mode: 'lines',
        name: `Input B: Independent LO (${(fc + params.loFreqOffsetHz).toFixed(1)} Hz, φ=${params.loPhaseErrorDeg}°)`,
        line: { color: '#14b8a6', width: 2.1 },
      });
      return traces;
    }

    traces.push({
      x: xMs,
      y: idxs.map((i) => inWave[i]),
      type: 'scatter',
      mode: 'lines',
      name: inLabel,
      line: {
        color: selectedStage === 6 ? SIGNAL_COLORS.originalMessage : '#94a3b8',
        width: selectedStage === 6 ? 2.0 : 1.5,
        dash: selectedStage === 6 ? 'dash' : 'solid',
      },
    });

    if (selectedStage === 4) {
      traces.push({
        x: xMs,
        y: idxs.map((i) => result.localOscillator[i]),
        type: 'scatter',
        mode: 'lines',
        name: 'Input B: Independent LO c_LO(t)',
        line: { color: '#14b8a6', width: 1.4, dash: 'dot' },
      });
    }

    traces.push({
      x: xMs,
      y: idxs.map((i) => outWave[i]),
      type: 'scatter',
      mode: 'lines',
      name: outLabel,
      line: {
        color:
          selectedStage === 4
            ? '#6366f1'
            : selectedStage === 6
              ? SIGNAL_COLORS.recoveredSignal
              : '#0284c7',
        width: 2.0,
      },
    });

    return traces;
  }, [
    result.t,
    result.localOscillator,
    inWave,
    outWave,
    inLabel,
    outLabel,
    selectedStage,
    fc,
    params.loFreqOffsetHz,
    params.loPhaseErrorDeg,
  ]);

  const specPlotData = useMemo<Data[]>(() => {
    const sIn = sliceSpectrum(specIn, specFMin, specFMax);
    const sOut = sliceSpectrum(specOut, specFMin, specFMax);
    const traces: Data[] = [];

    if (sIn.f.length > 0 && selectedStage !== 2) {
      traces.push({
        x: sIn.f,
        y: sIn.a,
        type: 'scatter',
        mode: 'lines',
        name: selectedStage === 1 ? 'DSB-SC Reference S_DSB(f) (2W)' : `Input: ${inLabel}`,
        line: { color: '#94a3b8', width: 1.5, dash: 'dot' },
      });
    }

    if (selectedStage === 4) {
      const sLo = sliceSpectrum(result.spectrumLocalOscillator, specFMin, specFMax);
      traces.push({
        x: sLo.f,
        y: sLo.a,
        type: 'scatter',
        mode: 'lines',
        name: `Input B: LO (${(fc + params.loFreqOffsetHz).toFixed(1)} Hz)`,
        line: { color: '#14b8a6', width: 1.6, dash: 'dash' },
      });
    }

    if (sOut.f.length > 0) {
      traces.push({
        x: sOut.f,
        y: sOut.a,
        type: 'scatter',
        mode: 'lines',
        name: selectedStage === 1 ? `Received SSB-${sb} (W)` : `Output: ${outLabel}`,
        line: {
          color:
            selectedStage === 3
              ? '#14b8a6'
              : selectedStage === 4
                ? '#6366f1'
                : SIGNAL_COLORS.recoveredSignal,
          width: 2.0,
        },
      });
    }

    if (selectedStage === 5) {
      const fCurve: number[] = [];
      const mCurve: number[] = [];
      for (let i = 0; i < lpfResponse.freqsHz.length; i++) {
        const f = lpfResponse.freqsHz[i];
        if (f >= specFMin && f <= specFMax) {
          fCurve.push(f);
          mCurve.push(lpfResponse.mag[i]);
        }
      }
      traces.push({
        x: fCurve,
        y: mCurve,
        type: 'scatter',
        mode: 'lines',
        name: `|H_LPF(f)| (${params.lpfOrder}-pole ${params.lpfType})`,
        yaxis: 'y2',
        line: { color: '#f59e0b', width: 1.9 },
      });
    }

    return traces;
  }, [
    specIn,
    specOut,
    specFMin,
    specFMax,
    inLabel,
    outLabel,
    selectedStage,
    sb,
    result.spectrumLocalOscillator,
    fc,
    params.loFreqOffsetHz,
    params.lpfOrder,
    params.lpfType,
    lpfResponse,
  ]);

  const renderStageControls = () => {
    switch (selectedStage) {
      case 1:
        return (
          <div className="space-y-3">
            <div className="rounded border border-slate-200 bg-white p-2.5 text-xs text-slate-600 space-y-1">
              <div className="font-semibold text-slate-800">
                Incoming SSB-{sb} Passband Telemetry
              </div>
              <div className="font-mono text-[11px] tabular-nums">
                Active Sideband: <strong className="text-sky-700">{sb}</strong> ({params.method === 'filtering' ? 'BPF Filtering' : 'Hilbert Phase-Shift'})
              </div>
              <div className="font-mono text-[11px] tabular-nums">
                Suppression: {m.sidebandSuppressionDb.toFixed(1)} dB · Res Carrier {m.residualCarrierV.toExponential(1)} V
              </div>
              <div className="font-mono text-[11px] tabular-nums">
                TX Power: {m.measuredSsbPowerW.toFixed(3)} W (50% of DSB {m.theoreticalDsbPowerW.toFixed(3)} W)
              </div>
              <div className="font-mono text-[11px] tabular-nums">
                RX Power: {m.receivedPowerW.toFixed(3)} W · Ch Gain g={effGain.toFixed(2)}
              </div>
            </div>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('tx-spectrum')}
                className="inline-flex items-center text-[11px] font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
              >
                Inspect Transmitter &amp; Sidebands Tab →
              </button>
            )}
          </div>
        );

      case 2:
        return (
          <div className="space-y-3">
            <label className="flex cursor-pointer items-center justify-between gap-2 rounded border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700">
              <span>Receiver AGC (Compensate 1/g)</span>
              <input
                type="checkbox"
                checked={params.agcEnabled ?? true}
                onChange={(e) => onParamChange('agcEnabled', e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
            </label>
            <div className="rounded border border-slate-200 bg-white p-2.5 text-xs text-slate-600 space-y-1 font-mono text-[11px] tabular-nums">
              <div>Effective Channel Gain (g): {effGain.toFixed(2)}</div>
              <div>
                Applied AGC Gain: <strong className="text-blue-700">{agcGain.toFixed(2)}×</strong>
              </div>
              <div>
                Recovery Amp Error: {(m.recoveryAmplitudeErrorPct ?? 0).toFixed(1)}%
              </div>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-500">
              Adjust Channel Gain g in the left Communication Channel deck and toggle AGC on/off to see
              gain compensation stabilize the recovered output.
            </p>
          </div>
        );

      case 3:
        return (
          <div className="space-y-3">
            <ControlSlider
              label="LO Amplitude (A'c)"
              value={params.loAmplitude}
              min={0.2}
              max={3.0}
              step={0.1}
              unit="V"
              decimals={2}
              onChange={(v) => onParamChange('loAmplitude', v)}
            />
            <ControlSlider
              label="LO Phase Error (φ)"
              value={params.loPhaseErrorDeg}
              min={-180}
              max={180}
              step={5}
              unit="deg"
              decimals={0}
              helperText={
                sb === 'USB' ? 'm̂ ∝ m·cosφ + m̂_H·sinφ' : 'm̂ ∝ m·cosφ − m̂_H·sinφ'
              }
              onChange={(v) => onParamChange('loPhaseErrorDeg', v)}
            />
            <ControlSlider
              label="LO Frequency Offset (Δf)"
              value={params.loFreqOffsetHz}
              min={-200}
              max={200}
              step={5}
              unit="Hz"
              decimals={0}
              helperText={
                m.shiftedTone2Hz !== null
                  ? `Shifted tones: ${m.shiftedTone1Hz.toFixed(0)} & ${m.shiftedTone2Hz.toFixed(0)} Hz`
                  : `Shifted tone: ${m.shiftedTone1Hz.toFixed(0)} Hz`
              }
              onChange={(v) => onParamChange('loFreqOffsetHz', v)}
            />
          </div>
        );

      case 4:
        return (
          <div className="space-y-3">
            <ControlSlider
              label="LO Phase Error (φ)"
              value={params.loPhaseErrorDeg}
              min={-180}
              max={180}
              step={5}
              unit="deg"
              decimals={0}
              helperText={
                sb === 'USB'
                  ? `m·cos(${params.loPhaseErrorDeg}°) + m̂_H·sin(${params.loPhaseErrorDeg}°)`
                  : `m·cos(${params.loPhaseErrorDeg}°) − m̂_H·sin(${params.loPhaseErrorDeg}°)`
              }
              onChange={(v) => onParamChange('loPhaseErrorDeg', v)}
            />
            <ControlSlider
              label="LO Frequency Offset (Δf)"
              value={params.loFreqOffsetHz}
              min={-200}
              max={200}
              step={5}
              unit="Hz"
              decimals={0}
              helperText={`${sb} tone shift → ${m.shiftedTone1Hz.toFixed(0)}${m.shiftedTone2Hz !== null ? ` & ${m.shiftedTone2Hz.toFixed(0)}` : ''} Hz`}
              onChange={(v) => onParamChange('loFreqOffsetHz', v)}
            />
            <ControlSlider
              label="LO Amplitude (A'c)"
              value={params.loAmplitude}
              min={0.2}
              max={3.0}
              step={0.1}
              unit="V"
              decimals={2}
              onChange={(v) => onParamChange('loAmplitude', v)}
            />
            <div className="rounded border border-slate-200 bg-white p-2.5 font-mono text-[11px] text-slate-600 space-y-1 tabular-nums">
              <div>Input A: SSB-{sb} r(t) (fc = {fc.toFixed(0)} Hz)</div>
              <div>Input B: c_LO(t) ({(fc + params.loFreqOffsetHz).toFixed(1)} Hz)</div>
              <div>
                Sum Product: ~{(2 * fc).toFixed(0)} Hz (removed by Stage 5 LPF)
              </div>
            </div>
          </div>
        );

      case 5:
        return (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  LPF Type
                </label>
                <select
                  value={params.lpfType}
                  onChange={(e) => onParamChange('lpfType', e.target.value as DsbFilterType)}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                >
                  <option value="fir-blackman">Blackman FIR</option>
                  <option value="butterworth">Butterworth IIR</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Filter Order
                </label>
                <select
                  value={params.lpfOrder}
                  onChange={(e) => onParamChange('lpfOrder', Number(e.target.value))}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                >
                  <option value={2}>2nd Order</option>
                  <option value={4}>4th Order</option>
                  <option value={6}>6th Order</option>
                  <option value={8}>8th Order</option>
                </select>
              </div>
            </div>
            <ControlSlider
              label="LPF Cutoff Frequency"
              value={params.lpfCutoffHz}
              min={150}
              max={7500}
              step={50}
              unit="Hz"
              decimals={0}
              onChange={(v) => onParamChange('lpfCutoffHz', v)}
            />
            <div className="rounded border border-slate-200 bg-white p-2.5 font-mono text-[11px] text-slate-600 space-y-1 tabular-nums">
              <div>Message Bandwidth W: {W.toFixed(0)} Hz</div>
              <div>High-Freq Sum 2fc: {(2 * fc).toFixed(0)} Hz</div>
              <div>
                2fc Rejection:{' '}
                {lpfResponse.freqsHz.length > 0
                  ? (() => {
                      const idx2fc = lpfResponse.freqsHz.findIndex((f) => f >= 2 * fc);
                      const mag = idx2fc >= 0 ? lpfResponse.mag[idx2fc] : 0.0001;
                      const db = mag > 1e-6 ? -20 * Math.log10(mag) : 120;
                      return `${db.toFixed(1)} dB`;
                    })()
                  : '—'}
              </div>
            </div>
          </div>
        );

      case 6:
      default:
        return (
          <div className="space-y-3">
            <div className="rounded border border-slate-200 bg-white p-2.5 text-xs text-slate-600 space-y-1.5">
              <div className="font-semibold text-slate-800">Recovery Quality Readout</div>
              <div className="font-mono text-[11px] tabular-nums">
                Correlation ρ = <strong className="text-emerald-700">{m.correlation.toFixed(4)}</strong>
              </div>
              <div className="font-mono text-[11px] tabular-nums">
                MSE = {m.mseV2.toExponential(2)} V² · RMSE = {m.rmseV.toFixed(4)} V
              </div>
              <div className="font-mono text-[11px] tabular-nums">
                Recovered SNR = {m.recoveredSnrDb >= 99 ? '> 95' : m.recoveredSnrDb.toFixed(2)} dB
              </div>
              <div className="font-mono text-[11px] tabular-nums">
                Shifted Tones: {m.shiftedTone1Hz.toFixed(0)} Hz
                {m.shiftedTone2Hz !== null ? ` & ${m.shiftedTone2Hz.toFixed(0)} Hz` : ''}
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
            <p className="text-[11px] leading-relaxed text-slate-500">
              Try φ = 45° or 90° on a Square or Composite message (Experiment 3) to see Hilbert phase
              distortion, or Δf = +50 Hz on 1000 &amp; 3000 Hz (Experiment 4) while toggling USB vs LSB.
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
              TX ({params.method === 'filtering' ? 'BPF Filtering' : 'Hilbert Phase-Shift'} · {sb})
            </span>
            <span className="font-mono text-[11px] text-slate-600">
              {params.method === 'filtering'
                ? `DSB-SC → BPF [${m.effectiveBpfLowHz.toFixed(0)}–${m.effectiveBpfHighHz.toFixed(0)} Hz]`
                : `I: m·cos ${sb === 'USB' ? '−' : '+'} Q: m̂_H·sin (err ${params.phaseShiftErrorDeg}°)`}{' '}
              ({m.sidebandSuppressionDb.toFixed(1)} dB supp.)
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
            <span className="rounded bg-cyan-100 px-2 py-0.5 font-semibold text-cyan-900">
              Channel ({params.channelMode ?? 'impaired'})
            </span>
            <span className="font-mono text-[11px] text-slate-600">
              g={effGain.toFixed(2)} · {params.noiseEnabled ? `SNR ${m.channelSnrDb.toFixed(1)} dB` : 'Noise Off'}
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
            <span className="rounded bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-900">
              3D Coherent SSB Receiver
            </span>
          </div>
          <div className="font-mono text-[11px] text-slate-600 tabular-nums">
            B_SSB={m.ssbBandwidthHz.toFixed(0)} Hz (50% vs DSB) · P_SSB={m.measuredSsbPowerW.toFixed(3)} W
          </div>
        </div>
      </div>

      {/* Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <Radio className="h-4 w-4 text-blue-600" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Interactive 3D SSB-SC Coherent Receiver Laboratory ({sb})
            </h2>
            <p className="text-[11px] text-slate-500">
              Click any instrument on the RF bench or choose a stage below to inspect live signals,
              sideband spectra, Hilbert phase distortion, and tone frequency shifts.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums text-slate-600">
          <span>
            Sideband <strong className="text-sky-700">{sb}</strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            fc <strong className="text-slate-900">{fc.toFixed(0)} Hz</strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            f_LO <strong className="text-teal-700">{(fc + params.loFreqOffsetHz).toFixed(1)} Hz</strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            φ <strong className={hasPhaseErr ? 'text-amber-700' : 'text-slate-900'}>{params.loPhaseErrorDeg}°</strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            ρ <strong className="text-emerald-700">{m.correlation.toFixed(4)}</strong>
          </span>
        </div>
      </div>

      {/* 3D Three.js RF Bench Viewport */}
      <SsbSc3DViewport
        params={params}
        result={result}
        inputSource={inputSource}
        selectedNode={selectedStage}
        isInspecting={isInspecting}
        onSelectNode={handleSelectNode}
      />

      {/* Clickable 6-Stage Hardware Selector Strip */}
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6">
        {SSB_STAGE_IDS.map((id) => {
          const st = getSsbStageInfo(id, params, result, inputSource);
          const active = id === selectedStage;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => handleSelectNode(id, true)}
              className={`flex flex-col items-start rounded-md border px-2.5 py-2 text-left transition-all cursor-pointer ${
                active
                  ? 'border-blue-600 bg-blue-600 text-white shadow-xs ring-2 ring-blue-600/20'
                  : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-white'
              }`}
            >
              <span
                className={`font-mono text-[10px] font-bold ${
                  active ? 'text-blue-100' : 'text-slate-500'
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

      {/* Live SSB Phase Distortion / Frequency Offset Diagnostic Banners */}
      {(hasPhaseErr || hasFreqOffset) && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950 space-y-1">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div className="space-y-0.5">
              {hasPhaseErr && (
                <div>
                  <strong>
                    SSB Phase Error Active (φ = {params.loPhaseErrorDeg}°):
                  </strong>{' '}
                  {isPureHilbert90
                    ? `At φ=${params.loPhaseErrorDeg}° (cosφ=${cosPhi.toFixed(2)}, sinφ=${sinPhi.toFixed(2)}), SSB does NOT produce a DSB-SC amplitude null—instead m̂(t) becomes ±m̂_H(t) (pure 90° Hilbert-transformed waveform at full amplitude!).`
                    : `Recovered signal equals ${cosPhi.toFixed(2)}·m(t) ${sb === 'USB' ? '+' : '−'} (${sinPhi.toFixed(2)})·m̂_H(t), introducing Hilbert phase distortion.`}
                </div>
              )}
              {hasFreqOffset && (
                <div>
                  <strong>
                    LO Frequency Offset Active (Δf = {params.loFreqOffsetHz > 0 ? '+' : ''}
                    {params.loFreqOffsetHz} Hz, {sb}):
                  </strong>{' '}
                  Single-sideband demodulation shifts every tone by{' '}
                  <span className="font-mono">
                    {sb === 'USB' ? 'f_i − Δf' : 'f_i + Δf'}
                  </span>{' '}
                  → recovered tones at{' '}
                  <strong className="font-mono">
                    {m.shiftedTone1Hz.toFixed(0)} Hz
                    {m.shiftedTone2Hz !== null ? ` & ${m.shiftedTone2Hz.toFixed(0)} Hz` : ''}
                  </strong>
                  .
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Stage Inspection Detail Card */}
      <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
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
          </div>
          <span className="rounded border border-slate-200 bg-white px-2.5 py-1 font-mono text-[11px] text-slate-700">
            {stageInfo.equation}
          </span>
        </div>

        {/* Topology Callout (Independent LO / Dual Mixer Inputs) */}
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

        {/* Inputs / Outputs / Learning Guide */}
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
          <div className="rounded border border-slate-200 bg-white p-2.5 text-xs space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              Stage Inputs &amp; Frequency
            </div>
            {stageInfo.inputsDesc.map((line, i) => (
              <div key={i} className="text-[11px] font-medium text-slate-800">
                {line}
              </div>
            ))}
            <div className="pt-0.5 font-mono text-[11px] tabular-nums text-slate-600">
              {stageInfo.inputFreqLabel}
            </div>
            {selectedStage !== 3 && (
              <div className="font-mono text-[11px] tabular-nums text-slate-500">
                In: {stageInfo.inputStats.rmsV.toFixed(3)} Vrms ·{' '}
                {stageInfo.inputStats.powerDbm.toFixed(1)} dBm
              </div>
            )}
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

        {/* 5-Box Live SSB Receiver Telemetry Strip */}
        <div className="grid grid-cols-2 gap-2.5 pt-1 sm:grid-cols-5 font-mono text-[11px] tabular-nums">
          <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
            <div className="text-[10px] text-slate-500">Sideband / Supp.</div>
            <div className="font-semibold text-slate-900">
              {sb} · {m.sidebandSuppressionDb.toFixed(1)} dB
            </div>
          </div>
          <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
            <div className="text-[10px] text-slate-500">Ch Gain / AGC</div>
            <div className="font-semibold text-slate-900">
              g={effGain.toFixed(2)} · {agcGain.toFixed(2)}×
            </div>
          </div>
          <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
            <div className="text-[10px] text-slate-500">LO Phase Error</div>
            <div className={`font-semibold ${hasPhaseErr ? 'text-amber-700' : 'text-slate-900'}`}>
              φ={params.loPhaseErrorDeg}° (cos {cosPhi.toFixed(2)})
            </div>
          </div>
          <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
            <div className="text-[10px] text-slate-500">Shifted Tones (Δf)</div>
            <div className="font-semibold text-indigo-700">
              {m.shiftedTone1Hz.toFixed(0)}
              {m.shiftedTone2Hz !== null ? ` & ${m.shiftedTone2Hz.toFixed(0)}` : ''} Hz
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
            <Sliders className="h-3.5 w-3.5 text-blue-600" />
            <span>Stage {selectedStage} Receiver Controls</span>
          </div>
          {renderStageControls()}
        </div>

        <div className="space-y-4 xl:col-span-8">
          <div className="rounded-md border border-slate-200 bg-white p-2.5">
            <PlotlyChart
              height={255}
              data={timePlotData}
              layout={{
                title: {
                  text: `Stage ${selectedStage} Time-Domain: ${inLabel} vs. ${outLabel}`,
                },
                xaxis: {
                  title: { text: 'Time t (ms)' },
                  ...(selectedStage === 1 || selectedStage === 2 || selectedStage === 3 || selectedStage === 4
                    ? { range: [0, zoomTimeEndMs] }
                    : {}),
                },
                yaxis: { title: { text: 'Amplitude (V)' } },
              }}
            />
          </div>

          <div className="rounded-md border border-slate-200 bg-white p-2.5">
            <PlotlyChart
              height={265}
              data={specPlotData}
              layout={{
                title: {
                  text: `Stage ${selectedStage} Frequency Spectrum: Input vs. Output`,
                },
                xaxis: { title: { text: 'Frequency (Hz)' }, range: [specFMin, specFMax] },
                yaxis: { title: { text: 'Magnitude (V)' }, rangemode: 'tozero' },
                ...(selectedStage === 5
                  ? {
                      yaxis2: {
                        title: { text: '|H_LPF(f)| Gain' },
                        overlaying: 'y',
                        side: 'right',
                        rangemode: 'tozero',
                      },
                    }
                  : {}),
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
