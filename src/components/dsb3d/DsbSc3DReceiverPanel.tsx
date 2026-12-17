import { useEffect, useMemo, useState } from 'react';
import type { Data } from 'plotly.js';
import {
  AlertTriangle,
  ArrowLeft,
  Info,
  Maximize2,
  Radio,
  Sliders,
  Volume2,
} from 'lucide-react';
import { ControlSlider } from '../ControlSlider';
import { PlotlyChart } from '../PlotlyChart';
import { DsbSc3DViewport } from './DsbSc3DViewport';
import { getDsbStageInfo, type DsbNodeId } from './dsbStageMetadata';
import {
  computeDsbLpfFrequencyResponse,
  type DsbAudioPlaybackResult,
  type DsbFilterType,
  type DsbScParams,
  type DsbScResult,
} from '../../dsp/dsbSc';
import { SIGNAL_COLORS } from '../../dsp/signalColors';
import type { SpectrumResult } from '../../dsp/types';

export interface DsbSc3DReceiverPanelProps {
  params: DsbScParams;
  onParamChange: <K extends keyof DsbScParams>(key: K, value: DsbScParams[K]) => void;
  result: DsbScResult;
  inputSource: 'math' | 'audio' | 'video';
  audioPlaybackResult?: DsbAudioPlaybackResult | null;
  onNavigateTab?: (tab: 'carrier-recovery' | 'channel-rx') => void;
}

const DSB_STAGE_IDS: DsbNodeId[] = [1, 2, 3, 4, 5, 6];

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

