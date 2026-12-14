import type { SuperhetParams, SuperhetSimulationResult } from '../../dsp/superheterodyne';

/**
 * Node IDs in the 3D RF laboratory bench:
 * 0 = Input Source / Antenna (non-stage hardware origin)
 * 1..9 = Nine Superheterodyne Receiver Stages
 */
export type SuperhetNodeId = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export type SuperhetStageId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export interface SignalStats {
  rmsV: number;
  peakV: number;
  powerDbm: number;
}

export interface StageInspectionInfo {
  nodeId: SuperhetNodeId;
  code: string;
  shortTitle: string;
  title: string;
  domainColor: string;
  accentHex: number;
  inputsDesc: string[];
  outputsDesc: string[];
  inputFreqLabel: string;
  outputFreqLabel: string;
  inputStats: SignalStats;
  outputStats: SignalStats;
  gainOrChangeLabel: string;
  beginnerExplanation: string;
  parameterEffects: string;
  equation: string;
  topologyCallout?: {
    title: string;
    detail: string;
  };
}

export function computeSignalStats(arr: number[] | undefined): SignalStats {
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
  // 50-ohm referenced dBm for consistent RF lab readout
  const powerW = (rms * rms) / 50;
  const powerDbm = powerW > 1e-15 ? 10 * Math.log10(powerW * 1000) : -120;
  return { rmsV: rms, peakV: peak, powerDbm };
}

export function formatFreqHz(hz: number): string {
  const abs = Math.abs(hz);
  if (abs >= 1000) return `${(hz / 1000).toFixed(2)} kHz`;
  return `${hz.toFixed(1)} Hz`;
}

