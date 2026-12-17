import * as THREE from 'three';
import {
  computeDsbLpfFrequencyResponse,
  type DsbScParams,
  type DsbScResult,
} from '../../dsp/dsbSc';
import type { SpectrumResult } from '../../dsp/types';
import { computeDsbStats, formatDsbFreq, type DsbNodeId } from './dsbStageMetadata';

export interface DsbModuleScreen {
  id: DsbNodeId;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
}

const W = 512;
const H = 304;

export function createDsbModuleScreen(
  id: DsbNodeId,
  maxAnisotropy: number
): DsbModuleScreen {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas for DSB-SC 3D instrument screen.');
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, maxAnisotropy);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return { id, canvas, ctx, texture };
}

function drawGrid(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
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

function drawWave(
  ctx: CanvasRenderingContext2D,
  samples: ArrayLike<number> | undefined,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  phaseOffsetNorm: number,
  lineWidth = 2.2,
  fixedMaxAbs?: number,
  windowFraction = 0.45
) {
  if (!samples || samples.length < 2) return;
  const N = samples.length;
  let maxAbs = fixedMaxAbs ?? 0;
  if (!fixedMaxAbs) {
    const stride = Math.max(1, Math.floor(N / 280));
    for (let i = 0; i < N; i += stride) {
      const av = Math.abs(samples[i]);
      if (av > maxAbs) maxAbs = av;
    }
  }
  if (maxAbs < 1e-6) maxAbs = 1;

  const winCount = Math.min(N, Math.max(120, Math.floor(N * windowFraction)));
  const startIdx = Math.floor((phaseOffsetNorm % 1) * Math.max(1, N - winCount));
  const step = Math.max(1, Math.floor(winCount / 190));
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
  const bins = 96;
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
  const barH = h - 8;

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

export function renderDsbModuleScreen(
  surface: DsbModuleScreen,
  params: DsbScParams,
  result: DsbScResult,
  isSelected: boolean,
  phaseOffsetNorm: number,
  lpfResponseCache?: { freqsHz: number[]; mag: number[] }
) {
  const { ctx, texture, id } = surface;
  const m = result.metrics;
  const fc = m.carrierFrequencyHz;
  const Wmsg = m.messageBandwidthHz;

  ctx.fillStyle = '#090e17';
  ctx.fillRect(0, 0, W, H);

  const accents: Record<DsbNodeId, string> = {
    1: '#38bdf8',
    2: '#60a5fa',
    3: '#14b8a6',
    4: '#818cf8',
    5: '#2dd4bf',
    6: '#10b981',
  };
  const accent = accents[id];

  ctx.fillStyle = isSelected ? accent : '#162032';
  ctx.fillRect(0, 0, W, 42);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 40, W, 3);

  const titles: Record<DsbNodeId, string> = {
    1: 'S1 · RX DSB-SC INPUT r(t)',
    2: `S2 · RECEIVER AGC (${params.agcEnabled === false ? 'OFF' : 'ON'})`,
    3: 'S3 · LOCAL OSC & SYNC',
    4: 'S4 · PRODUCT MIXER (×)',
    5: 'S5 · BASEBAND LPF',
    6: 'S6 · RECOVERED m̂(t)',
  };

  ctx.font = 'bold 16px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = isSelected ? '#08101c' : '#f8fafc';
  ctx.fillText(titles[id], 14, 27);

  ctx.font = 'bold 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'right';
  const effGain = m.effectiveChannelGain ?? (params.channelMode === 'ideal' ? 1 : params.channelGain);
  const agcGain = m.agcAppliedGain ?? (params.agcEnabled === false ? 1 : 1 / Math.max(1e-6, effGain));

  let rightTag = '';
  if (id === 1) rightTag = `fc ${formatDsbFreq(fc)}`;
  else if (id === 2) rightTag = `GAIN ${agcGain.toFixed(2)}×`;
  else if (id === 3) rightTag = `φ=${params.loPhaseErrorDeg}° Δf=${params.loFreqOffsetHz}Hz`;
  else if (id === 4) rightTag = `cosφ=${m.theoreticalPhaseScale.toFixed(2)}`;
  else if (id === 5) rightTag = `fc_LPF ${params.lpfCutoffHz}Hz`;
  else if (id === 6) rightTag = `ρ=${m.correlation.toFixed(3)}`;

  ctx.fillStyle = isSelected ? '#08101c' : accent;
  ctx.fillText(rightTag, W - 14, 27);
  ctx.textAlign = 'left';

  const sx = 14;
  const sy = 54;
  const sw = W - 28;
  const sh = 104;
  const fx = 14;
  const fy = 170;
  const fw = W - 28;
  const fh = 96;

  if (id === 1) {
    // Stage 1: Received r(t) waveform + Suppressed-carrier DSB-SC spectrum
    drawGrid(ctx, sx, sy, sw, sh);
    drawGrid(ctx, fx, fy, fw, fh);
    drawWave(ctx, result.received, sx + 2, sy + 2, sw - 4, sh - 4, accent, phaseOffsetNorm, 2.2);
    const fMax = Math.min(m.sampleRateHz * 0.48, fc + Math.max(Wmsg * 3, 240));
    drawSpectrum(ctx, result.spectrumReceived, fMax, fx + 2, fy + 2, fw - 4, fh - 4, accent, 0.28);
    // Dashed red marker at fc showing suppressed carrier location
    const fcX = fx + 2 + (fc / Math.max(1, fMax)) * (fw - 4);
    ctx.strokeStyle = 'rgba(248, 113, 113, 0.85)';
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(fcX, fy + 4);
    ctx.lineTo(fcX, fy + fh - 2);
    ctx.stroke();
    ctx.setLineDash([]);

    const rxSt = computeDsbStats(result.received);
    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
    ctx.fillText('r(t) WAVEFORM', sx + 6, sy + 14);
    ctx.fillText(`LSB/USB SPECTRUM (fc=${fc}Hz SUPPRESSED)`, fx + 6, fy + 14);
    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(`r(t) ${rxSt.rmsV.toFixed(3)} Vrms  |  Supp ${m.carrierSuppressionDb.toFixed(0)} dB  |  g=${effGain.toFixed(2)}`, 14, 290);
  } else if (id === 2) {
    // Stage 2: AGC Input vs Output level bars + leveled waveform
    drawGrid(ctx, sx, sy, sw, sh);
    const agcOut = result.agcOutput ?? result.received;
    const rxSt = computeDsbStats(result.received);
    const agcSt = computeDsbStats(agcOut);
    const scaleRef = Math.max(0.5, rxSt.peakV, agcSt.peakV);
    drawWave(ctx, result.received, sx + 2, sy + 2, sw - 4, sh - 4, 'rgba(148, 163, 184, 0.5)', phaseOffsetNorm, 1.5, scaleRef);
    drawWave(ctx, agcOut, sx + 2, sy + 2, sw - 4, sh - 4, accent, phaseOffsetNorm, 2.3, scaleRef);

    // Level meter panel
    drawGrid(ctx, fx, fy, fw, fh);
    const maxBarRef = Math.max(1.0, params.carrierAmplitude * params.messageAmplitude * 1.1);
    const inPct = Math.min(1, rxSt.peakV / maxBarRef);
    const outPct = Math.min(1, agcSt.peakV / maxBarRef);

    ctx.font = 'bold 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`INPUT LEVEL:  ${rxSt.rmsV.toFixed(3)} Vrms`, fx + 12, fy + 26);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(fx + 12, fy + 33, fw - 24, 14);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(fx + 12, fy + 33, (fw - 24) * inPct, 14);

    ctx.fillStyle = '#60a5fa';
    ctx.fillText(`OUTPUT LEVEL: ${agcSt.rmsV.toFixed(3)} Vrms  (×${agcGain.toFixed(2)})`, fx + 12, fy + 68);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(fx + 12, fy + 75, fw - 24, 14);
    ctx.fillStyle = params.agcEnabled === false ? '#f59e0b' : '#3b82f6';
    ctx.fillRect(fx + 12, fy + 75, (fw - 24) * outPct, 14);

    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
    ctx.fillText('IN r(t) vs AGC-STABILIZED OUT', sx + 6, sy + 14);
    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(
      params.agcEnabled === false
        ? `AGC BYPASSED (1.00×)  |  Ch Gain g=${effGain.toFixed(2)}`
        : `AGC COMPENSATING 1/g = ${agcGain.toFixed(2)}×  |  Ch g=${effGain.toFixed(2)}`,
      14,
      290
    );
  } else if (id === 3) {
    // Stage 3: Independent LO sinusoid vs TX reference carrier (shows phase error & freq drift)
    drawGrid(ctx, sx, sy, sw, sh);
    drawGrid(ctx, fx, fy, fw, fh);
    const refNorm = new Float64Array(result.carrier.length);
    const invAc = 1 / Math.max(0.1, params.carrierAmplitude);
    for (let i = 0; i < refNorm.length; i++) refNorm[i] = result.carrier[i] * invAc;
    const loNorm = new Float64Array(result.localOscillator.length);
    const invLo = 1 / Math.max(0.1, params.loAmplitude);
    for (let i = 0; i < loNorm.length; i++) loNorm[i] = result.localOscillator[i] * invLo;

    // Zoom tightly (~12% window) so carrier cycles and phase shift are crystal clear!
    drawWave(ctx, refNorm, sx + 2, sy + 2, sw - 4, sh - 4, 'rgba(148, 163, 184, 0.5)', phaseOffsetNorm, 1.6, 1.15, 0.14);
    drawWave(ctx, loNorm, sx + 2, sy + 2, sw - 4, sh - 4, accent, phaseOffsetNorm, 2.4, 1.15, 0.14);

    const fMax = Math.min(m.sampleRateHz * 0.48, fc * 1.8);
    if (result.spectrumLocalOscillator) {
      drawSpectrum(ctx, result.spectrumLocalOscillator, fMax, fx + 2, fy + 2, fw - 4, fh - 4, accent, 0.28);
    }

    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
    ctx.fillText('LO c_LO(t) [TEAL] vs TX REF [GRAY]', sx + 6, sy + 14);
    ctx.fillText(`PURE LO TONE @ ${(fc + params.loFreqOffsetHz).toFixed(1)} Hz`, fx + 6, fy + 14);

    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = Math.abs(m.theoreticalPhaseScale) < 0.08 ? '#f87171' : '#cbd5e1';
    ctx.fillText(
      `A'c=${params.loAmplitude.toFixed(1)}V  |  Costas φ_e=${m.costasFinalPhaseErrDeg.toFixed(1)}°  |  Sq ${m.squaringRecoveredFreqHz.toFixed(0)}Hz`,
      14,
      290
    );
  } else if (id === 4) {
    // Stage 4: Product Detector — Input A + Input B + Product Output + Dual Spectrum (Baseband + 2fc)
    drawGrid(ctx, sx, sy, sw, sh);
    drawGrid(ctx, fx, fy, fw, fh);
    drawWave(ctx, result.received, sx + 2, sy + 2, sw - 4, sh - 4, 'rgba(56, 189, 248, 0.45)', phaseOffsetNorm, 1.3);
    drawWave(ctx, result.localOscillator, sx + 2, sy + 2, sw - 4, sh - 4, 'rgba(20, 184, 166, 0.45)', phaseOffsetNorm, 1.3);
    drawWave(ctx, result.productOutput, sx + 2, sy + 2, sw - 4, sh - 4, accent, phaseOffsetNorm, 2.3);

    const fMax = Math.min(m.sampleRateHz * 0.48, 2 * fc + Math.max(Wmsg * 3, 260));
    if (result.spectrumProduct) {
      drawSpectrum(ctx, result.spectrumProduct, fMax, fx + 2, fy + 2, fw - 4, fh - 4, accent, 0.28);
    }

    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.8)';
    ctx.fillText('2·r(t)·c_LO(t) PRODUCT WAVE', sx + 6, sy + 14);
    ctx.fillText(`SPECTRUM: BASEBAND + 2fc (${(2 * fc).toFixed(0)}Hz)`, fx + 6, fy + 14);

    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = Math.abs(m.theoreticalPhaseScale) < 0.08 ? '#f87171' : '#cbd5e1';
    ctx.fillText(
      Math.abs(m.theoreticalPhaseScale) < 0.08
        ? `QUADRATURE NULL (φ=${params.loPhaseErrorDeg}°): ONLY 2fc REMAINS`
        : `IN A: r(t) × IN B: LO  |  Baseband × ${m.theoreticalPhaseScale.toFixed(2)}`,
      14,
      290
    );
  } else if (id === 5) {
    // Stage 5: Baseband LPF — Product Out vs LPF Out + Spectrum with |H_LPF(f)| overlay
    drawGrid(ctx, sx, sy, sw, sh);
    drawGrid(ctx, fx, fy, fw, fh);
    const prodSt = computeDsbStats(result.productOutput);
    const refScale = Math.max(0.25, prodSt.peakV);
    drawWave(ctx, result.productOutput, sx + 2, sy + 2, sw - 4, sh - 4, 'rgba(148, 163, 184, 0.4)', phaseOffsetNorm, 1.3, refScale);
    drawWave(ctx, result.lpfOutput, sx + 2, sy + 2, sw - 4, sh - 4, accent, phaseOffsetNorm, 2.4, refScale);

    const fMax = Math.min(m.sampleRateHz * 0.48, 2 * fc + Math.max(Wmsg * 3, 260));
    if (result.spectrumProduct) {
      drawSpectrum(ctx, result.spectrumProduct, fMax, fx + 2, fy + 2, fw - 4, fh - 4, 'rgba(148, 163, 184, 0.5)', 0.12);
    }
    if (result.spectrumLpf) {
      drawSpectrum(ctx, result.spectrumLpf, fMax, fx + 2, fy + 2, fw - 4, fh - 4, accent, 0.3);
    }

    const resp =
      lpfResponseCache ??
      computeDsbLpfFrequencyResponse(m.sampleRateHz, params.lpfCutoffHz, params.lpfOrder, params.lpfType);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < resp.freqsHz.length; i += 2) {
      const f = resp.freqsHz[i];
      if (f > fMax) break;
      const px = fx + 2 + (f / Math.max(1, fMax)) * (fw - 4);
      const py = fy + fh - 2 - Math.min(1.05, resp.mag[i]) * (fh - 10);
      if (!started) {
        ctx.moveTo(px, py);
        started = true;
      } else {
        ctx.lineTo(px, py);
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.8)';
    ctx.fillText('LPF OUT (2fc REMOVED)', sx + 6, sy + 14);
    ctx.fillText(`PASSBAND + |H_LPF(f)| [2fc ATTENUATED]`, fx + 6, fy + 14);
    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(`${params.lpfType.toUpperCase()} ${params.lpfOrder}-pole  |  Cutoff ${params.lpfCutoffHz} Hz`, 14, 290);
  } else {
    // Stage 6: Original m(t) [gray/amber dashed] vs Recovered m_hat(t) [emerald] — fixed scale shows attenuation & null!
    drawGrid(ctx, sx, sy, sw, sh);
    drawGrid(ctx, fx, fy, fw, fh);
    const msgSt = computeDsbStats(result.message);
    const recSt = computeDsbStats(result.recoveredMessage);
    const fixedRef = Math.max(0.5, msgSt.peakV * 1.15);

    drawWave(ctx, result.message, sx + 2, sy + 2, sw - 4, sh - 4, 'rgba(251, 191, 36, 0.75)', phaseOffsetNorm, 1.8, fixedRef, 0.95);
    drawWave(ctx, result.recoveredMessage, sx + 2, sy + 2, sw - 4, sh - 4, accent, phaseOffsetNorm, 2.5, fixedRef, 0.95);

    const fMax = Math.min(m.sampleRateHz * 0.48, Math.max(params.lpfCutoffHz * 1.6, Wmsg * 3, 180));
    drawSpectrum(ctx, result.spectrumMessage, fMax, fx + 2, fy + 2, fw - 4, fh - 4, 'rgba(251, 191, 36, 0.5)', 0.1);
    drawSpectrum(ctx, result.spectrumRecovered, fMax, fx + 2, fy + 2, fw - 4, fh - 4, accent, 0.3);

    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.8)';
    ctx.fillText('ORIGINAL m(t) [GOLD] vs RECOVERED m̂(t) [GREEN]', sx + 6, sy + 14);
    ctx.fillText(`BASEBAND SPECTRUM 0..${formatDsbFreq(fMax)}`, fx + 6, fy + 14);

    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = recSt.rmsV < msgSt.rmsV * 0.12 ? '#f87171' : '#cbd5e1';
    ctx.fillText(
      `Out ${recSt.rmsV.toFixed(3)} Vrms  |  MSE ${m.mseV2.toExponential(1)}  |  SNR ${m.recoveredSnrDb >= 99 ? '>95' : m.recoveredSnrDb.toFixed(1)}dB`,
      14,
      290
    );
  }

  texture.needsUpdate = true;
}