export function DsbSc3DReceiverPanel({
  params,
  onParamChange,
  result,
  inputSource,
  audioPlaybackResult = null,
  onNavigateTab,
}: DsbSc3DReceiverPanelProps) {
  const [selectedStage, setSelectedStage] = useState<DsbNodeId>(4);
  const [isInspecting, setIsInspecting] = useState(false);

  const m = result.metrics;
  const fc = m.carrierFrequencyHz;
  const W = m.messageBandwidthHz;
  const effGain = m.effectiveChannelGain ?? (params.channelMode === 'ideal' ? 1 : params.channelGain);
  const agcGain = m.agcAppliedGain ?? (params.agcEnabled === false ? 1 : 1 / Math.max(1e-6, effGain));
  const cosPhi = m.theoreticalPhaseScale;
  const isQuadNull = Math.abs(cosPhi) < 0.08;
  const hasFreqBeat = Math.abs(params.loFreqOffsetHz) > 0.05;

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

  const handleSelectNode = (nodeId: DsbNodeId, inspect: boolean) => {
    setSelectedStage(nodeId);
    setIsInspecting(inspect);
  };

  const stageInfo = useMemo(
    () => getDsbStageInfo(selectedStage, params, result, inputSource),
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

  const { inLabel, outLabel, inWave, outWave, specIn, specOut, specFMax, zoomTimeEndMs } =
    useMemo(() => {
      const totalMs = (result.t[result.t.length - 1] ?? 0.16) * 1000;
      const carrierZoomMs = Math.min(totalMs, Math.max(12, (8 / Math.max(50, fc)) * 1000));
      const agcWave = result.agcOutput ?? result.received;

      switch (selectedStage) {
        case 1:
          return {
            inLabel: 'Transmitted DSB-SC s(t)',
            outLabel: 'Received DSB-SC r(t)',
            inWave: result.transmitted,
            outWave: result.received,
            specIn: result.spectrumTransmitted,
            specOut: result.spectrumReceived,
            specFMax: Math.min(m.sampleRateHz * 0.48, fc + Math.max(W * 3.5, 260)),
            zoomTimeEndMs: totalMs,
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
            specFMax: Math.min(m.sampleRateHz * 0.48, fc + Math.max(W * 3.5, 260)),
            zoomTimeEndMs: totalMs,
          };
        case 3:
          return {
            inLabel: `TX Carrier Ref (${fc.toFixed(0)} Hz)`,
            outLabel: `Independent LO c_LO(t) (${(fc + params.loFreqOffsetHz).toFixed(1)} Hz)`,
            inWave: result.carrier,
            outWave: result.localOscillator,
            specIn: undefined,
            specOut: result.spectrumLocalOscillator,
            specFMax: Math.min(m.sampleRateHz * 0.48, fc * 1.8),
            zoomTimeEndMs: carrierZoomMs,
          };
        case 4:
          return {
            inLabel: 'Input A: Received / AGC RF r(t)',
            outLabel: 'Product Mixer y(t) = 2·r(t)·c_LO(t)',
            inWave: agcWave,
            outWave: result.productOutput,
            specIn: result.spectrumReceived,
            specOut: result.spectrumProduct,
            specFMax: Math.min(m.sampleRateHz * 0.48, 2 * fc + Math.max(W * 3.5, 280)),
            zoomTimeEndMs: Math.min(totalMs, Math.max(36, carrierZoomMs * 2)),
          };
        case 5:
          return {
            inLabel: 'Product Mixer Output y(t)',
            outLabel: `Baseband LPF Out (fc=${params.lpfCutoffHz} Hz)`,
            inWave: result.productOutput,
            outWave: result.lpfOutput,
            specIn: result.spectrumProduct,
            specOut: result.spectrumLpf,
            specFMax: Math.min(m.sampleRateHz * 0.48, 2 * fc + Math.max(W * 3.5, 280)),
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
            specFMax: Math.min(
              m.sampleRateHz * 0.48,
              Math.max(params.lpfCutoffHz * 1.8, W * 3.5, 200)
            ),
            zoomTimeEndMs: totalMs,
          };
      }
    }, [selectedStage, result, m, fc, W, agcGain, params.agcEnabled, params.loFreqOffsetHz, params.lpfCutoffHz]);

  const timePlotData = useMemo<Data[]>(() => {
    const N = Math.min(result.t.length, inWave.length, outWave.length);
    const idxs = decimateIndices(N, 1200);
    const xMs = idxs.map((i) => result.t[i] * 1000);
    const traces: Data[] = [];

    if (selectedStage === 3) {
      traces.push({
        x: xMs,
        y: idxs.map((i) => result.carrier[i]),
        type: 'scatter',
        mode: 'lines',
        name: `TX Carrier Ref (${fc.toFixed(0)} Hz)`,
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
      traces.push({
        x: xMs,
        y: idxs.map((i) => result.costasRecoveredCarrier[i] * params.loAmplitude),
        type: 'scatter',
        mode: 'lines',
        name: `Costas Loop Carrier (err ${m.costasFinalPhaseErrDeg.toFixed(1)}°)`,
        line: { color: '#3b82f6', width: 1.4, dash: 'dash' },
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
        name: `Input B: Independent LO c_LO(t)`,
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
    result.carrier,
    result.localOscillator,
    result.costasRecoveredCarrier,
    inWave,
    outWave,
    inLabel,
    outLabel,
    selectedStage,
    fc,
    params.loFreqOffsetHz,
    params.loPhaseErrorDeg,
    params.loAmplitude,
    m.costasFinalPhaseErrDeg,
  ]);

  const specPlotData = useMemo<Data[]>(() => {
    const sIn = sliceSpectrum(specIn, 0, specFMax);
    const sOut = sliceSpectrum(specOut, 0, specFMax);
    const traces: Data[] = [];

    if (sIn.f.length > 0 && selectedStage !== 2) {
      traces.push({
        x: sIn.f,
        y: sIn.a,
        type: 'scatter',
        mode: 'lines',
        name: `Input: ${inLabel}`,
        line: { color: '#94a3b8', width: 1.5, dash: 'dot' },
      });
    }
    if (selectedStage === 4) {
      const sLo = sliceSpectrum(result.spectrumLocalOscillator, 0, specFMax);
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
        name: `Output: ${outLabel}`,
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
        if (f <= specFMax) {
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
    specFMax,
    inLabel,
    outLabel,
    selectedStage,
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
              <div className="font-semibold text-slate-800">Passband Link Telemetry</div>
              <div className="font-mono text-[11px] tabular-nums">
                Channel Mode: <strong className="uppercase">{params.channelMode ?? 'impaired'}</strong> · g ={' '}
                {effGain.toFixed(2)}
              </div>
              <div className="font-mono text-[11px] tabular-nums">
                Carrier Suppression: {m.carrierSuppressionDb.toFixed(0)} dB (Res{' '}
                {m.residualCarrierV.toExponential(1)} V)
              </div>
              <div className="font-mono text-[11px] tabular-nums">
                TX Power: {m.measuredTxPowerW.toFixed(3)} W · RX Power: {m.receivedPowerW.toFixed(3)} W
              </div>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-500">
              Adjust Channel Gain, AWGN SNR, Bandwidth Limit, Phase Disturbance, or Frequency-Selective
              Fading in the left <strong>Communication Channel</strong> panel to observe how channel
              impairments distort r(t) before reception.
            </p>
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
                Recovery Amp Error: {m.recoveryAmplitudeErrorPct.toFixed(1)}%
              </div>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-500">
              Try setting Channel Gain to 0.40 on the left panel, then toggle AGC off and on to see the
              3D analog AGC needle and Stage 6 amplitude error respond immediately.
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
              helperText={`cos(φ) = ${cosPhi.toFixed(3)}`}
              onChange={(v) => onParamChange('loPhaseErrorDeg', v)}
            />
            <ControlSlider
              label="LO Frequency Offset (Δf)"
              value={params.loFreqOffsetHz}
              min={-40}
              max={40}
              step={1}
              unit="Hz"
              decimals={0}
              onChange={(v) => onParamChange('loFreqOffsetHz', v)}
            />
            <div className="rounded border border-slate-200 bg-white p-2.5 text-[11px] text-slate-600 space-y-1">
              <div className="font-semibold text-slate-800">Carrier Recovery Loop Status</div>
              <div className="font-mono tabular-nums">
                Squaring ÷2 Lock: {m.squaringRecoveredFreqHz.toFixed(1)} Hz (
                {params.squaringPhaseFlip180 ? '180° Flipped' : '0° Reference'})
              </div>
              <div className="font-mono tabular-nums">
                Costas Final Error: {m.costasFinalPhaseErrDeg.toFixed(2)}°
              </div>
              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('carrier-recovery')}
                  className="mt-1 inline-flex items-center text-[11px] font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
                >
                  Open Carrier Recovery Loops Tab →
                </button>
              )}
            </div>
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
              helperText={`Baseband scale cos(φ) = ${cosPhi.toFixed(3)}`}
              onChange={(v) => onParamChange('loPhaseErrorDeg', v)}
            />
            <ControlSlider
              label="LO Frequency Offset (Δf)"
              value={params.loFreqOffsetHz}
              min={-40}
              max={40}
              step={1}
              unit="Hz"
              decimals={0}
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
              <div>Input A: r(t) @ fc = {fc.toFixed(0)} Hz</div>
              <div>Input B: c_LO(t) @ {(fc + params.loFreqOffsetHz).toFixed(1)} Hz</div>
              <div>Product Peaks: Baseband [0–{W.toFixed(0)} Hz] &amp; 2fc = {(2 * fc).toFixed(0)} Hz</div>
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
              min={20}
              max={4500}
              step={20}
              unit="Hz"
              decimals={0}
              onChange={(v) => onParamChange('lpfCutoffHz', v)}
            />
            <div className="rounded border border-slate-200 bg-white p-2.5 font-mono text-[11px] text-slate-600 space-y-1 tabular-nums">
              <div>Message Bandwidth W: {W.toFixed(0)} Hz</div>
              <div>Double-Freq Spur 2fc: {(2 * fc).toFixed(0)} Hz</div>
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
                Amp Error = {m.recoveryAmplitudeErrorV.toFixed(3)} V ({m.recoveryAmplitudeErrorPct.toFixed(1)}%)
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
                  <div className="mt-0.5 text-[11px] text-emerald-800">
                    Use the audio playback card above to listen to the coherently recovered audio.
                  </div>
                </div>
              </div>
            )}
            <p className="text-[11px] leading-relaxed text-slate-500">
              Watch the 3D speaker cone excursion and dual-trace oscilloscope screen respond live as you
              adjust LO phase φ, frequency offset Δf, channel SNR, or AGC.
            </p>
          </div>
        );
    }
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
      {/* Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <Radio className="h-4 w-4 text-blue-600" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Interactive 3D DSB-SC Coherent Receiver Laboratory
            </h2>
            <p className="text-[11px] text-slate-500">
              Click any instrument on the RF bench or choose a stage below to inspect live waveforms,
              spectra, carrier synchronization, and LPF rejection.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums text-slate-600">
          <span>
            fc <strong className="text-slate-900">{fc.toFixed(0)} Hz</strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            f_LO <strong className="text-teal-700">{(fc + params.loFreqOffsetHz).toFixed(1)} Hz</strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            cos(φ){' '}
            <strong className={isQuadNull ? 'text-rose-600' : 'text-indigo-700'}>
              {cosPhi.toFixed(3)}
            </strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            LPF <strong className="text-slate-900">{params.lpfCutoffHz} Hz</strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            ρ <strong className="text-emerald-700">{m.correlation.toFixed(4)}</strong>
          </span>
        </div>
      </div>

      {/* 3D Three.js RF Bench Viewport */}
      <DsbSc3DViewport
        params={params}
        result={result}
        inputSource={inputSource}
        selectedNode={selectedStage}
        isInspecting={isInspecting}
        onSelectNode={handleSelectNode}
      />

      {/* Clickable 6-Stage Hardware Selector Strip */}
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6">
        {DSB_STAGE_IDS.map((id) => {
          const st = getDsbStageInfo(id, params, result, inputSource);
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

      {/* Live Quadrature Null or Frequency Offset Warning Banner */}
      {(isQuadNull || hasFreqBeat) && (
        <div
          className={`flex items-start gap-2.5 rounded-md border px-3 py-2 text-xs ${
            isQuadNull
              ? 'border-rose-200 bg-rose-50 text-rose-900'
              : 'border-amber-200 bg-amber-50 text-amber-900'
          }`}
        >
          <AlertTriangle
            className={`mt-0.5 h-4 w-4 shrink-0 ${isQuadNull ? 'text-rose-600' : 'text-amber-600'}`}
          />
          <div>
            <div className="font-semibold">
              {isQuadNull
                ? `Quadrature Null Active (φ = ${params.loPhaseErrorDeg}° → cos(φ) = ${cosPhi.toFixed(3)})`
                : `LO Frequency Drift Active (Δf = ${params.loFreqOffsetHz > 0 ? '+' : ''}${params.loFreqOffsetHz} Hz)`}
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed">
              {isQuadNull
                ? 'Because the Local Oscillator is 90° out of phase with the incoming DSB-SC carrier, coherent multiplication pushes all baseband energy to 0 V while leaving only the 2·fc term (rejected by the LPF). Stage 6 output and speaker motion vanish.'
                : `Coherent product demodulation produces a slow cos(2π·${params.loFreqOffsetHz}·t) envelope beat that periodically attenuates and inverts the polarity of recovered m̂(t).`}
            </p>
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

        {/* 5-Box Live Receiver Metrics Strip */}
        <div className="grid grid-cols-2 gap-2.5 pt-1 sm:grid-cols-5 font-mono text-[11px] tabular-nums">
          <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
            <div className="text-[10px] text-slate-500">Ch Gain / AGC</div>
            <div className="font-semibold text-slate-900">
              g={effGain.toFixed(2)} · {agcGain.toFixed(2)}×
            </div>
          </div>
          <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
            <div className="text-[10px] text-slate-500">Phase Scale cos(φ)</div>
            <div className={`font-semibold ${isQuadNull ? 'text-rose-600' : 'text-slate-900'}`}>
              {cosPhi.toFixed(3)} ({params.loPhaseErrorDeg}°)
            </div>
          </div>
          <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
            <div className="text-[10px] text-slate-500">Squaring ÷2 Lock</div>
            <div className="font-semibold text-slate-900">
              {m.squaringRecoveredFreqHz.toFixed(1)} Hz
            </div>
          </div>
          <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
            <div className="text-[10px] text-slate-500">Costas Settled φ_e</div>
            <div className="font-semibold text-teal-700">
              {m.costasFinalPhaseErrDeg.toFixed(2)}°
            </div>
          </div>
          <div className="rounded bg-white px-2.5 py-1.5 border border-slate-200">
            <div className="text-[10px] text-slate-500">Output ρ / MSE</div>
            <div className="font-semibold text-emerald-700">
              {m.correlation.toFixed(3)} · {m.mseV2.toExponential(1)}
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
                  ...(selectedStage === 3 || selectedStage === 4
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
                xaxis: { title: { text: 'Frequency (Hz)' }, range: [0, specFMax] },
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
