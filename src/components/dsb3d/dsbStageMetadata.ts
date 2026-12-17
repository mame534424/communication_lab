import type { DsbScParams, DsbScResult } from '../../dsp/dsbSc';

export type DsbNodeId = 1 | 2 | 3 | 4 | 5 | 6;

export interface DsbSignalStats {
  rmsV: number;
  peakV: number;
  powerDbm: number;
}

export interface DsbStageInfo {
  id: DsbNodeId;
  code: string;
  shortTitle: string;
  title: string;
  accentCss: string;
  accentHex: number;
  inputsDesc: string[];
  outputsDesc: string[];
  inputFreqLabel: string;
  outputFreqLabel: string;
  inputStats: DsbSignalStats;
  outputStats: DsbSignalStats;
  equation: string;
  beginnerExplanation: string;
  parameterEffects: string;
  topologyCallout?: {
    title: string;
    detail: string;
  };
}

export function computeDsbStats(arr: ArrayLike<number> | undefined): DsbSignalStats {
  if (!arr || arr.length === 0) {
    return { rmsV: 0, peakV: 0, powerDbm: -120 };
  }
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    const av = v < 0 ? -v : v;
    if (av > peak) peak = av;
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / arr.length);
  const powerW = (rms * rms) / 50;
  const powerDbm = powerW > 1e-15 ? 10 * Math.log10(powerW * 1000) : -120;
  return { rmsV: rms, peakV: peak, powerDbm };
}

export function formatDsbFreq(hz: number): string {
  const abs = Math.abs(hz);
  if (abs >= 1000) return `${(hz / 1000).toFixed(2)} kHz`;
  return `${hz.toFixed(1)} Hz`;
}