export function getNodeInspectionInfo(
  nodeId: SuperhetNodeId,
  params: SuperhetParams,
  result: SuperhetSimulationResult,
  inputSource: 'math' | 'audio' | 'video'
): StageInspectionInfo {
  const m = result.metrics;
  const rxStats = computeSignalStats(result.channelOutput);
  const rfOutStats = computeSignalStats(result.rfPreselectorOut);
  const lnaOutStats = computeSignalStats(result.lnaOut);
  const loStats = computeSignalStats(result.loSignal);
  const mixOutStats = computeSignalStats(result.mixerOut);
  const ifFiltStats = computeSignalStats(result.ifFilterOut);
  const ifAmpStats = computeSignalStats(result.ifAmpOut);
  const detOutStats = computeSignalStats(result.detectorOut);
  const lpfOutStats = computeSignalStats(result.lpfOut ?? result.recoveredOutput);
  const audioOutStats = computeSignalStats(result.recoveredOutput);

  const sourceLabel =
    inputSource === 'audio'
      ? 'Live Audio Channel'
      : inputSource === 'video'
        ? 'Extracted Video Waveform'
        : 'Mathematical Signal Generator';

  switch (nodeId) {
    case 0:
      return {
        nodeId: 0,
        code: 'INPUT',
        shortTitle: 'Antenna / Source',
        title: 'Input Source & Receiving Antenna Terminal',
        domainColor: '#38bdf8',
        accentHex: 0x38bdf8,
        inputsDesc: [`TX Modulated Wave (${sourceLabel})`, 'Channel Impairments, AWGN & Interferers'],
        outputsDesc: ['Antenna RF Output r(t) → Stage 1'],
        inputFreqLabel: `Carrier f_RF = ${formatFreqHz(m.rfFreqHz)}`,
        outputFreqLabel: `RX Feed = ${formatFreqHz(m.rfFreqHz)}`,
        inputStats: computeSignalStats(result.transmittedSignal),
        outputStats: rxStats,
        gainOrChangeLabel: `Ch. Attn ${m.channelAttenuationDb.toFixed(1)} dB`,
        beginnerExplanation:
          'The receiving antenna captures the modulated RF carrier after it travels through the communication channel, picking up channel attenuation, noise, and any active image or adjacent-channel interferers.',
        parameterEffects:
          'Changing the input source (Math, Audio, or Video), modulation index μ, channel SNR, or enabling image/adjacent interferers alters the incoming RF signal strength and spectral clutter entering Stage 1.',
        equation: 'r(t) = g · s_TX(t) + i_adj(t) + i_img(t) + n(t)',
      };
    case 1:
      return {
        nodeId: 1,
        code: 'STAGE 1',
        shortTitle: 'RF Preselector',
        title: 'Stage 1 — RF Preselector Bandpass Filter',
        domainColor: '#60a5fa',
        accentHex: 0x60a5fa,
        inputsDesc: ['Antenna RF r(t) (Desired + Image + Adjacent)'],
        outputsDesc: [
          params.rfBypass
            ? 'Bypassed Unfiltered RF → Stage 2 (LNA)'
            : 'Band-Limited RF Signal → Stage 2 (LNA)',
        ],
        inputFreqLabel: `f_RF=${formatFreqHz(m.rfFreqHz)} / f_img=${formatFreqHz(m.imageFreqHz)}`,
        outputFreqLabel: params.rfBypass
          ? 'Bypass Active (All-Pass)'
          : `Passband ${formatFreqHz(params.rfCenterFreqHz)} ± ${formatFreqHz(params.rfBandwidthHz / 2)}`,
        inputStats: rxStats,
        outputStats: rfOutStats,
        gainOrChangeLabel: params.rfBypass
          ? 'BYPASSED (0 dB)'
          : `Img Rej ${m.rfImageRejectionDb.toFixed(1)} dB`,
        beginnerExplanation:
          'Acts as the receiver gatekeeper. Before mixing occurs, this tunable bandpass filter strips away the image frequency (f_image) and strong out-of-band signals that would otherwise fold directly onto the IF band.',
        parameterEffects:
          'Narrowing RF Bandwidth or increasing Filter Order steepens out-of-band rejection; enabling Bypass lets image and adjacent interferers leak straight into the LNA and Mixer.',
        equation: 'f_image = f_RF ± 2·f_IF   |   |H_RF(f)| centered at f_RF',
      };
    case 2:
      return {
        nodeId: 2,
        code: 'STAGE 2',
        shortTitle: 'RF Amp (LNA)',
        title: 'Stage 2 — Low-Noise RF Amplifier (LNA)',
        domainColor: '#3b82f6',
        accentHex: 0x3b82f6,
        inputsDesc: [
          'RF Signal Input from Stage 1 Preselector',
          'Separate +12V DC Power Supply Rail (Bias Supply Only)',
        ],
        outputsDesc: ['Amplified RF Signal → Stage 4 (Mixer RF Port)'],
        inputFreqLabel: `${formatFreqHz(m.rfFreqHz)} (Weak RX)`,
        outputFreqLabel: `${formatFreqHz(m.rfFreqHz)} (+${params.lnaGainDb.toFixed(1)} dB)`,
        inputStats: rfOutStats,
        outputStats: lnaOutStats,
        gainOrChangeLabel: `Gain +${params.lnaGainDb.toFixed(1)} dB · NF ${params.lnaNoiseFigureDb.toFixed(1)} dB`,
        beginnerExplanation:
          'Boosts tiny antenna signals early in the chain while adding minimal internal noise. Its separate bench DC power supply provides the transistor bias energy needed to amplify the RF waveform without mixing with the signal path.',
        parameterEffects:
          'Raising LNA Gain improves downstream SNR and lowers Friis cascaded noise figure, while lowering LNA P1dB threshold with Compression enabled clips high-amplitude peaks.',
        equation: 'F_total = F_1 + (F_2 − 1)/G_1 + (F_3 − 1)/(G_1 G_2) + …',
        topologyCallout: {
          title: 'Two Distinct Physical Connections: RF Input + DC Supply Rail',
          detail:
            'Notice on the 3D bench that Stage 2 receives both the blue RF coax from Stage 1 and separate red/black DC power leads from the bench DC Power Supply behind it. DC bias powers the active amplifier transistors and carries no RF modulation.',
        },
      };
    case 3:
      return {
        nodeId: 3,
        code: 'STAGE 3',
        shortTitle: 'Local Oscillator',
        title: 'Stage 3 — Independent Local Oscillator (LO)',
        domainColor: '#14b8a6',
        accentHex: 0x14b8a6,
        inputsDesc: ['Internal Crystal / Tuning Reference (No RF Signal Input)'],
        outputsDesc: ['Pure Sinusoidal LO Tone → Stage 4 (Mixer LO Port)'],
        inputFreqLabel: 'Self-Generated Reference (No RF Input)',
        outputFreqLabel: `f_LO = ${formatFreqHz(m.loActualFreqHz)} (${params.injectionMode})`,
        inputStats: { rmsV: 0, peakV: 0, powerDbm: -120 },
        outputStats: loStats,
        gainOrChangeLabel: `Offset ${params.loFreqOffsetHz >= 0 ? '+' : ''}${params.loFreqOffsetHz.toFixed(0)} Hz · Δφ ${params.loPhaseDeg.toFixed(0)}°`,
        beginnerExplanation:
          'An independent precision signal generator mounted off the main RF path. It takes NO RF input; instead it synthesizes a clean sinusoidal carrier tuned above (high-side) or below (low-side) the desired station so the mixer can shift RF to a fixed IF.',
        parameterEffects:
          'Switching High-Side vs Low-Side flips f_LO relative to f_RF (moving the image frequency). Adding LO Offset or Drift shifts the mixed IF away from the IF filter center.',
        equation: 'High-side: f_LO = f_RF + f_IF   |   Low-side: f_LO = f_RF − f_IF',
        topologyCallout: {
          title: 'Independent Signal Source (No RF Input Path)',
          detail:
            'The Local Oscillator sits on a separate branch behind the main signal chain with zero RF cables entering it. Its sole coaxial output feeds directly into the Mixer LO port.',
        },
      };
    case 4:
      return {
        nodeId: 4,
        code: 'STAGE 4',
        shortTitle: 'Mixer',
        title: 'Stage 4 — Frequency Mixer (RF × LO)',
        domainColor: '#818cf8',
        accentHex: 0x818cf8,
        inputsDesc: [
          `RF Input Port: Amplified RF (${formatFreqHz(m.rfFreqHz)}) from Stage 2 LNA`,
          `LO Input Port: Independent Sinusoid (${formatFreqHz(m.loActualFreqHz)}) from Stage 3 LO`,
        ],
        outputsDesc: [
          `Combined IF Difference (${formatFreqHz(m.ifActualFreqHz)}) + Sum (${formatFreqHz(m.sumFreqHz)}) → Stage 5`,
        ],
        inputFreqLabel: `RF ${formatFreqHz(m.rfFreqHz)} × LO ${formatFreqHz(m.loActualFreqHz)}`,
        outputFreqLabel: `f_IF=${formatFreqHz(m.ifActualFreqHz)} & f_sum=${formatFreqHz(m.sumFreqHz)}`,
        inputStats: lnaOutStats,
        outputStats: mixOutStats,
        gainOrChangeLabel: `Conv. Gain ${m.conversionGainDb.toFixed(1)} dB`,
        beginnerExplanation:
          'Multiplies the amplified RF waveform with the independent Local Oscillator tone. Trigonometric multiplication creates two side products: the fixed difference frequency (f_IF = |f_RF − f_LO|) carrying the message envelope, and a high sum image (f_RF + f_LO).',
        parameterEffects:
          'Adjusting Conversion Gain scales both IF and sum outputs; injecting an Image or Adjacent interferer demonstrates unwanted spurs folding into the mixer output.',
        equation: 'v_mix(t) = K_mix · v_LNA(t) · cos(2π f_LO t + φ_LO)  →  f_diff, f_sum',
        topologyCallout: {
          title: 'Dual Converging Coaxial Inputs (RF + LO → IF + Sum)',
          detail:
            'Inspect the left and rear ports of the Mixer chassis: the blue RF path from the LNA and the teal LO path from the Local Oscillator converge here to produce the indigo mixed spectrum.',
        },
      };
    case 5:
      return {
        nodeId: 5,
        code: 'STAGE 5',
        shortTitle: 'IF Filter',
        title: 'Stage 5 — Fixed Intermediate Frequency (IF) Filter',
        domainColor: '#06b6d4',
        accentHex: 0x06b6d4,
        inputsDesc: [
          `Mixer Output (${formatFreqHz(m.ifActualFreqHz)} IF + ${formatFreqHz(m.sumFreqHz)} Sum)`,
        ],
        outputsDesc: [
          `Clean Selected IF (${formatFreqHz(params.ifCenterFreqHz)}) → Stage 6`,
          `Rejected Sum (${formatFreqHz(m.sumFreqHz)}) & Out-of-Band Spurs`,
        ],
        inputFreqLabel: `f_IF=${formatFreqHz(m.ifActualFreqHz)} + f_sum=${formatFreqHz(m.sumFreqHz)}`,
        outputFreqLabel: `Passband ${formatFreqHz(params.ifCenterFreqHz)} ± ${formatFreqHz(params.ifBandwidthHz / 2)}`,
        inputStats: mixOutStats,
        outputStats: ifFiltStats,
        gainOrChangeLabel: `Sum Rej ${m.ifSumRejectionDb.toFixed(0)} dB · Adj ${m.ifAdjacentRejectionDb.toFixed(1)} dB`,
        beginnerExplanation:
          'Because the mixer translates any tuned station to a fixed Intermediate Frequency, this sharp bandpass filter isolates the desired channel with high selectivity while rejecting the mixer sum product and neighboring stations.',
        parameterEffects:
          'Tightening IF Bandwidth or raising IF Filter Order improves adjacent-channel rejection, but making B_IF narrower than twice the message bandwidth clips modulation sidebands.',
        equation: 'f_IF = |f_RF − f_LO|   |   Passband [f_IF − B_IF/2, f_IF + B_IF/2]',
      };
    case 6:
      return {
        nodeId: 6,
        code: 'STAGE 6',
        shortTitle: 'IF Amp + AGC',
        title: 'Stage 6 — IF Amplifier & Automatic Gain Control (AGC)',
        domainColor: '#22d3ee',
        accentHex: 0x22d3ee,
        inputsDesc: [`Filtered IF Signal (${formatFreqHz(m.ifActualFreqHz)}) from Stage 5`],
        outputsDesc: [
          params.agcEnabled
            ? 'AGC-Stabilized IF Carrier → Stage 7 (Detector)'
            : 'Fixed-Gain IF Carrier → Stage 7 (Detector)',
        ],
        inputFreqLabel: `${formatFreqHz(m.ifActualFreqHz)}`,
        outputFreqLabel: `${formatFreqHz(m.ifActualFreqHz)} (${params.agcEnabled ? 'AGC Locked' : 'Manual'})`,
        inputStats: ifFiltStats,
        outputStats: ifAmpStats,
        gainOrChangeLabel: `IF Gain +${params.ifAmpGainDb.toFixed(1)} dB · ${params.agcEnabled ? 'AGC ON' : 'AGC OFF'}`,
        beginnerExplanation:
          'Provides the majority of the receiver gain at the stable IF frequency. When Automatic Gain Control (AGC) is enabled, it tracks channel fading or attenuation and scales gain dynamically so the detector receives a steady voltage.',
        parameterEffects:
          'Enabling AGC stabilizes recovered amplitude despite channel gain drops; disabling AGC exposes raw channel fading. Enabling IF Compression simulates overload distortion above P1dB.',
        equation: 'G_AGC = 1 / (g · G_RF · G_LNA · G_mix · G_IF)',
      };
    case 7:
      return {
        nodeId: 7,
        code: 'STAGE 7',
        shortTitle: 'Detector',
        title: 'Stage 7 — AM Envelope / Coherent Product Detector',
        domainColor: '#2dd4bf',
        accentHex: 0x2dd4bf,
        inputsDesc: [`IF Carrier Signal (${formatFreqHz(m.ifActualFreqHz)}) from Stage 6`],
        outputsDesc: ['Demodulated Baseband + 2·f_IF / Carrier Ripple → Stage 8'],
        inputFreqLabel: `IF Carrier ${formatFreqHz(m.ifActualFreqHz)}`,
        outputFreqLabel: `Baseband + Ripple (${params.amDetectorType})`,
        inputStats: ifAmpStats,
        outputStats: detOutStats,
        gainOrChangeLabel:
          params.amDetectorType === 'envelope'
            ? params.useDiodeRcEnvelope
              ? `Diode-RC (τ=${(params.envelopeTauMs ?? 5).toFixed(1)} ms)`
              : 'Analytic Envelope'
            : 'Coherent Product',
        beginnerExplanation:
          'Extracts the original baseband envelope from the IF carrier. Envelope detection rectifies/tracks peaks (vulnerable to diagonal clipping if τ is too long or over-modulation μ > 1), while coherent detection multiplies synchronously with an IF reference.',
        parameterEffects:
          'Switching Envelope vs Coherent highlights phase sensitivity (Δφ_LO) and over-modulation recovery. Adjusting Diode-RC τ demonstrates diagonal clipping vs carrier ripple.',
        equation: 'Envelope: |z_IF(t)| or Diode-RC τ   |   Coherent: v_IF(t)·2cos(2π f_IF t + Δφ)',
      };
    case 8:
      return {
        nodeId: 8,
        code: 'STAGE 8',
        shortTitle: 'Baseband LPF',
        title: 'Stage 8 — Baseband Low-Pass Reconstruction Filter',
        domainColor: '#34d399',
        accentHex: 0x34d399,
        inputsDesc: ['Raw Detector Output (Baseband + High-Freq Ripple)'],
        outputsDesc: ['Smooth Recovered Baseband m̂(t) → Stage 9'],
        inputFreqLabel: `Baseband + 2·f_IF Spurs`,
        outputFreqLabel: `LPF Cutoff ${formatFreqHz(params.basebandLpfCutoffHz)}`,
        inputStats: detOutStats,
        outputStats: lpfOutStats,
        gainOrChangeLabel: `${params.basebandLpfType ?? 'butterworth'} (${params.basebandLpfOrder ?? 4}-pole)`,
        beginnerExplanation:
          'Smooths the detected waveform by removing high-frequency carrier harmonics (2·f_IF) and out-of-band noise above the message cutoff frequency W, leaving a clean baseband replica.',
        parameterEffects:
          'Setting Cutoff too low muffles high message frequencies; setting it too high lets residual IF ripple and wideband noise leak into the audio amplifier.',
        equation: 'm̂_BB(t) = LPF_{B_BB}{ v_det(t) }',
      };
    case 9:
    default:
      return {
        nodeId: 9,
        code: 'STAGE 9',
        shortTitle: 'Audio Amp / Out',
        title: 'Stage 9 — Audio Amplifier & Recovered Output Speaker',
        domainColor: '#10b981',
        accentHex: 0x10b981,
        inputsDesc: ['Clean Baseband Signal m̂(t) from Stage 8 LPF'],
        outputsDesc: ['Recovered Output y_out(t) → Acoustic Speaker & Media Out'],
        inputFreqLabel: `Baseband ≤ ${formatFreqHz(params.basebandLpfCutoffHz)}`,
        outputFreqLabel: `Audio Out (${(params.audioAmpGainDb ?? 0).toFixed(1)} dB) · SNR ${m.outputSnrDb.toFixed(1)} dB`,
        inputStats: lpfOutStats,
        outputStats: audioOutStats,
        gainOrChangeLabel: `Audio ${(params.audioAmpGainDb ?? 0) >= 0 ? '+' : ''}${(params.audioAmpGainDb ?? 0).toFixed(1)} dB · ρ=${m.correlation.toFixed(3)}`,
        beginnerExplanation:
          'Applies the final output gain stage to drive the acoustic speaker, recovered waveform scope, audio WAV playback, or reconstructed video frames.',
        parameterEffects:
          'Turning Audio Output Gain up/down scales final output voltage and speaker excursion without altering upstream RF/IF selectivity or noise figure.',
        equation: 'y_out(t) = 10^(G_audio,dB / 20) · m̂_BB(t)',
      };
  }
}
