import type { PmParams, PmSimulationResult } from '../../dsp/pm';

export type PmNodeId = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface PmSignalStats {
  rmsV: number;
  peakV: number;
  powerDbm: number;
}

export interface PmStageMetadata {
  id: PmNodeId;
  code: string;
  shortTitle: string;
  title: string;
  accentHex: string;
  inputsDesc: string[];
  outputsDesc: string[];
  inputFreqLabel: string;
  outputFreqLabel: string;
  equation: string;
  beginnerExplanation: string;
  parameterEffects: string;
  topologyCallout?: {
    title: string;
    detail: string;
  };
  inputStats: PmSignalStats;
  outputStats: PmSignalStats;
}

export function computePmStats(samples: ArrayLike<number> | undefined): PmSignalStats {
  if (!samples || samples.length === 0) {
    return { rmsV: 0, peakV: 0, powerDbm: -120 };
  }
  const n = samples.length;
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const v = samples[i];
    sumSq += v * v;
    const av = Math.abs(v);
    if (av > peak) peak = av;
  }
  const rmsV = Math.sqrt(sumSq / n);
  const powerW = (rmsV * rmsV) / 50;
  const powerDbm = powerW > 1e-15 ? 10 * Math.log10(powerW * 1000) : -120;
  return { rmsV, peakV: peak, powerDbm };
}

export function formatPmFreq(hz: number): string {
  const abs = Math.abs(hz);
  if (abs >= 1e6) return `${(hz / 1e6).toFixed(2)} MHz`;
  if (abs >= 1e3) return `${(hz / 1e3).toFixed(2)} kHz`;
  return `${hz.toFixed(1)} Hz`;
}

