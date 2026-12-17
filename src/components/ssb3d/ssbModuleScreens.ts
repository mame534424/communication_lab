import * as THREE from 'three';
import { computeDsbLpfFrequencyResponse } from '../../dsp/dsbSc';
import type { SsbScParams, SsbScResult } from '../../dsp/ssbSc';
import type { SpectrumResult } from '../../dsp/types';
import { computeSsbStats, formatSsbFreq, type SsbNodeId } from './ssbStageMetadata';

export interface SsbModuleScreen {
  id: SsbNodeId;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
}

const W = 512;
const H = 304;

export function createSsbModuleScreen(
  id: SsbNodeId,
  maxAnisotropy: number
): SsbModuleScreen {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas for SSB-SC 3D instrument screen.');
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

function drawSpectrumRange(
  ctx: CanvasRenderingContext2D,
  spec: SpectrumResult | undefined,
  fMin: number,
  fMax: number,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  fillAlpha = 0.22,
  fixedGlobalMax?: number
): number {
  if (!spec || spec.freqsSingle.length === 0) return 1;
  const freqs = spec.freqsSingle;
  const amps = spec.ampSingle;
  const bins = 96;
  const bucketMax = new Float32Array(bins);
  let globalMax = 0;
  const span = Math.max(1, fMax - fMin);

  for (let i = 0; i < freqs.length; i++) {
    const f = freqs[i];
    if (f < fMin || f > fMax) continue;
    const b = Math.min(bins - 1, Math.max(0, Math.floor(((f - fMin) / span) * bins)));
    const a = amps[i];
    if (a > bucketMax[b]) bucketMax[b] = a;
    if (a > globalMax) globalMax = a;
  }
  const scaleMax = Math.max(1e-9, fixedGlobalMax ?? globalMax);

  const baseY = y + h - 2;
  const barH = h - 8;

  ctx.fillStyle = color;
  ctx.globalAlpha = fillAlpha;
  ctx.beginPath();
  ctx.moveTo(x, baseY);
  for (let b = 0; b < bins; b++) {
    const px = x + (b / (bins - 1)) * w;
    const py = baseY - Math.min(1.05, bucketMax[b] / scaleMax) * barH;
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
    const py = baseY - Math.min(1.05, bucketMax[b] / scaleMax) * barH;
    if (b === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  return scaleMax;
}

export function renderSsbModuleScreen(
  surface: SsbModuleScreen,
  params: SsbScParams,
  result: SsbScResult,
  isSelected: boolean,
  phaseOffsetNorm: number,
  lpfResponseCache?: { freqsHz: number[]; mag: number[] }
) {
  const { ctx, texture, id } = surface;
  const m = result.metrics;
  const fc = m.carrierFrequencyHz;
  const Wmsg = m.messageBandwidthHz;
  const sb = m.activeSideband;

  ctx.fillStyle = '#090e17';
  ctx.fillRect(0, 0, W, H);

  const accents: Record<SsbNodeId, string> = {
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

  const titles: Record<SsbNodeId, string> = {
    1: `S1 · RX SSB-${sb} INPUT r(t)`,
    2: `S2 · RECEIVER AGC (${params.agcEnabled === false ? 'OFF' : 'ON'})`,
    3: 'S3 · INDEPENDENT LOCAL OSC',
    4: `S4 · PRODUCT DETECTOR (${sb})`,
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
  if (id === 1) rightTag = `${sb} · fc ${formatSsbFreq(fc)}`;
  else if (id === 2) rightTag = `GAIN ${agcGain.toFixed(2)}×`;
  else if (id === 3) rightTag = `φ=${params.loPhaseErrorDeg}° Δf=${params.loFreqOffsetHz}Hz`;
  else if (id === 4) rightTag = `${sb} φ=${params.loPhaseErrorDeg}°`;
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
    // Stage 1: Received SSB r(t) waveform + Single-Sideband Spectrum vs DSB reference
    drawGrid(ctx, sx, sy, sw, sh);
    drawGrid(ctx, fx, fy, fw, fh);
    drawWave(ctx, result.received, sx + 2, sy + 2, sw - 4, sh - 4, accent, phaseOffsetNorm, 2.2, undefined, 0.28);

    const specSpan = Math.max(Wmsg * 1.8, 1200);
    const fMin = Math.max(0, fc - specSpan);
    const fMax = Math.min(m.sampleRateHz * 0.48, fc + specSpan);
    const maxScale = drawSpectrumRange(
      ctx,
      result.spectrumDsb,
      fMin,
      fMax,
      fx + 2,
      fy + 2,
      fw - 4,
      fh - 4,
      'rgba(148, 163, 184, 0.4)',
      0.08
    );
    drawSpectrumRange(
      ctx,
      result.spectrumReceived,
      fMin,
      fMax,
      fx + 2,
      fy + 2,
      fw - 4,
      fh - 4,
      accent,
      0.32,
      Math.max(maxScale * 0.7, m.desiredSidebandPeakV * effGain * 1.1)
    );

    // Carrier marker at fc + active sideband highlight bar
    const fcX = fx + 2 + ((fc - fMin) / Math.max(1, fMax - fMin)) * (fw - 4);
    ctx.strokeStyle = 'rgba(248, 113, 113, 0.85)';
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(fcX, fy + 4);
    ctx.lineTo(fcX, fy + fh - 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = sb === 'USB' ? 'rgba(56, 189, 248, 0.16)' : 'rgba(45, 212, 191, 0.16)';
    if (sb === 'USB') {
      ctx.fillRect(fcX, fy + 2, fx + fw - 2 - fcX, 18);
    } else {
      ctx.fillRect(fx + 2, fy + 2, Math.max(0, fcX - (fx + 2)), 18);
    }

    const rxSt = computeSsbStats(result.received);
    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.82)';
    ctx.fillText(`r(t) SSB-${sb} (${params.method === 'filtering' ? 'BPF' : 'HILBERT'})`, sx + 6, sy + 14);
    ctx.fillText(`${sb} ACTIVE vs DSB REF [GRAY] (fc SUPPRESSED)`, fx + 6, fy + 14);

    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(
      `r(t) ${rxSt.rmsV.toFixed(3)} Vrms  |  Supp ${m.sidebandSuppressionDb.toFixed(1)} dB  |  BW ${m.ssbBandwidthHz.toFixed(0)} Hz`,
      14,
      290
    );
  } else if (id === 2) {
    // Stage 2: AGC Input vs Stabilized Output + Vrms Level Bars
    drawGrid(ctx, sx, sy, sw, sh);
    const agcOut = result.agcOutput ?? result.received;
    const rxSt = computeSsbStats(result.received);
    const agcSt = computeSsbStats(agcOut);
    const scaleRef = Math.max(0.4, rxSt.peakV, agcSt.peakV);
    drawWave(ctx, result.received, sx + 2, sy + 2, sw - 4, sh - 4, 'rgba(148, 163, 184, 0.5)', phaseOffsetNorm, 1.5, scaleRef, 0.3);
    drawWave(ctx, agcOut, sx + 2, sy + 2, sw - 4, sh - 4, accent, phaseOffsetNorm, 2.3, scaleRef, 0.3);

    drawGrid(ctx, fx, fy, fw, fh);
    const maxBarRef = Math.max(0.8, params.carrierAmplitude * params.messageAmplitude * 0.65);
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
    ctx.fillStyle = 'rgba(226, 232, 240, 0.8)';
    ctx.fillText('IN r(t) vs AGC-COMPENSATED OUT', sx + 6, sy + 14);
    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(
      params.agcEnabled === false
        ? `AGC BYPASSED (1.00×)  |  Ch Gain g=${effGain.toFixed(2)}`
        : `AGC ACTIVE 1/g = ${agcGain.toFixed(2)}×  |  Ch g=${effGain.toFixed(2)}`,
      14,
      290
    );
  } else if (id === 3) {
    // Stage 3: Independent LO c_LO(t) vs TX Reference + LO Spectrum
    drawGrid(ctx, sx, sy, sw, sh);
    drawGrid(ctx, fx, fy, fw, fh);

    const loNorm = new Float64Array(result.localOscillator.length);
    const invLo = 1 / Math.max(0.1, params.loAmplitude);
    for (let i = 0; i < loNorm.length; i++) loNorm[i] = result.localOscillator[i] * invLo;

    // Tight zoom (~6% window) so carrier cycles and phase shift phi are readable
    drawWave(ctx, result.carrierInPhase, sx + 2, sy + 2, sw - 4, sh - 4, 'rgba(148, 163, 184, 0.5)', phaseOffsetNorm, 1.6, 1.15, 0.08);
    drawWave(ctx, loNorm, sx + 2, sy + 2, sw - 4, sh - 4, accent, phaseOffsetNorm, 2.4, 1.15, 0.08);

    const fMax = Math.min(m.sampleRateHz * 0.48, fc * 1.6);
    if (result.spectrumLocalOscillator) {
      drawSpectrumRange(ctx, result.spectrumLocalOscillator, 0, fMax, fx + 2, fy + 2, fw - 4, fh - 4, accent, 0.28);
    }

    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.82)';
    ctx.fillText('INDEPENDENT c_LO(t) [TEAL] vs TX REF [GRAY]', sx + 6, sy + 14);
    ctx.fillText(`PURE LO TONE @ ${(fc + params.loFreqOffsetHz).toFixed(1)} Hz (NO RF INPUT)`, fx + 6, fy + 14);

    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = Math.abs(params.loPhaseErrorDeg) > 0.5 ? '#fbbf24' : '#cbd5e1';
    ctx.fillText(
      `A'c=${params.loAmplitude.toFixed(1)}V  |  φ=${params.loPhaseErrorDeg}°  |  Δf=${params.loFreqOffsetHz >= 0 ? '+' : ''}${params.loFreqOffsetHz} Hz`,
      14,
      290
    );
  } else if (id === 4) {
    // Stage 4: Product Detector — Input A (AGC RF) + Input B (LO) + 2*r(t)*c_LO(t) + Baseband & 2fc spectrum
    drawGrid(ctx, sx, sy, sw, sh);
    drawGrid(ctx, fx, fy, fw, fh);
    const agcIn = result.agcOutput ?? result.received;
    drawWave(ctx, agcIn, sx + 2, sy + 2, sw - 4, sh - 4, 'rgba(56, 189, 248, 0.42)', phaseOffsetNorm, 1.3, undefined, 0.3);
    drawWave(ctx, result.localOscillator, sx + 2, sy + 2, sw - 4, sh - 4, 'rgba(20, 184, 166, 0.42)', phaseOffsetNorm, 1.3, undefined, 0.3);
    drawWave(ctx, result.productOutput, sx + 2, sy + 2, sw - 4, sh - 4, accent, phaseOffsetNorm, 2.3, undefined, 0.3);

    const fMax = Math.min(m.sampleRateHz * 0.48, 2 * fc + Math.max(Wmsg * 2.2, 1200));
    if (result.spectrumProduct) {
      drawSpectrumRange(ctx, result.spectrumProduct, 0, fMax, fx + 2, fy + 2, fw - 4, fh - 4, accent, 0.28);
    }

    const phiRad = (params.loPhaseErrorDeg * Math.PI) / 180;
    const isQuadDist = Math.abs(Math.cos(phiRad)) < 0.08;

    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.82)';
    ctx.fillText('IN A: r(t) × IN B: c_LO(t) → 2·r(t)·c_LO(t)', sx + 6, sy + 14);
    ctx.fillText(`SPECTRUM: BASEBAND + 2fc (~${(2 * fc).toFixed(0)} Hz)`, fx + 6, fy + 14);

    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = isQuadDist ? '#fbbf24' : '#cbd5e1';
    ctx.fillText(
      isQuadDist
        ? `φ=${params.loPhaseErrorDeg}°: ±m̂_H(t) HILBERT DISTORTION (NO NULL)`
        : `MIX: m·cosφ ${sb === 'USB' ? '+' : '−'} m̂_H·sinφ  |  Tones ${m.shiftedTone1Hz.toFixed(0)}Hz`,
      14,
      290
    );
  } else if (id === 5) {
    // Stage 5: Baseband LPF — Product Out vs LPF Out + Spectrum + |H_LPF(f)| overlay
    drawGrid(ctx, sx, sy, sw, sh);
    drawGrid(ctx, fx, fy, fw, fh);
    const prodSt = computeSsbStats(result.productOutput);
    const refScale = Math.max(0.25, prodSt.peakV);
    drawWave(ctx, result.productOutput, sx + 2, sy + 2, sw - 4, sh - 4, 'rgba(148, 163, 184, 0.4)', phaseOffsetNorm, 1.3, refScale, 0.45);
    drawWave(ctx, result.lpfOutput, sx + 2, sy + 2, sw - 4, sh - 4, accent, phaseOffsetNorm, 2.4, refScale, 0.45);

    const fMax = Math.min(m.sampleRateHz * 0.48, 2 * fc + Math.max(Wmsg * 2.2, 1200));
    if (result.spectrumProduct) {
      drawSpectrumRange(ctx, result.spectrumProduct, 0, fMax, fx + 2, fy + 2, fw - 4, fh - 4, 'rgba(148, 163, 184, 0.5)', 0.12);
    }
    if (result.spectrumLpf) {
      drawSpectrumRange(ctx, result.spectrumLpf, 0, fMax, fx + 2, fy + 2, fw - 4, fh - 4, accent, 0.3);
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
    ctx.fillStyle = 'rgba(226, 232, 240, 0.82)';
    ctx.fillText('LPF OUT (2fc HIGH-FREQ REMOVED)', sx + 6, sy + 14);
    ctx.fillText('PASSBAND + |H_LPF(f)| [GOLD]', fx + 6, fy + 14);

    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(
      `${params.lpfType.toUpperCase()} ${params.lpfOrder}-pole  |  Cutoff ${params.lpfCutoffHz} Hz`,
      14,
      290
    );
  } else {
    // Stage 6: Original m(t) [gold] vs Recovered m_hat(t) [emerald] + Baseband Spectrum showing Δf shifts!
    drawGrid(ctx, sx, sy, sw, sh);
    drawGrid(ctx, fx, fy, fw, fh);
    const msgSt = computeSsbStats(result.message);
    const recSt = computeSsbStats(result.recoveredMessage);
    const fixedRef = Math.max(0.5, msgSt.peakV * 1.15, recSt.peakV * 1.15);

    drawWave(ctx, result.message, sx + 2, sy + 2, sw - 4, sh - 4, 'rgba(251, 191, 36, 0.78)', phaseOffsetNorm, 1.8, fixedRef, 0.95);
    drawWave(ctx, result.recoveredMessage, sx + 2, sy + 2, sw - 4, sh - 4, accent, phaseOffsetNorm, 2.5, fixedRef, 0.95);

    const fMax = Math.min(
      m.sampleRateHz * 0.48,
      Math.max(params.lpfCutoffHz * 1.4, Wmsg * 2.2 + Math.abs(params.loFreqOffsetHz), 1200)
    );
    drawSpectrumRange(ctx, result.spectrumMessage, 0, fMax, fx + 2, fy + 2, fw - 4, fh - 4, 'rgba(251, 191, 36, 0.5)', 0.1);
    drawSpectrumRange(ctx, result.spectrumRecovered, 0, fMax, fx + 2, fy + 2, fw - 4, fh - 4, accent, 0.3);

    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.82)';
    ctx.fillText('ORIG m(t) [GOLD] vs RECOVERED m̂(t) [GREEN]', sx + 6, sy + 14);
    ctx.fillText(
      `BASEBAND SPEC (TONE ${m.shiftedTone1Hz.toFixed(0)}${m.shiftedTone2Hz !== null ? ` & ${m.shiftedTone2Hz.toFixed(0)}` : ''} Hz)`,
      fx + 6,
      fy + 14
    );

    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = Math.abs(params.loPhaseErrorDeg) > 5 ? '#fbbf24' : '#cbd5e1';
    ctx.fillText(
      `ρ=${m.correlation.toFixed(4)}  |  MSE ${m.mseV2.toExponential(1)}  |  SNR ${m.recoveredSnrDb >= 99 ? '>95' : m.recoveredSnrDb.toFixed(1)}dB`,
      14,
      290
    );
  }

  texture.needsUpdate = true;
}
