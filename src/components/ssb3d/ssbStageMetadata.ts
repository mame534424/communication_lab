import type { SsbScParams, SsbScResult } from '../../dsp/ssbSc';

export type SsbNodeId = 1 | 2 | 3 | 4 | 5 | 6;

export interface SsbSignalStats {
  rmsV: number;
  peakV: number;
  powerDbm: number;
}

export interface SsbStageInfo {
  id: SsbNodeId;
  code: string;
  shortTitle: string;
  title: string;
  accentCss: string;
  accentHex: number;
  inputsDesc: string[];
  outputsDesc: string[];
  inputFreqLabel: string;
  outputFreqLabel: string;
  inputStats: SsbSignalStats;
  outputStats: SsbSignalStats;
  equation: string;
  beginnerExplanation: string;
  parameterEffects: string;
  topologyCallout?: {
    title: string;
    detail: string;
  };
}

export function computeSsbStats(arr: ArrayLike<number> | undefined): SsbSignalStats {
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

export function formatSsbFreq(hz: number): string {
  const abs = Math.abs(hz);
  if (abs >= 1000) return `${(hz / 1000).toFixed(2)} kHz`;
  return `${hz.toFixed(1)} Hz`;
}

export function getSsbStageInfo(
  nodeId: SsbNodeId,
  params: SsbScParams,
  result: SsbScResult,
  inputSource: 'math' | 'audio' | 'video'
): SsbStageInfo {
  const m = result.metrics;
  const fc = m.carrierFrequencyHz;
  const W = m.messageBandwidthHz;
  const sb = m.activeSideband;
  const rxStats = computeSsbStats(result.received);
  const agcStats = computeSsbStats(result.agcOutput ?? result.received);
  const loStats = computeSsbStats(result.localOscillator);
  const prodStats = computeSsbStats(result.productOutput);
  const lpfStats = computeSsbStats(result.lpfOutput);
  const recStats = computeSsbStats(result.recoveredMessage);

  const effGain = m.effectiveChannelGain ?? (params.channelMode === 'ideal' ? 1 : params.channelGain);
  const agcGain = m.agcAppliedGain ?? (params.agcEnabled === false ? 1 : 1 / Math.max(1e-6, effGain));
  const agcActive = params.agcEnabled !== false;
  const loFreq = fc + params.loFreqOffsetHz;
  const phiRad = (params.loPhaseErrorDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phiRad);
  const sinPhi = Math.sin(phiRad);
  const sbSign = sb === 'USB' ? '+' : '−';
  const isPureHilbert = Math.abs(cosPhi) < 0.08;
  const hasPhaseErr = Math.abs(params.loPhaseErrorDeg) > 0.5;
  const hasFreqOffset = Math.abs(params.loFreqOffsetHz) > 0.05;

  const activeBandRange =
    sb === 'USB'
      ? `[${fc.toFixed(0)}–${(fc + W).toFixed(0)}] Hz (USB)`
      : `[${Math.max(0, fc - W).toFixed(0)}–${fc.toFixed(0)}] Hz (LSB)`;

  const phaseDetail = isPureHilbert
    ? `At φ=${params.loPhaseErrorDeg}° (cosφ≈0, sinφ=${sinPhi.toFixed(2)}), SSB does NOT collapse to zero like DSB-SC—instead it recovers ±m̂_H(t) (pure 90° Hilbert-distorted waveform at full amplitude)!`
    : hasPhaseErr
      ? `At φ=${params.loPhaseErrorDeg}°, coherent mixing produces ${cosPhi.toFixed(2)}·m(t) ${sbSign} (${sinPhi.toFixed(2)})·m̂_H(t), distorting non-sinusoidal shapes without canceling amplitude.`
      : 'At φ=0°, coherent mixing cleanly recovers m(t) with zero Hilbert distortion.';

  const shiftDetail = hasFreqOffset
    ? `LO offset Δf=${params.loFreqOffsetHz > 0 ? '+' : ''}${params.loFreqOffsetHz} Hz shifts ${sb} tones (${sb === 'USB' ? 'f_i − Δf' : 'f_i + Δf'}) → ${m.shiftedTone1Hz.toFixed(0)}${m.shiftedTone2Hz !== null ? ` & ${m.shiftedTone2Hz.toFixed(0)}` : ''} Hz.`
    : 'Δf=0 Hz preserves exact baseband tone frequencies.';

  switch (nodeId) {
    case 1:
      return {
        id: 1,
        code: 'STAGE 1',
        shortTitle: `Rx SSB (${sb})`,
        title: `Stage 1 — Received SSB-${sb} Signal r(t) (B = W = ${W.toFixed(0)} Hz)`,
        accentCss: '#38bdf8',
        accentHex: 0x38bdf8,
        inputsDesc: [
          `${sb} Passband from ${params.method === 'filtering' ? 'BPF Filtering' : 'Hilbert Phase-Shift'} TX (${params.channelMode ?? 'impaired'} ch)`,
          `Ch Gain g=${effGain.toFixed(2)} · Phase Dist=${params.channelPhaseDisturbanceDeg.toFixed(0)}°${params.noiseEnabled ? ` · AWGN SNR=${m.channelSnrDb.toFixed(1)} dB` : ' · Noise Off'}`,
        ],
        outputsDesc: [`Received SSB-${sb} r(t) → Stage 2 (Receiver AGC)`],
        inputFreqLabel: `Sideband Supp: ${m.sidebandSuppressionDb.toFixed(1)} dB · Res Carrier ${m.residualCarrierV.toExponential(1)} V`,
        outputFreqLabel: `Occupied ${activeBandRange} · BW = ${m.ssbBandwidthHz.toFixed(0)} Hz (50% vs DSB ${m.dsbBandwidthHz.toFixed(0)} Hz)`,
        inputStats: computeSsbStats(result.transmitted),
        outputStats: rxStats,
        equation:
          sb === 'USB'
            ? 's_USB(t) = (Ac/2)[m(t)cos(2πfct) − m̂_H(t)sin(2πfct)]'
            : 's_LSB(t) = (Ac/2)[m(t)cos(2πfct) + m̂_H(t)sin(2πfct)]',
        beginnerExplanation: `Unlike DSB-SC (which transmits both sidebands, 2W), SSB transmits only the ${sb === 'USB' ? 'Upper Sideband above fc' : 'Lower Sideband below fc'}, saving 50% RF bandwidth and 50% TX power (${m.measuredSsbPowerW.toFixed(3)} W vs DSB ${m.theoreticalDsbPowerW.toFixed(3)} W).`,
        parameterEffects: `Switching USB/LSB moves signal energy above or below fc (${fc.toFixed(0)} Hz). Widening BPF transition or adding TX quadrature error leaks opposite-sideband spurs; channel AWGN, BW limit, and notch fading degrade r(t).`,
      };
    case 2:
      return {
        id: 2,
        code: 'STAGE 2',
        shortTitle: 'Receiver AGC',
        title: 'Stage 2 — Receiver Automatic Gain Control (AGC)',
        accentCss: '#60a5fa',
        accentHex: 0x60a5fa,
        inputsDesc: [`Received SSB-${sb} r(t) (${rxStats.rmsV.toFixed(3)} Vrms)`],
        outputsDesc: [
          agcActive
            ? `Gain-Compensated RF (G_AGC = ${agcGain.toFixed(2)}×) → Stage 4 (Product Detector)`
            : 'Uncompensated RF (AGC Disabled, 1.00×) → Stage 4 (Product Detector)',
        ],
        inputFreqLabel: `In Level ${rxStats.rmsV.toFixed(3)} Vrms (${rxStats.powerDbm.toFixed(1)} dBm)`,
        outputFreqLabel: `AGC ${agcActive ? 'ENABLED' : 'BYPASSED'} · Applied Gain ${agcGain.toFixed(2)}×`,
        inputStats: rxStats,
        outputStats: agcStats,
        equation: 'G_AGC = 1 / g   (compensates channel path loss g when enabled)',
        beginnerExplanation:
          'Measures the channel-attenuated SSB amplitude and applies 1/g gain scaling before demodulation so the recovered message maintains accurate voltage amplitude even under deep channel attenuation.',
        parameterEffects:
          'Toggle Receiver AGC on/off while adjusting Channel Gain g to observe the physical AGC needle and final output amplitude stabilization.',
      };
    case 3:
      return {
        id: 3,
        code: 'STAGE 3',
        shortTitle: 'Local Oscillator',
        title: 'Stage 3 — Independent Receiver Local Oscillator (c_LO)',
        accentCss: '#14b8a6',
        accentHex: 0x14b8a6,
        inputsDesc: [
          'Independent Synthesizer Reference (No Received RF Input)',
          `Configured Offset Δf = ${params.loFreqOffsetHz >= 0 ? '+' : ''}${params.loFreqOffsetHz} Hz · Phase φ = ${params.loPhaseErrorDeg}°`,
        ],
        outputsDesc: [
          `Pure LO Tone c_LO(t) = ${params.loAmplitude.toFixed(2)}·cos(2π·${loFreq.toFixed(1)}t + ${params.loPhaseErrorDeg}°) → Mixer Input B`,
        ],
        inputFreqLabel: 'Self-Generated Reference (Isolated Path)',
        outputFreqLabel: `f_LO = ${formatSsbFreq(loFreq)} · A'c = ${params.loAmplitude.toFixed(2)} V · φ = ${params.loPhaseErrorDeg}°`,
        inputStats: { rmsV: 0, peakV: 0, powerDbm: -120 },
        outputStats: loStats,
        equation: "c_LO(t) = A'c · cos(2π(fc + Δf)t + φ)",
        beginnerExplanation:
          'SSB-SC suppresses the carrier at fc completely, so the receiver must locally generate its own reference sinusoid c_LO(t) on a separate signal path and feed it into the Coherent Product Detector.',
        parameterEffects: `${phaseDetail} ${shiftDetail}`,
        topologyCallout: {
          title: 'Physically Separate Reference Oscillator (Zero Received RF Input)',
          detail:
            'Look at the rear synthesizer unit: r(t) never enters the Local Oscillator. The LO generates an independent reference carrier and routes c_LO(t) forward via the teal coax into Input B of Stage 4 (Product Detector).',
        },
      };
    case 4:
      return {
        id: 4,
        code: 'STAGE 4',
        shortTitle: 'Product Detector',
        title: `Stage 4 — Coherent Product Detector (2·r(t)·c_LO(t), ${sb})`,
        accentCss: '#818cf8',
        accentHex: 0x818cf8,
        inputsDesc: [
          `Input A (RF Path): AGC-Leveled SSB-${sb} r(t) (${agcStats.rmsV.toFixed(3)} Vrms)`,
          `Input B (LO Path): Independent c_LO(t) (${loStats.rmsV.toFixed(3)} Vrms @ ${loFreq.toFixed(1)} Hz)`,
        ],
        outputsDesc: [
          `Product Signal y(t) = 2·r(t)·c_LO(t) (Shifted Baseband + 2fc≈${(2 * fc).toFixed(0)} Hz) → Stage 5 (LPF)`,
        ],
        inputFreqLabel: `SSB ${activeBandRange} × LO (${loFreq.toFixed(1)} Hz)`,
        outputFreqLabel: `Baseband (${m.shiftedTone1Hz.toFixed(0)}${m.shiftedTone2Hz !== null ? ` & ${m.shiftedTone2Hz.toFixed(0)}` : ''} Hz) + Sum ~${(2 * fc).toFixed(0)} Hz`,
        inputStats: agcStats,
        outputStats: prodStats,
        equation:
          sb === 'USB'
            ? "y(t) = 2·r(t)·c_LO(t) → Baseband (Ac/2)[m(t)cosφ + m̂_H(t)sinφ] + 2fc term"
            : "y(t) = 2·r(t)·c_LO(t) → Baseband (Ac/2)[m(t)cosφ − m̂_H(t)sinφ] + 2fc term",
        beginnerExplanation:
          'Multiplies the single-sideband RF input by the independent local oscillator. Because SSB carries only one sideband, phase error φ mixes m(t) with its 90° Hilbert transform m̂_H(t), while frequency offset Δf shifts every tone linearly.',
        parameterEffects: `${phaseDetail} ${shiftDetail}`,
        topologyCallout: {
          title: 'Dual-Input Coherent Multiplier Architecture',
          detail:
            'Two physical cables enter Stage 4: Input A from Stage 2 (left) delivers the SSB-${sb} signal, and Input B from Stage 3 (rear) delivers c_LO(t). Inside the mixer ring they multiply sample-by-sample.',
        },
      };
    case 5:
      return {
        id: 5,
        code: 'STAGE 5',
        shortTitle: 'Baseband LPF',
        title: 'Stage 5 — Baseband Low-Pass Reconstruction Filter',
        accentCss: '#2dd4bf',
        accentHex: 0x2dd4bf,
        inputsDesc: [`Product Detector Output y(t) (Baseband + 2fc ≈ ${(2 * fc).toFixed(0)} Hz)`],
        outputsDesc: [
          `Filtered Baseband m̂_lpf(t) (${params.lpfOrder}-pole ${params.lpfType}, Cutoff ${params.lpfCutoffHz} Hz) → Stage 6`,
          `2fc Sum Component (~${(2 * fc).toFixed(0)} Hz rejected into 50Ω termination)`,
        ],
        inputFreqLabel: `Product Spectrum (Baseband + 2fc ≈ ${(2 * fc).toFixed(0)} Hz)`,
        outputFreqLabel: `Passband 0–${params.lpfCutoffHz} Hz (${params.lpfOrder}-pole ${params.lpfType})`,
        inputStats: prodStats,
        outputStats: lpfStats,
        equation:
          sb === 'USB'
            ? "m̂_lpf(t) = LPF{ 2·r(t)·c_LO(t) } = g·A'c·(Ac/2)[m(t)cosφ + m̂_H(t)sinφ]"
            : "m̂_lpf(t) = LPF{ 2·r(t)·c_LO(t) } = g·A'c·(Ac/2)[m(t)cosφ − m̂_H(t)sinφ]",
        beginnerExplanation:
          'Passes the recovered baseband spectrum below the cutoff frequency while attenuating the double-frequency sum term near 2·fc created by coherent multiplication.',
        parameterEffects:
          'Higher filter order sharpens stopband attenuation against 2·fc; setting cutoff too low clips high-frequency message tones (or shifted USB/LSB tones).',
      };
    case 6:
    default:
      return {
        id: 6,
        code: 'STAGE 6',
        shortTitle: 'Recovered Output',
        title: 'Stage 6 — Recovered Message Scope & Acoustic Monitor',
        accentCss: '#10b981',
        accentHex: 0x10b981,
        inputsDesc: [
          `LPF Output m̂_lpf(t) (${agcActive ? 'AGC-Normalized' : 'Uncompensated'})`,
          `Reference Original m(t) (${inputSource.toUpperCase()} Source)`,
        ],
        outputsDesc: [
          `Recovered m̂(t) · ρ = ${m.correlation.toFixed(4)} · MSE = ${m.mseV2.toExponential(2)} V²`,
        ],
        inputFreqLabel: `Shifted Tones: ${m.shiftedTone1Hz.toFixed(0)}${m.shiftedTone2Hz !== null ? ` & ${m.shiftedTone2Hz.toFixed(0)}` : ''} Hz`,
        outputFreqLabel: `Recovered SNR ${m.recoveredSnrDb >= 99 ? '>95' : m.recoveredSnrDb.toFixed(2)} dB · RMSE ${m.rmseV.toFixed(4)} V`,
        inputStats: computeSsbStats(result.message),
        outputStats: recStats,
        equation:
          sb === 'USB'
            ? 'm̂(t) = [2 / (g_norm·Ac·A\'c)] · m̂_lpf(t) ≈ m(t)cosφ + m̂_H(t)sinφ'
            : 'm̂(t) = [2 / (g_norm·Ac·A\'c)] · m̂_lpf(t) ≈ m(t)cosφ − m̂_H(t)sinφ',
        beginnerExplanation:
          'Compares original m(t) against recovered m̂(t) in both time and frequency domains and drives the output monitor speaker. Students can immediately see waveform distortion from LO phase error or pitch/tone shifts from Δf.',
        parameterEffects: `${phaseDetail} ${shiftDetail}`,
      };
  }
}