export function getDsbStageInfo(
  nodeId: DsbNodeId,
  params: DsbScParams,
  result: DsbScResult,
  inputSource: 'math' | 'audio' | 'video'
): DsbStageInfo {
  const m = result.metrics;
  const fc = m.carrierFrequencyHz;
  const W = m.messageBandwidthHz;
  const rxStats = computeDsbStats(result.received);
  const agcStats = computeDsbStats(result.agcOutput ?? result.received);
  const loStats = computeDsbStats(result.localOscillator);
  const prodStats = computeDsbStats(result.productOutput);
  const lpfStats = computeDsbStats(result.lpfOutput);
  const recStats = computeDsbStats(result.recoveredMessage);

  const effGain = m.effectiveChannelGain ?? (params.channelMode === 'ideal' ? 1 : params.channelGain);
  const agcGain = m.agcAppliedGain ?? (params.agcEnabled === false ? 1 : 1 / Math.max(1e-6, effGain));
  const agcActive = params.agcEnabled !== false;
  const loFreq = fc + params.loFreqOffsetHz;
  const cosPhi = m.theoreticalPhaseScale;
  const isQuadNull = Math.abs(cosPhi) < 0.08;
  const hasFreqBeat = Math.abs(params.loFreqOffsetHz) > 0.01;

  const syncSummary = isQuadNull
    ? 'QUADRATURE NULL ACTIVE (cos(±90°) ≈ 0) — baseband recovery collapses to ~0 V!'
    : hasFreqBeat
      ? `FREQUENCY OFFSET BEATING (Δf = ${params.loFreqOffsetHz} Hz) — envelope beats every ${(500 / Math.max(0.1, Math.abs(params.loFreqOffsetHz))).toFixed(1)} ms with polarity inversions.`
      : `Phase scale cos(${params.loPhaseErrorDeg}°) = ${cosPhi.toFixed(3)} (${(Math.abs(cosPhi) * 100).toFixed(1)}% amplitude).`;

  switch (nodeId) {
    case 1:
      return {
        id: 1,
        code: 'STAGE 1',
        shortTitle: 'Received DSB-SC',
        title: 'Stage 1 — Received DSB-SC Passband Signal r(t)',
        accentCss: '#38bdf8',
        accentHex: 0x38bdf8,
        inputsDesc: [
          `Passband RF Wave from Communication Channel (${params.channelMode ?? 'impaired'} mode)`,
          `Channel Gain g=${effGain.toFixed(2)} · Phase Dist=${params.channelPhaseDisturbanceDeg.toFixed(0)}°${params.noiseEnabled ? ` · AWGN SNR=${m.channelSnrDb.toFixed(1)} dB` : ' · Noise Off'}`,
        ],
        outputsDesc: ['Received DSB-SC r(t) → Stage 2 (Receiver AGC)'],
        inputFreqLabel: `Carrier fc=${formatDsbFreq(fc)} (Suppressed: ${m.carrierSuppressionDb.toFixed(0)} dB)`,
        outputFreqLabel: `LSB [${m.lsbRangeHz[0].toFixed(0)}–${m.lsbRangeHz[1].toFixed(0)}] & USB [${m.usbRangeHz[0].toFixed(0)}–${m.usbRangeHz[1].toFixed(0)}] Hz`,
        inputStats: computeDsbStats(result.transmitted),
        outputStats: rxStats,
        equation: 'r(t) = g · Ac · m(t) · cos(2πfct + φc) + n(t)',
        beginnerExplanation:
          'Unlike standard AM, DSB-SC suppresses the carrier tone at fc so all transmitted power sits symmetrically in the Lower Sideband (fc − fm) and Upper Sideband (fc + fm). Notice how the waveform flips phase whenever m(t) crosses zero.',
        parameterEffects:
          'Channel gain scales r(t) amplitude; enabling AWGN, bandwidth limiting, phase disturbance, or frequency-selective fading visibly distorts r(t) and its sidebands before detection.',
      };
    case 2:
      return {
        id: 2,
        code: 'STAGE 2',
        shortTitle: 'Receiver AGC',
        title: 'Stage 2 — Receiver Automatic Gain Control (AGC)',
        accentCss: '#60a5fa',
        accentHex: 0x60a5fa,
        inputsDesc: [`Received RF r(t) (${rxStats.rmsV.toFixed(3)} Vrms)`],
        outputsDesc: [
          agcActive
            ? `Gain-Compensated RF (G_AGC = ${agcGain.toFixed(2)}×) → Stage 4 (Product Detector)`
            : 'Uncompensated RF (AGC Disabled, 1.00×) → Stage 4 (Product Detector)',
        ],
        inputFreqLabel: `In Level ${rxStats.rmsV.toFixed(3)} Vrms (${rxStats.powerDbm.toFixed(1)} dBm)`,
        outputFreqLabel: `AGC ${agcActive ? 'ENABLED' : 'BYPASSED'} · Applied Gain ${agcGain.toFixed(2)}×`,
        inputStats: rxStats,
        outputStats: agcStats,
        equation: 'G_AGC = 1 / g   (compensates channel attenuation g when enabled)',
        beginnerExplanation:
          'Channel attenuation g weakens the incoming signal. When Receiver AGC is enabled, it scales the demodulator gain by 1/g so the recovered message keeps the correct voltage amplitude regardless of channel path loss.',
        parameterEffects:
          'Toggle Receiver AGC on/off while changing Channel Gain (e.g., g = 0.4) to see AGC stabilize the recovered output level versus leaving it attenuated.',
      };
    case 3:
      return {
        id: 3,
        code: 'STAGE 3',
        shortTitle: 'Local Oscillator',
        title: 'Stage 3 — Independent Local Oscillator & Carrier Recovery',
        accentCss: '#14b8a6',
        accentHex: 0x14b8a6,
        inputsDesc: [
          'Internal Receiver Reference Synthesizer (No Received RF Input)',
          `Costas Settled Error: ${m.costasFinalPhaseErrDeg.toFixed(2)}° · Squaring ÷2: ${m.squaringRecoveredFreqHz.toFixed(1)} Hz`,
        ],
        outputsDesc: [
          `Pure LO Carrier c_LO(t) = ${params.loAmplitude.toFixed(2)}·cos(2π·${loFreq.toFixed(1)}t + ${params.loPhaseErrorDeg}°) → Mixer Input B`,
        ],
        inputFreqLabel: 'Self-Generated Carrier (Separate Signal Path)',
        outputFreqLabel: `f_LO=${formatDsbFreq(loFreq)} (Δf=${params.loFreqOffsetHz >= 0 ? '+' : ''}${params.loFreqOffsetHz} Hz, φ=${params.loPhaseErrorDeg}°)` ,
        inputStats: { rmsV: 0, peakV: 0, powerDbm: -120 },
        outputStats: loStats,
        equation: "c_LO(t) = A'c · cos(2π(fc + Δf)t + φ)",
        beginnerExplanation:
          'Because DSB-SC transmits no carrier tone, the receiver must generate its own local reference carrier c_LO(t) on an independent path. In practice, carrier recovery loops (Costas Loop or Squaring Loop) lock this oscillator to the incoming signal phase.',
        parameterEffects:
          `${syncSummary} Changing LO Amplitude scales mixer output; changing LO Phase Error φ or Frequency Offset Δf directly shifts c_LO(t) relative to the transmitted carrier.`,
        topologyCallout: {
          title: 'Physically Independent Signal Path (No Received RF Input)',
          detail:
            'Observe on the 3D bench that the received DSB-SC signal never enters the Local Oscillator. The LO sits on its own rear synthesizer branch and sends c_LO(t) via a dedicated teal cable into Input B of the Product Detector.',
        },
      };
    case 4:
      return {
        id: 4,
        code: 'STAGE 4',
        shortTitle: 'Product Detector',
        title: 'Stage 4 — Coherent Product Detector / Mixer (2 · r(t) · c_LO(t))',
        accentCss: '#818cf8',
        accentHex: 0x818cf8,
        inputsDesc: [
          `Input A (RF Path): Received DSB-SC r(t) (${rxStats.rmsV.toFixed(3)} Vrms @ fc=${fc} Hz)`,
          `Input B (LO Path): Local Oscillator c_LO(t) (${loStats.rmsV.toFixed(3)} Vrms @ ${loFreq.toFixed(1)} Hz)`,
        ],
        outputsDesc: [
          `Product Output y(t) = 2·r(t)·c_LO(t) (Baseband [0..${W.toFixed(0)} Hz] + High-Freq 2fc≈${(2 * fc).toFixed(0)} Hz) → Stage 5 (LPF)`,
        ],
        inputFreqLabel: `RF (${fc}±${W.toFixed(0)} Hz) × LO (${loFreq.toFixed(1)} Hz)`,
        outputFreqLabel: `Baseband [0–${W.toFixed(0)} Hz] + 2fc [${(2 * fc - W).toFixed(0)}–${(2 * fc + W).toFixed(0)} Hz]`,
        inputStats: rxStats,
        outputStats: prodStats,
        equation: "y(t) = 2·r(t)·c_LO(t) = g·Ac·A'c·m(t)[cos(2πΔft+φ) + cos(4πfct+2πΔft+φ)]",
        beginnerExplanation:
          'Multiplying the DSB-SC signal by the local oscillator shifts the spectrum both down to baseband (containing the original message!) and up to 2·fc (twice the carrier frequency, which must be removed by the LPF).',
        parameterEffects:
          `${syncSummary} At φ = 90°, the baseband term vanishes completely leaving only the high-frequency 2·fc component!`,
        topologyCallout: {
          title: 'Two Distinct Coaxial Inputs Entering the Multiplier Ring',
          detail:
            'Look at the Product Detector ports: Input A arrives from the left carrying modulated DSB-SC r(t) through the AGC unit, while Input B arrives from the rear Local Oscillator carrying pure c_LO(t).',
        },
      };
    case 5:
      return {
        id: 5,
        code: 'STAGE 5',
        shortTitle: 'Baseband LPF',
        title: 'Stage 5 — Baseband Low-Pass Filter (Removes 2·fc)',
        accentCss: '#2dd4bf',
        accentHex: 0x2dd4bf,
        inputsDesc: [`Product Mixer Output y(t) (Baseband + 2fc ≈ ${(2 * fc).toFixed(0)} Hz)`],
        outputsDesc: [
          `Filtered Baseband m̂_lpf(t) (Cutoff ${params.lpfCutoffHz} Hz, ${params.lpfType}) → Stage 6`,
          `Attenuated 2fc Component (~${(2 * fc).toFixed(0)} Hz rejected)`,
        ],
        inputFreqLabel: `Mix Spectrum (Baseband + 2fc=${(2 * fc).toFixed(0)} Hz)`,
        outputFreqLabel: `Passband 0–${params.lpfCutoffHz} Hz (${params.lpfOrder}-pole ${params.lpfType})`,
        inputStats: prodStats,
        outputStats: lpfStats,
        equation: 'm̂_lpf(t) = LPF{ 2·r(t)·c_LO(t) } ≈ g·Ac·A\'c·m(t)·cos(2πΔft + φ)',
        beginnerExplanation:
          'Passes all low-frequency baseband message components below the cutoff frequency while strongly attenuating the double-frequency 2·fc mixer product generated by coherent multiplication.',
        parameterEffects:
          'Raising Filter Order sharpens the stopband roll-off against 2·fc; setting Cutoff below message bandwidth W clips high message frequencies, while setting it too high near 2·fc leaks carrier ripple.',
      };
    case 6:
    default:
      return {
        id: 6,
        code: 'STAGE 6',
        shortTitle: 'Recovered Output',
        title: 'Stage 6 — Recovered Message Scope & Output Speaker',
        accentCss: '#10b981',
        accentHex: 0x10b981,
        inputsDesc: [
          `LPF Output m̂_lpf(t) (${agcActive ? 'AGC-Normalized' : 'Uncompensated'})`,
          `Reference Original m(t) (${inputSource.toUpperCase()} Source)`,
        ],
        outputsDesc: [
          `Recovered Message m̂(t) · ρ=${m.correlation.toFixed(4)} · MSE=${m.mseV2.toExponential(2)} V²`,
        ],
        inputFreqLabel: `LPF Baseband ≤ ${params.lpfCutoffHz} Hz`,
        outputFreqLabel: `SNR ${m.recoveredSnrDb >= 99 ? '>95' : m.recoveredSnrDb.toFixed(1)} dB · Amp Err ${m.recoveryAmplitudeErrorPct.toFixed(1)}%`,
        inputStats: computeDsbStats(result.message),
        outputStats: recStats,
        equation: 'm̂(t) = m̂_lpf(t) / (G_norm)  →  cos(φ)=1 ideal, cos(90°)=0 null',
        beginnerExplanation:
          'Compares the original transmitted message m(t) directly against the recovered signal m̂(t) and drives the acoustic monitor speaker (and audio playback when Audio input is selected).',
        parameterEffects:
          `${syncSummary} Watch the overlapping traces on the 3D oscilloscope and speaker cone motion shrink at φ = 45°, vanish at φ = 90°, or beat slowly when Δf ≠ 0.`,
      };
  }
}