export function getPmStageInfo(
  nodeId: PmNodeId,
  params: PmParams,
  result: PmSimulationResult,
  inputSource: 'math' | 'audio' | 'video'
): PmStageMetadata {
  const m = result.metrics;
  const fc = m.carrierFrequencyHz;
  const W = m.messageBandwidthHz;
  const srcDesc =
    inputSource === 'audio'
      ? 'uploaded/sampled audio'
      : inputSource === 'video'
        ? 'video luminance scanline'
        : 'mathematical waveform';

  switch (nodeId) {
    case 1:
      return {
        id: 1,
        code: 'STAGE 1',
        shortTitle: 'RX PM Input r(t)',
        title: 'Stage 1 — Received PM Signal Front-End r(t)',
        accentHex: '#38bdf8',
        inputsDesc: [
          `Channel-impaired PM signal r(t) carrying ${srcDesc} (${m.isNarrowband ? 'Narrowband βp<0.3' : `Wideband βp=${m.pmModulationIndex.toFixed(2)}`})`,
        ],
        outputsDesc: [
          `Phase-modulated carrier Δθ(t) = kp·m(t) passed to Stage 2 Limiter`,
        ],
        inputFreqLabel: `fc = ${formatPmFreq(fc)}, Peak Δφ = ±${m.peakPhaseDeviationRad.toFixed(2)} rad, Δf_p = ±${m.peakFrequencyDeviationHz.toFixed(1)} Hz`,
        outputFreqLabel: `Carson B_PM = ${formatPmFreq(m.carsonBandwidthHz)} (Meas ${formatPmFreq(m.measuredBandwidthHz)})`,
        equation: 'r(t) = g·Ac cos[2πfct + kp·m(t) + φc + Δφ] + n(t)',
        beginnerExplanation:
          'In Phase Modulation (PM), instantaneous phase offset θ(t) varies directly in proportion to your message m(t), whereas instantaneous frequency offset depends on its derivative dm/dt. Channel AWGN adds both amplitude fluctuations and random phase jitter.',
        parameterEffects:
          `Sensitivity kp = ${m.kpRadPerV.toFixed(2)} rad/V yields peak phase swing ±${m.peakPhaseDeviationRad.toFixed(2)} rad and peak derivative frequency swing ±${m.peakFrequencyDeviationHz.toFixed(1)} Hz across ${m.besselSignificantSidebandPairs} significant Bessel pairs.`,
        inputStats: computePmStats(result.pmSignal),
        outputStats: computePmStats(result.received),
      };

    case 2:
      return {
        id: 2,
        code: 'STAGE 2',
        shortTitle: params.limiterEnabled ? 'Amp Limiter (ON)' : 'Amp Limiter (BYPASS)',
        title: 'Stage 2 — Hard Amplitude Limiter & Envelope Normalizer',
        accentHex: params.limiterEnabled ? '#60a5fa' : '#f59e0b',
        inputsDesc: ['Received PM signal r(t) with channel amplitude noise'],
        outputsDesc: [
          params.limiterEnabled
            ? 'Amplitude-normalized r_lim(t) fed to PLL Phase Detector & Alt Freq Branch'
            : 'Bypassed r(t) forwarded directly with raw amplitude fluctuations',
        ],
        inputFreqLabel: `Pre-limiter Env Var = ${m.envelopeBeforeLimiterVarPct.toFixed(2)}%`,
        outputFreqLabel: params.limiterEnabled
          ? `Post-limiter Env Var = ${m.envelopeAfterLimiterVarPct.toFixed(2)}%`
          : `BYPASSED (Env Var ${m.envelopeAfterLimiterVarPct.toFixed(2)}%)`,
        equation: params.limiterEnabled
          ? 'r_lim(t) = Ac · normalize(r(t))  ⇒  constant envelope'
          : 'r_lim(t) = r(t)   [Limiter Bypassed]',
        beginnerExplanation:
          'Just like FM, an ideal PM waveform has a constant amplitude envelope. Stripping amplitude noise here prevents gain variations from modulating the PLL Phase Detector error signal or biasing the alternative Frequency Detector.',
        parameterEffects: params.limiterEnabled
          ? `Active Limiter drops envelope variation from ${m.envelopeBeforeLimiterVarPct.toFixed(2)}% to ${m.envelopeAfterLimiterVarPct.toFixed(2)}%.`
          : 'Bypassed: amplitude perturbations travel into both Stage 3 (PLL Phase Detector) and Stage 7 (Frequency Detector).',
        topologyCallout: !params.limiterEnabled
          ? {
              title: 'Limiter Bypass Cable Active',
              detail:
                'When Amplitude Limiter is disabled, the amber bypass coax routes raw r(t) straight into the PLL Phase Detector and alternative Frequency Detector branch.',
            }
          : undefined,
        inputStats: computePmStats(result.received),
        outputStats: computePmStats(result.limitedSignal),
      };

    case 3:
      return {
        id: 3,
        code: 'STAGE 3',
        shortTitle: 'PLL Phase Det.',
        title: 'Stage 3 — PLL Phase Detector (Coherent Phase Comparison)',
        accentHex: '#818cf8',
        inputsDesc: [
          'Input A: Limited PM Signal r_lim(t)',
          'Input B: PLL Tracked VCO Carrier c_track(t)',
        ],
        outputsDesc: [
          'Instantaneous Phase Error Signal e_PD(t) fed to Stage 4 Loop Filter',
        ],
        inputFreqLabel: `Carrier fc = ${formatPmFreq(fc)} · Track ±${params.pllTrackingRangeHz} Hz`,
        outputFreqLabel: `Phase Det Out e_PD(t) (Peak ${computePmStats(result.pllPhaseDetectorOut).peakV.toFixed(3)} V)`,
        equation: 'e_PD(t) ∝ sin( θ_rx(t) − θ_track(t) ) ≈ θ_rx(t) − θ_track(t)',
        beginnerExplanation:
          'The PLL Phase Detector mixes the incoming limited PM carrier against the locally tracked VCO quadrature carrier from Stage 5. Whenever the incoming phase leads or lags the locked carrier reference, the phase detector generates a signed error voltage proportional to the phase difference.',
        parameterEffects:
          `If channel frequency offset (${params.channelFreqOffsetHz} Hz) stays inside the ±${params.pllTrackingRangeHz} Hz range, the tracked carrier locks smoothly and e_PD(t) tracks rapid phase transitions cleanly.`,
        topologyCallout: {
          title: 'Two Distinct Inputs: Limited PM RF + Tracked Carrier Feedback',
          detail:
            'Stage 3 compares r_lim(t) against the VCO feedback carrier returned from Stage 5—completing the closed Phase-Locked Loop.',
        },
        inputStats: computePmStats(result.limitedSignal),
        outputStats: computePmStats(result.pllPhaseDetectorOut),
      };

    case 4:
      return {
        id: 4,
        code: 'STAGE 4',
        shortTitle: 'PLL Loop Filter',
        title: 'Stage 4 — Type-2 PLL Loop Filter (PI Integrator Control)',
        accentHex: '#2dd4bf',
        inputsDesc: ['Phase Detector error signal e_PD(t) (contains baseband error + 2fc ripple)'],
        outputsDesc: ['Smoothed Loop Filter steering output v_LF(t) driving Stage 5 VCO/Phase Tracker'],
        inputFreqLabel: `Loop BW fn = ${params.pllBandwidthHz} Hz · Gain = ${params.pllLoopGain.toFixed(1)}×`,
        outputFreqLabel: `Steady-State Phase Err = ${m.pllSteadyStatePhaseErrDeg.toFixed(2)}°`,
        equation: 'v_LF(t) = Kp·e_PD(t) + Ki·∫e_PD(τ)dτ  (LPF fn, ζ = 0.707)',
        beginnerExplanation:
          'A Type-2 proportional-integral Loop Filter removes high-frequency 2fc mixer ripple and random noise bursts above the loop bandwidth fn, while accumulating phase error to cancel static carrier frequency offsets Δf.',
        parameterEffects:
          `Increasing Loop Bandwidth (${params.pllBandwidthHz} Hz) speeds up phase tracking for sharp edges or high-frequency tones, while lowering fn smooths channel noise at the risk of lag or cycle slips.`,
        inputStats: computePmStats(result.pllPhaseDetectorOut),
        outputStats: computePmStats(result.pllLoopFilterOut),
      };

    case 5:
      return {
        id: 5,
        code: 'STAGE 5',
        shortTitle: m.pllLocked ? 'Phase Track (LOCK)' : 'Phase Track (SLIP)',
        title: 'Stage 5 — PLL Tracked Carrier & Unwrapped Phase Recovery',
        accentHex: m.pllLocked ? '#14b8a6' : '#f43f5e',
        inputsDesc: ['Smoothed Loop Filter control signal v_LF(t)'],
        outputsDesc: [
          'Tracked VCO carrier c_track(t) fed back to Phase Detector + unwrapped tracked phase Δθ̂(t)',
        ],
        inputFreqLabel: `Track Range ±${params.pllTrackingRangeHz} Hz · Ref Offset ${params.channelFreqOffsetHz} Hz`,
        outputFreqLabel: m.pllLocked
          ? `LOCKED · Phase Est Err ${m.phaseEstimationErrorRadRms.toFixed(3)} rad RMS`
          : `UNLOCKED / CYCLE SLIP · Err ${m.phaseEstimationErrorRadRms.toFixed(3)} rad RMS`,
        equation: 'Δθ̂(t) = unwrap(θ_track(t)) − θ_dc   ⇒   m̂_PLL(t) = LPF{ Δθ̂(t) / kp }',
        beginnerExplanation:
          'As the VCO carrier stays phase-locked to the carrier mean frequency, subtracting the tracked reference phase from the received phase directly yields the phase deviation Δθ̂(t) = kp·m(t)—recovering PM phase directly without requiring an external integrator!',
        parameterEffects:
          `Estimated RMS phase error is ${m.phaseEstimationErrorRadRms.toFixed(3)} rad (${m.pllSteadyStatePhaseErrDeg.toFixed(2)}° steady-state). If channel Δf exceeds ±${params.pllTrackingRangeHz} Hz, lock breaks and recovered phase drifts rapidly.`,
        topologyCallout: {
          title: 'Closed-Loop PLL Feedback & Direct Phase Recovery',
          detail: m.pllLocked
            ? 'Gold feedback coax returns Tracked Carrier c_track(t) to Stage 3 Phase Detector while forwarding tracked phase Δθ̂(t) to Stage 6.'
            : 'Cycle slip / unlock alert! Tracked carrier cannot follow frequency offset or noise—widen PLL Tracking Range or Bandwidth.',
        },
        inputStats: computePmStats(result.pllLoopFilterOut),
        outputStats: computePmStats(result.pllTrackedPhaseDevRad),
      };

    case 6:
      return {
        id: 6,
        code: 'STAGE 6',
        shortTitle: 'Recovered PM Scope',
        title: 'Stage 6 — Recovered PM Message Scope & Fidelity Monitor (PLL)',
        accentHex: '#10b981',
        inputsDesc: [`Post-detection LPF output from PLL Phase Recovery (cutoff ${params.lpfCutoffHz} Hz)`],
        outputsDesc: [
          `Recovered PM message m̂_PLL(t) vs original m(t) (ρ = ${m.correlation.toFixed(4)}, SNR = ${m.recoveredSnrDb >= 99 ? '>95' : m.recoveredSnrDb.toFixed(1)} dB)`,
        ],
        inputFreqLabel: `Message Bandwidth W = ${formatPmFreq(W)} · LPF ${params.lpfCutoffHz} Hz`,
        outputFreqLabel: `MSE ${m.mseV2.toExponential(2)} V² · RMSE ${m.rmseV.toFixed(4)} V`,
        equation: 'm̂_PLL(t) = LPF{ Δθ̂(t) } / kp  ≈  m(t)',
        beginnerExplanation:
          'This final dual-trace scope overlays the PLL-recovered message m̂_PLL(t) (emerald) directly over the original transmitted message m(t) (gold). Because PLL phase tracking measures phase directly, it preserves DC baseline and square-wave flat tops far better than integrating an FM discriminator.',
        parameterEffects:
          `Compare Stage 6 PLL recovery (ρ=${m.correlation.toFixed(4)}, RMSE=${m.rmseV.toFixed(4)} V) with Stage 7 Frequency Detector + Integrator (ρ=${m.freqIntCorrelation.toFixed(4)}, RMSE=${m.freqIntRmseV.toFixed(4)} V).`,
        inputStats: computePmStats(result.message),
        outputStats: computePmStats(result.recoveredMessagePll),
      };

    case 7:
    default:
      return {
        id: 7,
        code: 'ALT PATH',
        shortTitle: 'Freq Det + Integrator',
        title: 'Alternative PM Demodulator — Frequency Detector + Integrator Comparison Branch',
        accentHex: '#f59e0b',
        inputsDesc: ['Parallel tap from Stage 2 Limited PM Signal r_lim(t)'],
        outputsDesc: [
          '1) Raw Freq Detector f_dev(t) → 2) Raw Integrator (shows DC drift!) → 3) DC-Blocked Integrator m̂_FreqInt(t)',
        ],
        inputFreqLabel: `Derivative Frequency Swing Δf_p = ±${m.peakFrequencyDeviationHz.toFixed(1)} Hz`,
        outputFreqLabel: `Freq+Int ρ = ${m.freqIntCorrelation.toFixed(4)} vs PLL ρ = ${m.correlation.toFixed(4)}`,
        equation: 'fi(t) − fc = (kp/2π)·dm/dt  ⇒  m̂_Alt(t) = (2π/kp) ∫(fi(t) − fc) dt',
        beginnerExplanation:
          'Mathematically, instantaneous frequency deviation in PM is the time-derivative of phase! So an FM discriminator followed by an analog integrator can demodulate PM—however, any tiny carrier offset or noise accumulates inside the integrator as a slow DC drift ramp.',
        parameterEffects:
          `Try Guided Experiment "Alt. Freq Detector + Integrator (Drift)" or add a tiny Carrier Freq Offset! Raw integration (amber dashed) drifts linearly upward/downward, whereas PLL Phase Recovery (Stage 6) locks phase directly with RMSE ${m.rmseV.toFixed(4)} V vs Freq+Int RMSE ${m.freqIntRmseV.toFixed(4)} V.`,
        topologyCallout: {
          title: 'Parallel Comparison Branch vs Primary PLL Chain',
          detail:
            'This auxiliary instrument runs simultaneously alongside the PLL bench on Stage 2 output so you can compare direct PLL phase recovery against classical FM-discriminator + integration.',
        },
        inputStats: computePmStats(result.freqDetectorHz),
        outputStats: computePmStats(result.recoveredMessageFreqInt),
      };
  }
}
