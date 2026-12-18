import type { FmDetectorType, FmParams, FmSimulationResult } from '../../dsp/fm';

export type FmNodeId = 1 | 2 | 3 | 4;

export interface FmSignalStats {
  rmsV: number;
  peakV: number;
  powerDbm: number;
}

export interface FmStageMetadata {
  id: FmNodeId;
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
  inputStats: FmSignalStats;
  outputStats: FmSignalStats;
}

export function computeFmStats(samples: ArrayLike<number> | undefined): FmSignalStats {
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

export function formatFmFreq(hz: number): string {
  const abs = Math.abs(hz);
  if (abs >= 1e6) return `${(hz / 1e6).toFixed(2)} MHz`;
  if (abs >= 1e3) return `${(hz / 1e3).toFixed(2)} kHz`;
  return `${hz.toFixed(1)} Hz`;
}

export function getFmDetectorDisplayLabel(detector: FmDetectorType): string {
  switch (detector) {
    case 'slope':
      return 'Slope Detector (Single LC Skirt)';
    case 'balanced':
      return 'Balanced Frequency Discriminator';
    case 'quadrature':
      return 'Quadrature Coincidence Detector';
    case 'pll':
    default:
      return 'PLL FM Detector';
  }
}

export function getFmDetectorShortLabel(detector: FmDetectorType): string {
  switch (detector) {
    case 'slope':
      return 'Slope LC';
    case 'balanced':
      return 'Balanced Disc.';
    case 'quadrature':
      return 'Quadrature';
    case 'pll':
    default:
      return 'PLL FM Det.';
  }
}

export function getFmStageInfo(
  nodeId: FmNodeId,
  params: FmParams,
  result: FmSimulationResult,
  inputSource: 'math' | 'audio' | 'video'
): FmStageMetadata {
  const m = result.metrics;
  const fc = m.carrierFrequencyHz;
  const W = m.messageBandwidthHz;
  const det = params.activeDetector;
  const activeComp =
    result.detectorComparison.find((d) => d.detector === det) ?? result.detectorComparison[0];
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
        shortTitle: 'RX FM Input r(t)',
        title: 'Stage 1 — Received FM Signal Front-End r(t)',
        accentHex: '#38bdf8',
        inputsDesc: [
          `Channel-impaired FM wave r(t) carrying ${srcDesc} (${m.isNarrowband ? 'Narrowband βf<0.3' : `Wideband βf=${m.fmModulationIndex.toFixed(2)}`})`,
        ],
        outputsDesc: [
          `Instantaneous frequency fi(t) = fc + kf·m(t) fed to Stage 2 Limiter`,
        ],
        inputFreqLabel: `fc = ${formatFmFreq(fc)}, Δf = ±${m.peakFrequencyDeviationHz.toFixed(1)} Hz`,
        outputFreqLabel: `Carson B_FM = ${formatFmFreq(m.carsonBandwidthHz)} (Meas ${formatFmFreq(m.measuredBandwidthHz)})`,
        equation: 'r(t) = g·Ac cos[2πfct + 2πkf∫m(τ)dτ + Δφ] + n(t)',
        beginnerExplanation:
          'Unlike AM, an FM signal carries your message purely inside its instantaneous frequency swings fi(t) around the carrier fc, while keeping a theoretically constant envelope. Any bumpiness in the envelope here comes from channel noise or selective fading.',
        parameterEffects:
          `Peak deviation Δf = ${m.peakFrequencyDeviationHz.toFixed(1)} Hz with modulation index βf = ${m.fmModulationIndex.toFixed(2)} spans ${m.significantSidebandPairs} significant Bessel sideband pairs; channel SNR is ${m.measuredChannelSnrDb.toFixed(1)} dB.`,
        inputStats: computeFmStats(result.fmSignal),
        outputStats: computeFmStats(result.received),
      };

    case 2:
      return {
        id: 2,
        code: 'STAGE 2',
        shortTitle: params.limiterEnabled ? 'Amp Limiter (ON)' : 'Amp Limiter (BYPASS)',
        title: 'Stage 2 — Hard Amplitude Limiter & Constant-Envelope Stripper',
        accentHex: params.limiterEnabled ? '#60a5fa' : '#f59e0b',
        inputsDesc: ['Incoming noisy FM signal r(t) with AM envelope perturbations'],
        outputsDesc: [
          params.limiterEnabled
            ? 'Constant-amplitude limited FM signal (AM noise stripped, zero-crossings preserved)'
            : 'Bypassed signal passed straight through with raw AM noise intact',
        ],
        inputFreqLabel: `Pre-limiter Env Var = ${m.envelopeBeforeLimiterVarPct.toFixed(2)}%`,
        outputFreqLabel: params.limiterEnabled
          ? `Post-limiter Env Var = ${m.envelopeAfterLimiterVarPct.toFixed(2)}%`
          : `BYPASSED (Env Var stays ${m.envelopeAfterLimiterVarPct.toFixed(2)}%)`,
        equation: params.limiterEnabled
          ? 'r_lim(t) = Ac · clip/normalize(r(t))  ⇒  |env| ≈ const'
          : 'r_lim(t) = r(t)   [Amplitude Limiter Bypassed]',
        beginnerExplanation:
          'Channel noise adds random amplitude fluctuations onto the FM wave. Because Slope and Balanced detectors respond to amplitude changes, the hard limiter clips and normalizes the waveform amplitude while keeping every zero-crossing timing intact—stripping AM noise before demodulation.',
        parameterEffects: params.limiterEnabled
          ? `Limiter Active: Envelope variation drops from ${m.envelopeBeforeLimiterVarPct.toFixed(2)}% to ${m.envelopeAfterLimiterVarPct.toFixed(2)}%, preventing AM noise leakage into FM detectors.`
          : 'Limiter Bypassed: Try toggling the limiter ON under channel noise—notice how Slope and Balanced detectors immediately degrade when AM fluctuations slip through!',
        topologyCallout: !params.limiterEnabled
          ? {
              title: 'Limiter Bypass Cable Active',
              detail:
                'With Amplitude Limiter turned OFF, the 3D bench visually routes r(t) along the amber bypass coax directly into the FM detector without clipping AM envelope noise.',
            }
          : undefined,
        inputStats: computeFmStats(result.received),
        outputStats: computeFmStats(result.limitedSignal),
      };

    case 3: {
      if (det === 'slope') {
        return {
          id: 3,
          code: 'STAGE 3',
          shortTitle: 'Slope Detector',
          title: 'Stage 3 — Slope Detector (Single Off-Tuned LC Skirt)',
          accentHex: '#f59e0b',
          inputsDesc: ['Amplitude-limited FM waveform r_lim(t)'],
          outputsDesc: [
            'FM-to-AM skirt-converted envelope & slope-detected message',
          ],
          inputFreqLabel: `Carrier fc = ${formatFmFreq(fc)}, Δf = ±${m.peakFrequencyDeviationHz.toFixed(1)} Hz`,
          outputFreqLabel: `Baseband 0–${formatFmFreq(params.lpfCutoffHz)} (THD ${activeComp?.thdPct.toFixed(2) ?? '—'}%)`,
          equation: 'v_slope(t) = Env{|H_LC(fi(t))| · r_lim(t)} − DC → LPF',
          beginnerExplanation:
            'A Slope Detector places the carrier on the sloped skirt of a slightly detuned resonant LC bandpass tank. As instantaneous frequency swings up and down, filter gain rises and falls—turning frequency modulation into amplitude modulation for an envelope detector.',
          parameterEffects:
            'Because a single LC skirt is curved rather than strictly straight, wide frequency swings Δf bend along the skirt, producing even-order harmonic distortion (THD) compared to Balanced or PLL detectors.',
          topologyCallout: {
            title: 'Active FM Detector: Slope Detector (Single Tuned Skirt)',
            detail:
              'Switch Active FM Detector Topology in the left 07. FM Receiver & Detector sidebar to compare Slope, Balanced Discriminator, Quadrature, and PLL live in 3D.',
          },
          inputStats: computeFmStats(result.limitedSignal),
          outputStats: computeFmStats(result.recoveredSlope),
        };
      }

      if (det === 'balanced') {
        return {
          id: 3,
          code: 'STAGE 3',
          shortTitle: 'Balanced Disc.',
          title: 'Stage 3 — Balanced Frequency Discriminator (Dual Opposed Tanks)',
          accentHex: '#a855f7',
          inputsDesc: ['Amplitude-limited FM waveform r_lim(t)'],
          outputsDesc: [
            'Differential tank difference (Upper − Lower) S-curve demodulated output',
          ],
          inputFreqLabel: `Carrier fc = ${formatFmFreq(fc)} (Twin tanks fc ± Δ)`,
          outputFreqLabel: `Differential Baseband (THD ${activeComp?.thdPct.toFixed(2) ?? '—'}%)`,
          equation: 'v_bal(t) = |H_+(fi(t))| − |H_−(fi(t))|  →  S-curve LPF',
          beginnerExplanation:
            'A Balanced Discriminator improves on the Slope Detector by placing two resonant LC tanks symmetrically above and below the carrier (fc + Δ and fc − Δ) and subtracting their envelopes. Even-order curve distortions cancel out symmetrically, producing an S-shaped linear discriminator response.',
          parameterEffects:
            'Centered at fc, opposing upper and lower branch envelopes yield zero DC at rest and noticeably lower harmonic distortion (THD) than a single slope skirt.',
          topologyCallout: {
            title: 'Active FM Detector: Balanced Discriminator (Dual LC Tanks)',
            detail:
              'Notice the twin symmetrical resonant tanks on Stage 3 subtracting their upper/lower envelopes to linearize the FM discriminator S-curve.',
          },
          inputStats: computeFmStats(result.limitedSignal),
          outputStats: computeFmStats(result.recoveredBalanced),
        };
      }

      if (det === 'quadrature') {
        return {
          id: 3,
          code: 'STAGE 3',
          shortTitle: 'Quadrature Det.',
          title: 'Stage 3 — Quadrature Coincidence Detector (90° Tank + Multiplier)',
          accentHex: '#14b8a6',
          inputsDesc: [
            'Limited FM r_lim(t) + 90°-nominal quadrature shifted copy r_quad(t)',
          ],
          outputsDesc: [
            'Multiplier coincidence output y(t) = r_lim(t)·r_quad(t) → LPF baseband',
          ],
          inputFreqLabel: `90° Resonant Phase Tank tuned to fc = ${formatFmFreq(fc)}`,
          outputFreqLabel: `Quadrature LPF Output (THD ${activeComp?.thdPct.toFixed(2) ?? '—'}%)`,
          equation: 'φ_tank(f) ≈ −π/2 − κ(f − fc)  ⇒  LPF{r_lim·r_quad} ∝ Δf(t)',
          beginnerExplanation:
            'The Quadrature Detector splits the limited FM signal into two paths: one goes straight to an analog multiplier, while the other passes through a resonant tank that sits at exactly −90° phase shift at fc and tilts linearly with frequency deviation. Multiplying them produces an average DC voltage proportional to kf·m(t).',
          parameterEffects:
            'At zero deviation (f = fc), the 90° phase difference causes cos(90°) = 0 output; positive or negative frequency swings tilt away from 90°, cleanly recovering m(t) after the low-pass filter.',
          topologyCallout: {
            title: 'Active FM Detector: Quadrature Phase-Coincidence Topology',
            detail:
              'Observe the 90° quadrature phase-shift coil feeding alongside r_lim(t) into the coincidence multiplier and baseband RC low-pass filter on Stage 3.',
          },
          inputStats: computeFmStats(result.limitedSignal),
          outputStats: computeFmStats(result.recoveredQuadrature),
        };
      }

      // PLL FM Detector
      return {
        id: 3,
        code: 'STAGE 3',
        shortTitle: m.pllLocked ? 'PLL FM Det. (LOCK)' : 'PLL FM Det. (SLIP)',
        title: 'Stage 3 — Phase-Locked Loop (PLL) FM Demodulator',
        accentHex: m.pllLocked ? '#10b981' : '#f43f5e',
        inputsDesc: [
          'Received/Limited FM r_lim(t) → Phase Detector → Loop Filter → VCO → Feedback',
        ],
        outputsDesc: [
          'Loop Filter VCO-control voltage v_loop(t) ∝ kf·m(t) (Direct Demodulated Output)',
        ],
        inputFreqLabel: `PLL BW = ${params.pllBandwidthHz} Hz · Gain = ${params.pllLoopGain.toFixed(1)}× · Track ±${params.pllTrackingRangeHz} Hz`,
        outputFreqLabel: m.pllLocked
          ? `LOCKED (Err ${m.pllTrackingErrorRadRms.toFixed(3)} rad RMS)`
          : `UNLOCKED / SLIPPING (Err ${m.pllTrackingErrorRadRms.toFixed(3)} rad RMS)`,
        equation: 'Phase Det e(t) → Loop Filter v_ctrl(t) ∝ Δfi(t) → VCO cos(ωct + θ̂)',
        beginnerExplanation:
          'Inside the PLL FM Detector, a Phase Detector compares the incoming FM signal against an internal VCO carrier. A Loop Filter smooths the phase error into a steering voltage that forces the VCO frequency to chase fi(t) = fc + kf·m(t)—meaning that steering voltage IS the recovered message m̂(t)!',
        parameterEffects:
          `Because the VCO tracks fi(t) dynamically inside its ±${params.pllTrackingRangeHz} Hz capture/lock range with ${params.pllBandwidthHz} Hz loop bandwidth, the PLL achieves near-ideal linearity and extends the FM noise threshold below discriminator detectors.`,
        topologyCallout: {
          title: 'Internal PLL Signal Flow: Limited FM → Phase Detector → Loop Filter → VCO ↔ Feedback → m̂(t)',
          detail: m.pllLocked
            ? `VCO carrier is phase-locked to r_lim(t) (RMS tracking error ${m.pllTrackingErrorRadRms.toFixed(3)} rad). The Loop Filter control output directly tracks instantaneous Δf(t).`
            : `Warning: PLL is struggling to hold lock (RMS error ${m.pllTrackingErrorRadRms.toFixed(3)} rad). Widen PLL Loop Bandwidth or ensure Δf falls inside the ±${params.pllTrackingRangeHz} Hz tracking range.`,
        },
        inputStats: computeFmStats(result.limitedSignal),
        outputStats: computeFmStats(result.recoveredPll),
      };
    }

    case 4:
    default:
      return {
        id: 4,
        code: 'STAGE 4',
        shortTitle: 'Recovered m̂(t)',
        title: `Stage 4 — Recovered FM Message & Fidelity Monitor (${getFmDetectorShortLabel(det)})`,
        accentHex: '#10b981',
        inputsDesc: [
          `Post-detection output from active ${getFmDetectorDisplayLabel(det)}`,
        ],
        outputsDesc: [
          `Recovered waveform m̂(t) vs original m(t) (ρ = ${m.correlation.toFixed(4)}, SNR = ${m.recoveredSnrDb >= 99 ? '>95' : m.recoveredSnrDb.toFixed(1)} dB)`,
        ],
        inputFreqLabel: `Baseband Signal BW W = ${formatFmFreq(W)}`,
        outputFreqLabel: `MSE ${m.mseV2.toExponential(2)} V² · RMSE ${m.rmseV.toFixed(4)} V · THD ${activeComp?.thdPct.toFixed(2) ?? '—'}%`,
        equation: 'm̂(t) ≈ LPF{ ActiveDetector(r_lim(t)) } / (2πkf)',
        beginnerExplanation:
          'This final oscilloscope and acoustic monitor compares your recovered message m̂(t) (green) directly against the original transmitted message m(t) (gold), along with baseband spectrum harmonics. Ideally both traces overlap closely with minimal harmonic distortion or FM threshold click noise.',
        parameterEffects:
          `Currently displaying the exact ${getFmDetectorShortLabel(det)} output. Under low channel SNR or bypass limiter conditions, you can immediately see output SNR and correlation ρ respond here.`,
        inputStats: computeFmStats(result.message),
        outputStats: computeFmStats(result.recoveredMessage),
      };
  }
}
