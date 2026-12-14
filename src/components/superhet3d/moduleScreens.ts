import * as THREE from 'three';
import type { SuperhetParams, SuperhetSimulationResult } from '../../dsp/superheterodyne';
import type { SpectrumResult } from '../../dsp/types';
import {
  computeSignalStats,
  formatFreqHz,
  type SuperhetNodeId,
} from './stageMetadata';

export interface ModuleScreenSurface {
  id: SuperhetNodeId | 'psu';
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
}

const SCREEN_W = 512;
const SCREEN_H = 304;

export function createModuleScreenSurface(
  id: SuperhetNodeId | 'psu',
  maxAnisotropy: number
): ModuleScreenSurface {
  const canvas = document.createElement('canvas');
  canvas.width = SCREEN_W;
  canvas.height = SCREEN_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to create 2D canvas context for 3D instrument screen.');
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, maxAnisotropy);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return { id, canvas, ctx, texture };
}

function drawGrid(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number
) {
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < 4; i++) {
    const gy = y + (h * i) / 4;
    ctx.moveTo(x, gy);
    ctx.lineTo(x + w, gy);
  }
  for (let i = 1; i < 6; i++) {
    const gx = x + (w * i) / 6;
    ctx.moveTo(gx, y);
    ctx.lineTo(gx, y + h);
  }
  ctx.stroke();

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.strokeRect(x, y, w, h);
}

function drawWaveform(
  ctx: CanvasRenderingContext2D,
  samples: number[] | undefined,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  phaseOffsetNorm: number,
  lineWidth = 2.2,
  fixedMaxAbs?: number
) {
  if (!samples || samples.length < 2) return;
  const N = samples.length;
  let maxAbs = fixedMaxAbs ?? 0;
  if (!fixedMaxAbs) {
    const stride = Math.max(1, Math.floor(N / 260));
    for (let i = 0; i < N; i += stride) {
      const av = Math.abs(samples[i]);
      if (av > maxAbs) maxAbs = av;
    }
  }
  if (maxAbs < 1e-6) maxAbs = 1;

  // Show a crisp multi-cycle window (~35% of buffer) scrolling smoothly with phaseOffsetNorm
  const winCount = Math.min(N, Math.max(140, Math.floor(N * 0.36)));
  const startIdx = Math.floor((phaseOffsetNorm % 1) * Math.max(1, N - winCount));
  const step = Math.max(1, Math.floor(winCount / 180));
  const midY = y + h * 0.5;
  const ampScale = h * 0.41;

  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  let started = false;
  for (let k = 0; k < winCount; k += step) {
    const idx = (startIdx + k) % N;
    const px = x + (k / Math.max(1, winCount - 1)) * w;
    const norm = Math.max(-1.05, Math.min(1.05, samples[idx] / maxAbs));
    const py = midY - norm * ampScale;
    if (!started) {
      ctx.moveTo(px, py);
      started = true;
    } else {
      ctx.lineTo(px, py);
    }
  }
  ctx.stroke();
}

