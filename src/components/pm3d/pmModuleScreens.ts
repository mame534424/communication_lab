import * as THREE from 'three';
import type { PmParams, PmSimulationResult } from '../../dsp/pm';
import type { SpectrumResult } from '../../dsp/types';
import { computePmStats, formatPmFreq, type PmNodeId } from './pmStageMetadata';

export interface PmModuleScreen {
  id: PmNodeId;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
}

const W = 512;
const H = 304;

export function createPmModuleScreen(id: PmNodeId, maxAnisotropy: number): PmModuleScreen {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas for PM 3D instrument screen.');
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
  fillAlpha = 0.24
) {
  if (!spec || spec.freqsSingle.length === 0) return;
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
  const scaleMax = Math.max(1e-9, globalMax);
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
}

export function renderPmModuleScreen(
  surface: PmModuleScreen,
  params: PmParams,
  result: PmSimulationResult,
  isSelected: boolean,
  phaseOffsetNorm: number
) {
  const { ctx, texture, id } = surface;
  const m = result.metrics;
  const fc = m.carrierFrequencyHz;

  ctx.fillStyle = '#090e17';
  ctx.fillRect(0, 0, W, H);

  const accents: Record<PmNodeId, string> = {
    1: '#38bdf8',
    2: params.limiterEnabled ? '#60a5fa' : '#f59e0b',
    3: '#818cf8',
    4: '#2dd4bf',
    5: m.pllLocked ? '#14b8a6' : '#f43f5e',
    6: '#10b981',
    7: '#f59e0b',
  };
  const accent = accents[id];

  ctx.fillStyle = isSelected ? accent : '#162032';
  ctx.fillRect(0, 0, W, 42);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 40, W, 3);

  const titles: Record<PmNodeId, string> = {
    1: 'S1 · RX PM INPUT r(t)',
    2: `S2 · AMP LIMITER (${params.limiterEnabled ? 'ON' : 'BYPASS'})`,
    3: 'S3 · PLL PHASE DETECTOR',
    4: 'S4 · PLL LOOP FILTER',
    5: `S5 · PHASE TRACK (${m.pllLocked ? 'LOCK' : 'SLIP'})`,
    6: 'S6 · RECOVERED PM m̂(t)',
    7: 'ALT · FREQ DET + INTEGRATOR',
  };

  ctx.font = 'bold 16px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = isSelected ? '#08101c' : '#f8fafc';
  ctx.fillText(titles[id], 14, 27);

  ctx.font = 'bold 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'right';
  let rightTag = '';
  if (id === 1) rightTag = `βp=${m.pmModulationIndex.toFixed(2)} · Δφ=${m.peakPhaseDeviationRad.toFixed(2)}r`;
  else if (id === 2) rightTag = `ENV ${m.envelopeAfterLimiterVarPct.toFixed(1)}%`;
  else if (id === 3) rightTag = `fc ${formatPmFreq(fc)}`;
  else if (id === 4) rightTag = `BW=${params.pllBandwidthHz}Hz ×${params.pllLoopGain.toFixed(1)}`;
  else if (id === 5) rightTag = `ERR ${m.phaseEstimationErrorRadRms.toFixed(2)}r`;
  else if (id === 6) rightTag = `ρ=${m.correlation.toFixed(3)}`;
  else rightTag = `ρ_alt=${m.freqIntCorrelation.toFixed(3)}`;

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
    drawGrid(ctx, sx, sy, sw, sh);
    drawGrid(ctx, fx, fy, fw, fh);
    drawWave(ctx, result.received, sx + 2, sy + 2, sw - 4, sh - 4, accent, phaseOffsetNorm, 2.0, undefined, 0.25);

    const span = Math.max(m.carsonBandwidthHz * 1.45, m.messageBandwidthHz * 4, 1200);
    const fMin = Math.max(0, fc - span);
    const fMax = Math.min(m.sampleRateHz * 0.48, fc + span);
    drawSpectrumRange(ctx, result.spectrumReceived, fMin, fMax, fx + 2, fy + 2, fw - 4, fh - 4, accent, 0.28);

    const rxSt = computePmStats(result.received);
    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.fillText(`r(t) PM WAVE @ fc=${formatPmFreq(fc)} (Δf_p ±${m.peakFrequencyDeviationHz.toFixed(1)}Hz)`, sx + 6, sy + 14);
    ctx.fillText(`PM RF SPECTRUM (B_PM=${formatPmFreq(m.carsonBandwidthHz)})`, fx + 6, fy + 14);

    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(
      `r(t) ${rxSt.rmsV.toFixed(3)} Vrms  |  Pairs: ${m.besselSignificantSidebandPairs}  |  SNR ${m.measuredChannelSnrDb.toFixed(1)}dB`,
      14,
      290
    );
  } else if (id === 2) {
    drawGrid(ctx, sx, sy, sw, sh);
    drawGrid(ctx, fx, fy, fw, fh);
    const rxSt = computePmStats(result.received);
    const limSt = computePmStats(result.limitedSignal);
    const scale = Math.max(0.4, rxSt.peakV, limSt.peakV);
    drawWave(ctx, result.received, sx + 2, sy + 2, sw - 4, sh - 4, 'rgba(148, 163, 184, 0.55)', phaseOffsetNorm, 1.4, scale, 0.28);
    drawWave(ctx, result.limitedSignal, sx + 2, sy + 2, sw - 4, sh - 4, accent, phaseOffsetNorm, 2.2, scale, 0.28);

    const beforePct = Math.min(1, m.envelopeBeforeLimiterVarPct / 40);
    const afterPct = Math.min(1, m.envelopeAfterLimiterVarPct / 40);
    ctx.font = 'bold 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`PRE-LIMITER ENV VAR:  ${m.envelopeBeforeLimiterVarPct.toFixed(2)}%`, fx + 12, fy + 26);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(fx + 12, fy + 33, fw - 24, 14);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(fx + 12, fy + 33, (fw - 24) * beforePct, 14);

    ctx.fillStyle = accent;
    ctx.fillText(`POST-LIMITER ENV VAR: ${m.envelopeAfterLimiterVarPct.toFixed(2)}%`, fx + 12, fy + 68);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(fx + 12, fy + 75, fw - 24, 14);
    ctx.fillStyle = accent;
    ctx.fillRect(fx + 12, fy + 75, (fw - 24) * afterPct, 14);

    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.fillText('IN r(t) vs CONSTANT-ENV LIMITED OUT', sx + 6, sy + 14);
    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(
      params.limiterEnabled
        ? 'AM NOISE CLIPPED · ZERO-CROSSINGS KEPT'
        : 'LIMITER BYPASSED — AM NOISE UNCLIPPED',
      14,
      290
    );
  } else if (id === 3) {
    drawGrid(ctx, sx, sy, sw, sh);
    drawGrid(ctx, fx, fy, fw, fh);
    drawWave(ctx, result.limitedSignal, sx + 2, sy + 2, sw - 4, sh - 4, 'rgba(56, 189, 248, 0.5)', phaseOffsetNorm, 1.4, undefined, 0.12);
    drawWave(ctx, result.pllTrackedCarrier, sx + 2, sy + 2, sw - 4, sh - 4, '#14b8a6', phaseOffsetNorm, 1.9, undefined, 0.12);
    drawWave(ctx, result.pllPhaseDetectorOut, fx + 2, fy + 2, fw - 4, fh - 4, accent, phaseOffsetNorm, 2.2, undefined, 0.75);

    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.fillText('IN A: r_lim(t) [BLUE] & IN B: TRACKED VCO [TEAL]', sx + 6, sy + 14);
    ctx.fillText('PHASE DETECTOR ERROR e_PD(t) → TO LOOP FILTER', fx + 6, fy + 14);
    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(
      `PD Peak ${computePmStats(result.pllPhaseDetectorOut).peakV.toFixed(3)}V  |  Track Range ±${params.pllTrackingRangeHz}Hz`,
      14,
      290
    );
  } else if (id === 4) {
    drawGrid(ctx, sx, sy, sw, sh);
    drawGrid(ctx, fx, fy, fw, fh);
    drawWave(ctx, result.pllPhaseDetectorOut, sx + 2, sy + 2, sw - 4, sh - 4, 'rgba(129, 140, 248, 0.58)', phaseOffsetNorm, 1.5, undefined, 0.7);
    drawWave(ctx, result.pllLoopFilterOut, fx + 2, fy + 2, fw - 4, fh - 4, accent, phaseOffsetNorm, 2.3, undefined, 0.9);

    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.fillText('RAW PHASE DETECTOR INPUT e_PD(t)', sx + 6, sy + 14);
    ctx.fillText(`SMOOTHED LOOP FILTER OUT (fn=${params.pllBandwidthHz}Hz, K=${params.pllLoopGain.toFixed(1)}×)`, fx + 6, fy + 14);
    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(
      `Steady Err ${m.pllSteadyStatePhaseErrDeg.toFixed(2)}°  |  Ch Δf ${params.channelFreqOffsetHz} Hz`,
      14,
      290
    );
  } else if (id === 5) {
    drawGrid(ctx, sx, sy, sw, sh);
    drawGrid(ctx, fx, fy, fw, fh);
    const devScale = Math.max(0.2, m.peakPhaseDeviationRad * 1.25);
    drawWave(ctx, result.pllTrackedCarrier, sx + 2, sy + 2, sw - 4, sh - 4, accent, phaseOffsetNorm, 2.0, undefined, 0.12);
    drawWave(ctx, result.phaseDeviationRad, fx + 2, fy + 2, fw - 4, fh - 4, 'rgba(251, 191, 36, 0.78)', phaseOffsetNorm, 1.8, devScale, 0.95);
    drawWave(ctx, result.pllTrackedPhaseDevRad, fx + 2, fy + 2, fw - 4, fh - 4, '#10b981', phaseOffsetNorm, 2.3, devScale, 0.95);

    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.fillText('TRACKED VCO CARRIER (FED BACK TO STAGE 3 PD)', sx + 6, sy + 14);
    ctx.fillText('TRUE Δφ(t) [GOLD] vs TRACKED PHASE Δθ̂(t) [GREEN]', fx + 6, fy + 14);
    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = m.pllLocked ? '#cbd5e1' : '#fda4af';
    ctx.fillText(
      `${m.pllLocked ? 'LOCKED' : 'UNLOCKED'}  |  Phase RMS Err ${m.phaseEstimationErrorRadRms.toFixed(3)} rad`,
      14,
      290
    );
  } else if (id === 6) {
    drawGrid(ctx, sx, sy, sw, sh);
    drawGrid(ctx, fx, fy, fw, fh);
    const msgSt = computePmStats(result.message);
    const recSt = computePmStats(result.recoveredMessagePll);
    const fixedRef = Math.max(0.4, msgSt.peakV * 1.15, recSt.peakV * 1.15);

    drawWave(ctx, result.message, sx + 2, sy + 2, sw - 4, sh - 4, 'rgba(251, 191, 36, 0.8)', phaseOffsetNorm, 1.8, fixedRef, 0.95);
    drawWave(ctx, result.recoveredMessagePll, sx + 2, sy + 2, sw - 4, sh - 4, accent, phaseOffsetNorm, 2.5, fixedRef, 0.95);

    const fMax = Math.min(m.sampleRateHz * 0.48, Math.max(params.lpfCutoffHz * 1.6, m.messageBandwidthHz * 3, 600));
    drawSpectrumRange(ctx, result.spectrumMessage, 0, fMax, fx + 2, fy + 2, fw - 4, fh - 4, 'rgba(251, 191, 36, 0.5)', 0.1);
    drawSpectrumRange(ctx, result.spectrumRecovered, 0, fMax, fx + 2, fy + 2, fw - 4, fh - 4, accent, 0.3);

    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.fillText('ORIG m(t) [GOLD] vs PLL RECOVERED m̂(t) [GREEN]', sx + 6, sy + 14);
    ctx.fillText(`BASEBAND SPECTRUM (0 – ${formatPmFreq(fMax)})`, fx + 6, fy + 14);

    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = m.correlation < 0.85 ? '#fbbf24' : '#cbd5e1';
    ctx.fillText(
      `ρ=${m.correlation.toFixed(4)}  |  RMSE ${m.rmseV.toFixed(3)}V  |  SNR ${m.recoveredSnrDb >= 99 ? '>95' : m.recoveredSnrDb.toFixed(1)}dB`,
      14,
      290
    );
  } else {
    // Stage 7: Alt Frequency Detector + Integrator Comparison Branch
    drawGrid(ctx, sx, sy, sw, sh);
    drawGrid(ctx, fx, fy, fw, fh);
    drawWave(ctx, result.freqDetectorHz, sx + 2, sy + 2, sw - 4, sh - 4, '#38bdf8', phaseOffsetNorm, 1.9, undefined, 0.9);
    const rawSt = computePmStats(result.recoveredMessageFreqIntRaw);
    const pllSt = computePmStats(result.recoveredMessagePll);
    const driftRef = Math.max(0.4, rawSt.peakV, pllSt.peakV);
    drawWave(ctx, result.recoveredMessageFreqIntRaw, fx + 2, fy + 2, fw - 4, fh - 4, '#f59e0b', phaseOffsetNorm, 1.8, driftRef, 0.95);
    drawWave(ctx, result.recoveredMessageFreqInt, fx + 2, fy + 2, fw - 4, fh - 4, '#c084fc', phaseOffsetNorm, 1.7, driftRef, 0.95);
    drawWave(ctx, result.recoveredMessagePll, fx + 2, fy + 2, fw - 4, fh - 4, '#10b981', phaseOffsetNorm, 2.2, driftRef, 0.95);

    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.fillText('FREQ DETECTOR f_dev(t) [PROPORTIONAL TO dm/dt]', sx + 6, sy + 14);
    ctx.fillText('RAW INT DRIFT [GOLD] vs DC-BLK [PURP] vs PLL [GREEN]', fx + 6, fy + 14);

    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#fbbf24';
    ctx.fillText(
      `Freq+Int ρ=${m.freqIntCorrelation.toFixed(3)} RMSE=${m.freqIntRmseV.toFixed(3)}V  |  PLL ρ=${m.correlation.toFixed(3)}`,
      14,
      290
    );
  }

  texture.needsUpdate = true;
}