function drawSpectrum(
  ctx: CanvasRenderingContext2D,
  spec: SpectrumResult | undefined,
  fMax: number,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  fillAlpha = 0.22
) {
  if (!spec || spec.freqsSingle.length === 0) return;
  const freqs = spec.freqsSingle;
  const amps = spec.ampSingle;
  const bins = 92;
  const bucketMax = new Float32Array(bins);
  let globalMax = 0;

  for (let i = 0; i < freqs.length; i++) {
    const f = freqs[i];
    if (f < 0 || f > fMax) continue;
    const b = Math.min(bins - 1, Math.floor((f / Math.max(1e-6, fMax)) * bins));
    const a = amps[i];
    if (a > bucketMax[b]) bucketMax[b] = a;
    if (a > globalMax) globalMax = a;
  }
  if (globalMax < 1e-9) globalMax = 1;

  const baseY = y + h - 2;
  const barH = h - 6;

  ctx.fillStyle = color;
  ctx.globalAlpha = fillAlpha;
  ctx.beginPath();
  ctx.moveTo(x, baseY);
  for (let b = 0; b < bins; b++) {
    const px = x + (b / (bins - 1)) * w;
    const py = baseY - (bucketMax[b] / globalMax) * barH;
    ctx.lineTo(px, py);
  }
  ctx.lineTo(x + w, baseY);
  ctx.closePath();
  ctx.fill();

  ctx.globalAlpha = 1;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let b = 0; b < bins; b++) {
    const px = x + (b / (bins - 1)) * w;
    const py = baseY - (bucketMax[b] / globalMax) * barH;
    if (b === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
}

function drawFilterCurve(
  ctx: CanvasRenderingContext2D,
  freqsHz: number[],
  mag: number[],
  fMax: number,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
) {
  if (!freqsHz.length || !mag.length) return;
  let maxM = 0;
  for (let i = 0; i < mag.length; i++) {
    if (mag[i] > maxM) maxM = mag[i];
  }
  if (maxM < 1e-6) maxM = 1;
  const baseY = y + h - 2;
  const usableH = h - 8;

  ctx.strokeStyle = color;
  ctx.lineWidth = 1.8;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  let started = false;
  const step = Math.max(1, Math.floor(freqsHz.length / 120));
  for (let i = 0; i < freqsHz.length; i += step) {
    const f = freqsHz[i];
    if (f > fMax) break;
    const px = x + (f / Math.max(1e-6, fMax)) * w;
    const py = baseY - (mag[i] / maxM) * usableH;
    if (!started) {
      ctx.moveTo(px, py);
      started = true;
    } else {
      ctx.lineTo(px, py);
    }
  }
  ctx.stroke();
  ctx.setLineDash([]);
}

export function renderModuleScreen(
  surface: ModuleScreenSurface,
  params: SuperhetParams,
  result: SuperhetSimulationResult,
  inputSource: 'math' | 'audio' | 'video',
  isSelected: boolean,
  phaseOffsetNorm: number
) {
  const { ctx, texture, id } = surface;
  const m = result.metrics;

  // Background slate OLED panel
  ctx.fillStyle = '#090e17';
  ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);

  // Subtle top accent stripe
  const accentMap: Record<SuperhetNodeId | 'psu', string> = {
    0: '#38bdf8',
    1: '#60a5fa',
    2: '#3b82f6',
    3: '#14b8a6',
    4: '#818cf8',
    5: '#06b6d4',
    6: '#22d3ee',
    7: '#2dd4bf',
    8: '#34d399',
    9: '#10b981',
    psu: '#f59e0b',
  };
  const accent = accentMap[id];

  ctx.fillStyle = isSelected ? accent : '#162032';
  ctx.fillRect(0, 0, SCREEN_W, 42);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 40, SCREEN_W, 3);

  // Header text
  ctx.font = 'bold 17px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = isSelected ? '#08101c' : '#f8fafc';

  const titles: Record<SuperhetNodeId | 'psu', string> = {
    0: `ANT · ${inputSource.toUpperCase()} RX`,
    1: `S1 · RF PRESELECTOR`,
    2: `S2 · LNA (+${params.lnaGainDb.toFixed(0)}dB)`,
    3: `S3 · LOCAL OSC`,
    4: `S4 · MIXER (RF×LO)`,
    5: `S5 · IF FILTER`,
    6: `S6 · IF AMP + AGC`,
    7: `S7 · DETECTOR`,
    8: `S8 · BASEBAND LPF`,
    9: `S9 · AUDIO OUTPUT`,
    psu: `DC BENCH PSU`,
  };
  ctx.fillText(titles[id], 14, 27);

  // Right header metric
  ctx.font = 'bold 15px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'right';
  let rightHeader = '';
  if (id === 'psu') rightHeader = '+12.0V · 48mA';
  else if (id === 0) rightHeader = `f_RF ${formatFreqHz(m.rfFreqHz)}`;
  else if (id === 1) rightHeader = params.rfBypass ? 'BYPASS' : `BW ${formatFreqHz(params.rfBandwidthHz)}`;
  else if (id === 2) rightHeader = `NF ${params.lnaNoiseFigureDb.toFixed(1)}dB`;
  else if (id === 3) rightHeader = `f_LO ${formatFreqHz(m.loActualFreqHz)}`;
  else if (id === 4) rightHeader = `f_IF ${formatFreqHz(m.ifActualFreqHz)}`;
  else if (id === 5) rightHeader = `IF ${formatFreqHz(params.ifCenterFreqHz)}`;
  else if (id === 6) rightHeader = params.agcEnabled ? 'AGC LOCK' : `+${params.ifAmpGainDb.toFixed(0)}dB`;
  else if (id === 7) rightHeader = params.amDetectorType === 'envelope' ? 'ENVELOPE' : 'COHERENT';
  else if (id === 8) rightHeader = `fc ${formatFreqHz(params.basebandLpfCutoffHz)}`;
  else if (id === 9) rightHeader = `SNR ${m.outputSnrDb.toFixed(1)}dB`;

  ctx.fillStyle = isSelected ? '#08101c' : accent;
  ctx.fillText(rightHeader, SCREEN_W - 14, 27);
  ctx.textAlign = 'left';

  if (id === 'psu') {
    // Dedicated DC Bias Power Supply Readout
    drawGrid(ctx, 14, 56, SCREEN_W - 28, 186);
    ctx.font = 'bold 46px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#fbbf24';
    ctx.fillText('+12.00 V', 34, 128);
    ctx.font = 'bold 28px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#38bdf8';
    const currentMa = 32 + Math.round(params.lnaGainDb * 1.4);
    ctx.fillText(`0.0${currentMa} A  (${currentMa} mA)`, 34, 174);
    ctx.font = '15px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('DC RAIL TO STAGE 2 LNA BIAS', 34, 214);
    ctx.fillStyle = '#10b981';
    ctx.fillText('REGULATION: CV / LOW-RIPPLE', 34, 276);
    texture.needsUpdate = true;
    return;
  }

  // Scope Region (Upper) + Spectrum Region (Lower)
  const scopeX = 14;
  const scopeY = 54;
  const scopeW = SCREEN_W - 28;
  const scopeH = 104;

  const specX = 14;
  const specY = 170;
  const specW = SCREEN_W - 28;
  const specH = 96;

  drawGrid(ctx, scopeX, scopeY, scopeW, scopeH);
  drawGrid(ctx, specX, specY, specW, specH);

  const specRfMax = Math.min(
    m.fsUsedHz * 0.49,
    Math.max(m.rfFreqHz, m.loActualFreqHz, m.imageFreqHz, m.adjacentFreqHz) * 1.3
  );
  const specMixMax = Math.min(m.fsUsedHz * 0.49, Math.max(m.sumFreqHz * 1.15, m.ifActualFreqHz * 3));
  const specBbMax = Math.min(m.fsUsedHz * 0.49, Math.max(params.basebandLpfCutoffHz * 3.8, 120));

  let waveA: number[] | undefined;
  let waveB: number[] | undefined;
  let specA: SpectrumResult | undefined;
  let specB: SpectrumResult | undefined;
  let fMax = specRfMax;
  let footerText = '';

  switch (id) {
    case 0: {
      waveA = result.channelOutput;
      specA = result.spectrumChannelRx;
      const st = computeSignalStats(waveA);
      footerText = `RX IN ${st.rmsV.toFixed(3)} Vrms (${st.powerDbm.toFixed(1)} dBm)  |  Ch Attn ${m.channelAttenuationDb.toFixed(1)} dB`;
      break;
    }
    case 1: {
      waveA = result.channelOutput;
      waveB = result.rfPreselectorOut;
      specA = result.spectrumChannelRx;
      specB = result.spectrumRfOut;
      const st = computeSignalStats(waveB);
      footerText = params.rfBypass
        ? `RF BYPASSED  |  Out ${st.rmsV.toFixed(3)} Vrms`
        : `Img Rej ${m.rfImageRejectionDb.toFixed(1)} dB  |  Adj Rej ${m.rfAdjacentRejectionDb.toFixed(1)} dB`;
      break;
    }
    case 2: {
      waveA = result.rfPreselectorOut;
      waveB = result.lnaOut;
      specA = result.spectrumRfOut;
      specB = result.spectrumLnaOut ?? result.spectrumRfOut;
      const st = computeSignalStats(waveB);
      footerText = `DC +12V ON  |  Out ${st.rmsV.toFixed(3)} Vrms  |  Friis NF ${m.cascadedNoiseFigureDb.toFixed(2)} dB`;
      break;
    }
    case 3: {
      waveB = result.loSignal;
      specB = result.spectrumLo;
      const st = computeSignalStats(waveB);
      footerText = `PURE LO (${params.injectionMode.toUpperCase()})  |  ${st.rmsV.toFixed(3)} Vrms`;
      break;
    }
    case 4: {
      waveA = result.lnaOut;
      waveB = result.mixerOut;
      specA = result.spectrumLnaOut ?? result.spectrumRfOut;
      specB = result.spectrumMixerOut;
      fMax = specMixMax;
      footerText = `IF=${formatFreqHz(m.ifActualFreqHz)}  |  SUM=${formatFreqHz(m.sumFreqHz)}  |  Conv ${m.conversionGainDb.toFixed(1)} dB`;
      break;
    }
    case 5: {
      waveA = result.mixerOut;
      waveB = result.ifFilterOut;
      specA = result.spectrumMixerOut;
      specB = result.spectrumIfFiltered;
      fMax = specMixMax;
      footerText = `Sum Rej ${m.ifSumRejectionDb.toFixed(0)} dB  |  Adj Rej ${m.ifAdjacentRejectionDb.toFixed(1)} dB`;
      break;
    }
    case 6: {
      waveA = result.ifFilterOut;
      waveB = result.ifAmpOut;
      specA = result.spectrumIfFiltered;
      specB = result.spectrumIfAmpOut ?? result.spectrumIfFiltered;
      fMax = Math.min(m.fsUsedHz * 0.49, Math.max(m.ifTargetFreqHz * 3, 200));
      const st = computeSignalStats(waveB);
      footerText = `${params.agcEnabled ? 'AGC ACTIVE' : 'AGC OFF'}  |  Out ${st.rmsV.toFixed(3)} Vrms`;
      break;
    }
    case 7: {
      waveA = result.ifAmpOut;
      waveB = result.detectorOut;
      specA = result.spectrumIfAmpOut ?? result.spectrumIfFiltered;
      specB = result.spectrumDetectorOut ?? result.spectrumRecovered;
      fMax = Math.min(m.fsUsedHz * 0.49, Math.max(m.ifTargetFreqHz * 2.5, params.basebandLpfCutoffHz * 4));
      const st = computeSignalStats(waveB);
      footerText = `Mode: ${params.amDetectorType.toUpperCase()}  |  Det ${st.rmsV.toFixed(3)} Vrms`;
      break;
    }
    case 8: {
      waveA = result.detectorOut;
      waveB = result.lpfOut ?? result.recoveredOutput;
      specA = result.spectrumDetectorOut ?? result.spectrumRecovered;
      specB = result.spectrumLpfOut ?? result.spectrumRecovered;
      fMax = specBbMax;
      const st = computeSignalStats(waveB);
      footerText = `${(params.basebandLpfType ?? 'butterworth').toUpperCase()} ${params.basebandLpfOrder ?? 4}P  |  BB ${st.rmsV.toFixed(3)} Vrms`;
      break;
    }
    case 9:
    default: {
      waveA = result.originalMessage;
      waveB = result.recoveredOutput;
      specA = result.spectrumOrig;
      specB = result.spectrumRecovered;
      fMax = specBbMax;
      const st = computeSignalStats(waveB);
      footerText = `Out ${st.rmsV.toFixed(3)} Vrms  |  ρ=${m.correlation.toFixed(3)}  |  SNR ${m.outputSnrDb.toFixed(1)} dB`;
      break;
    }
  }

  // Draw faint comparison trace first, then bright output trace
  if (waveA && waveB) {
    drawWaveform(ctx, waveA, scopeX + 2, scopeY + 2, scopeW - 4, scopeH - 4, 'rgba(148, 163, 184, 0.45)', phaseOffsetNorm, 1.5);
    drawWaveform(ctx, waveB, scopeX + 2, scopeY + 2, scopeW - 4, scopeH - 4, accent, phaseOffsetNorm, 2.4);
  } else if (waveB) {
    drawWaveform(ctx, waveB, scopeX + 2, scopeY + 2, scopeW - 4, scopeH - 4, accent, phaseOffsetNorm, 2.4);
  } else if (waveA) {
    drawWaveform(ctx, waveA, scopeX + 2, scopeY + 2, scopeW - 4, scopeH - 4, accent, phaseOffsetNorm, 2.4);
  }

  // Draw spectra
  if (specA && specB) {
    drawSpectrum(ctx, specA, fMax, specX + 2, specY + 2, specW - 4, specH - 4, 'rgba(148, 163, 184, 0.45)', 0.1);
    drawSpectrum(ctx, specB, fMax, specX + 2, specY + 2, specW - 4, specH - 4, accent, 0.28);
  } else if (specB) {
    drawSpectrum(ctx, specB, fMax, specX + 2, specY + 2, specW - 4, specH - 4, accent, 0.28);
  } else if (specA) {
    drawSpectrum(ctx, specA, fMax, specX + 2, specY + 2, specW - 4, specH - 4, accent, 0.28);
  }

  // Filter response overlay for Stage 1 & Stage 5
  if (id === 1 && !params.rfBypass) {
    drawFilterCurve(ctx, result.rfResponseFreqsHz, result.rfResponseMag, fMax, specX + 2, specY + 2, specW - 4, specH - 4, '#fbbf24');
  } else if (id === 5) {
    drawFilterCurve(ctx, result.ifResponseFreqsHz, result.ifResponseMag, fMax, specX + 2, specY + 2, specW - 4, specH - 4, '#fbbf24');
  }

  // Labels inside plots
  ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
  ctx.fillText('TIME (V)', scopeX + 6, scopeY + 14);
  ctx.fillText(`SPECTRUM 0..${formatFreqHz(fMax)}`, specX + 6, specY + 14);

  // Footer telemetry bar
  ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(footerText, 14, 290);

  texture.needsUpdate = true;
}
