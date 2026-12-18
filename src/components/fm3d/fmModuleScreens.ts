import * as THREE from 'three';
import type { FmParams, FmSimulationResult } from '../../dsp/fm';
import type { SpectrumResult } from '../../dsp/types';
import {
  computeFmStats,
  formatFmFreq,
  getFmDetectorShortLabel,
  type FmNodeId,
} from './fmStageMetadata';

export interface FmModuleScreen {
  id: FmNodeId;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
}

const W = 512;
const H = 304;

export function createFmModuleScreen(id: FmNodeId, maxAnisotropy: number): FmModuleScreen {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas for FM 3D instrument screen.');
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
  fillAlpha = 0.24,
  fixedGlobalMax?: number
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
}

export function renderFmModuleScreen(
  surface: FmModuleScreen,
  params: FmParams,
  result: FmSimulationResult,
  isSelected: boolean,
  phaseOffsetNorm: number
) {
  const { ctx, texture, id } = surface;
  const m = result.metrics;
  const fc = m.carrierFrequencyHz;
  const det = params.activeDetector;

  ctx.fillStyle = '#090e17';
  ctx.fillRect(0, 0, W, H);

  const detAccent =
    det === 'slope'
      ? '#f59e0b'
      : det === 'balanced'
        ? '#a855f7'
        : det === 'quadrature'
          ? '#14b8a6'
          : m.pllLocked
            ? '#10b981'
            : '#f43f5e';

  const accent =
    id === 1
      ? '#38bdf8'
      : id === 2
        ? params.limiterEnabled
          ? '#60a5fa'
          : '#f59e0b'
        : id === 3
          ? detAccent
          : '#10b981';

  ctx.fillStyle = isSelected ? accent : '#162032';
  ctx.fillRect(0, 0, W, 42);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 40, W, 3);

  const titles: Record<FmNodeId, string> = {
    1: 'S1 · RX FM INPUT r(t)',
    2: `S2 · AMP LIMITER (${params.limiterEnabled ? 'ON' : 'BYPASS'})`,
    3: `S3 · ${getFmDetectorShortLabel(det).toUpperCase()}`,
    4: `S4 · RECOVERED m̂(t)`,
  };

  ctx.font = 'bold 16px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = isSelected ? '#08101c' : '#f8fafc';
  ctx.fillText(titles[id], 14, 27);

  ctx.font = 'bold 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'right';
  let rightTag = '';
  if (id === 1) rightTag = `βf=${m.fmModulationIndex.toFixed(2)} · Δf=${m.peakFrequencyDeviationHz.toFixed(0)}Hz`;
  else if (id === 2) rightTag = `ENV ${m.envelopeAfterLimiterVarPct.toFixed(1)}%`;
  else if (id === 3) {
    rightTag = det === 'pll' ? (m.pllLocked ? 'PLL LOCK' : 'UNLOCKED') : `BW=${params.lpfCutoffHz}Hz`;
  } else {
    rightTag = `ρ=${m.correlation.toFixed(3)}`;
  }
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
    drawWave(ctx, result.received, sx + 2, sy + 2, sw - 4, sh - 4, accent, phaseOffsetNorm, 2.0, undefined, 0.28);

    const bwSpan = Math.max(m.carsonBandwidthHz * 1.45, m.messageBandwidthHz * 4, 1200);
    const fMin = Math.max(0, fc - bwSpan);
    const fMax = Math.min(m.sampleRateHz * 0.48, fc + bwSpan);
    drawSpectrumRange(ctx, result.spectrumReceived, fMin, fMax, fx + 2, fy + 2, fw - 4, fh - 4, accent, 0.28);

    // Carson BW shaded span
    const cL = fx + 2 + ((Math.max(fMin, m.carsonLowerHz) - fMin) / Math.max(1, fMax - fMin)) * (fw - 4);
    const cR = fx + 2 + ((Math.min(fMax, m.carsonUpperHz) - fMin) / Math.max(1, fMax - fMin)) * (fw - 4);
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.78)';
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(cL, fy + 4, Math.max(4, cR - cL), fh - 8);
    ctx.setLineDash([]);

    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.fillText(`r(t) @ fc=${formatFmFreq(fc)} (SNR ${m.measuredChannelSnrDb.toFixed(1)} dB)`, sx + 6, sy + 14);
    ctx.fillText(`FM SPECTRUM + CARSON BW [GOLD = ${formatFmFreq(m.carsonBandwidthHz)}]`, fx + 6, fy + 14);

    const st = computeFmStats(result.received);
    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(
      `r(t) ${st.rmsV.toFixed(3)} Vrms  |  Pairs: ${m.significantSidebandPairs}  |  Δf=±${m.peakFrequencyDeviationHz.toFixed(1)}Hz`,
      14,
      290
    );
  } else if (id === 2) {
    drawGrid(ctx, sx, sy, sw, sh);
    drawGrid(ctx, fx, fy, fw, fh);

    const rxSt = computeFmStats(result.received);
    const limSt = computeFmStats(result.limitedSignal);
    const scale = Math.max(0.4, rxSt.peakV, limSt.peakV);
    drawWave(ctx, result.received, sx + 2, sy + 2, sw - 4, sh - 4, 'rgba(148, 163, 184, 0.55)', phaseOffsetNorm, 1.4, scale, 0.28);
    drawWave(ctx, result.limitedSignal, sx + 2, sy + 2, sw - 4, sh - 4, accent, phaseOffsetNorm, 2.2, scale, 0.28);

    const beforePct = Math.min(1, m.envelopeBeforeLimiterVarPct / 40);
    const afterPct = Math.min(1, m.envelopeAfterLimiterVarPct / 40);

    ctx.font = 'bold 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`PRE-LIMITER ENVELOPE VAR:  ${m.envelopeBeforeLimiterVarPct.toFixed(2)}%`, fx + 12, fy + 26);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(fx + 12, fy + 33, fw - 24, 14);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(fx + 12, fy + 33, (fw - 24) * beforePct, 14);

    ctx.fillStyle = accent;
    ctx.fillText(
      `POST-LIMITER ENVELOPE VAR: ${m.envelopeAfterLimiterVarPct.toFixed(2)}% ${params.limiterEnabled ? '(CLIPPED)' : '(BYPASSED)'}`,
      fx + 12,
      fy + 68
    );
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(fx + 12, fy + 75, fw - 24, 14);
    ctx.fillStyle = accent;
    ctx.fillRect(fx + 12, fy + 75, (fw - 24) * afterPct, 14);

    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.fillText('RAW r(t) [GRAY] vs LIMITED r_lim(t)', sx + 6, sy + 14);
    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(
      params.limiterEnabled
        ? `AM NOISE STRIPPED  |  ZERO-CROSSINGS PRESERVED`
        : `LIMITER BYPASSED — AM NOISE LEAKS TO DETECTOR`,
      14,
      290
    );
  } else if (id === 3) {
    drawGrid(ctx, sx, sy, sw, sh);
    drawGrid(ctx, fx, fy, fw, fh);

    if (det === 'slope') {
      drawWave(ctx, result.slopeFmToAm, sx + 2, sy + 2, sw - 4, sh - 4, '#fbbf24', phaseOffsetNorm, 1.8, undefined, 0.45);
      drawWave(ctx, result.recoveredSlope, sx + 2, sy + 2, sw - 4, sh - 4, accent, phaseOffsetNorm, 2.3, undefined, 0.9);
      // LC skirt |H(f)| plot
      const fArr = result.slopeFilterFreqs;
      const mArr = result.slopeFilterMag;
      if (fArr.length > 1) {
        const fMin = fArr[0];
        const fMax = fArr[fArr.length - 1];
        let maxM = 0;
        for (let i = 0; i < mArr.length; i++) if (mArr[i] > maxM) maxM = mArr[i];
        maxM = Math.max(1e-6, maxM);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        for (let i = 0; i < fArr.length; i++) {
          const px = fx + 2 + ((fArr[i] - fMin) / Math.max(1, fMax - fMin)) * (fw - 4);
          const py = fy + fh - 4 - (mArr[i] / maxM) * (fh - 14);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
        const fcX = fx + 2 + ((fc - fMin) / Math.max(1, fMax - fMin)) * (fw - 4);
        ctx.strokeStyle = '#f59e0b';
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(fcX, fy + 4);
        ctx.lineTo(fcX, fy + fh - 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
      ctx.fillText('FM-TO-AM ENVELOPE & SLOPE OUT', sx + 6, sy + 14);
      ctx.fillText(`SINGLE LC SKIRT |H(f)| @ fc=${formatFmFreq(fc)}`, fx + 6, fy + 14);
    } else if (det === 'balanced') {
      const combSt = computeFmStats(result.balancedCombined);
      const scale = Math.max(0.2, combSt.peakV);
      drawWave(ctx, result.balancedUpperBranch, sx + 2, sy + 2, sw - 4, sh - 4, '#38bdf8', phaseOffsetNorm, 1.5, scale, 0.85);
      drawWave(ctx, result.balancedLowerBranch, sx + 2, sy + 2, sw - 4, sh - 4, '#fb7185', phaseOffsetNorm, 1.5, scale, 0.85);
      drawWave(ctx, result.balancedCombined, sx + 2, sy + 2, sw - 4, sh - 4, accent, phaseOffsetNorm, 2.3, scale, 0.85);
      drawWave(ctx, result.message, fx + 2, fy + 2, fw - 4, fh - 4, 'rgba(251, 191, 36, 0.72)', phaseOffsetNorm, 1.7, undefined, 0.95);
      drawWave(ctx, result.recoveredBalanced, fx + 2, fy + 2, fw - 4, fh - 4, accent, phaseOffsetNorm, 2.3, undefined, 0.95);

      ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
      ctx.fillText('UPPER TANK [BLUE] - LOWER [ROSE] = S-CURVE', sx + 6, sy + 14);
      ctx.fillText('BALANCED RECOVERED [PURPLE] vs m(t) [GOLD]', fx + 6, fy + 14);
    } else if (det === 'quadrature') {
      drawWave(ctx, result.limitedSignal, sx + 2, sy + 2, sw - 4, sh - 4, 'rgba(56, 189, 248, 0.5)', phaseOffsetNorm, 1.5, undefined, 0.12);
      drawWave(ctx, result.quadShiftedSignal, sx + 2, sy + 2, sw - 4, sh - 4, '#2dd4bf', phaseOffsetNorm, 2.1, undefined, 0.12);
      drawWave(ctx, result.quadMultiplierOut, fx + 2, fy + 2, fw - 4, fh - 4, 'rgba(148, 163, 184, 0.45)', phaseOffsetNorm, 1.3, undefined, 0.75);
      drawWave(ctx, result.recoveredQuadrature, fx + 2, fy + 2, fw - 4, fh - 4, accent, phaseOffsetNorm, 2.4, undefined, 0.75);

      ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
      ctx.fillText('r_lim(t) [BLUE] & 90° TANK r_quad(t) [TEAL]', sx + 6, sy + 14);
      ctx.fillText('MULTIPLIER OUT [GRAY] → LPF QUAD OUT [TEAL]', fx + 6, fy + 14);
    } else {
      // PLL FM Detector
      const devMax = Math.max(20, m.peakFrequencyDeviationHz * 1.25);
      drawWave(ctx, result.pllPhaseDetectorOut, sx + 2, sy + 2, sw - 4, sh - 4, '#f59e0b', phaseOffsetNorm, 1.6, undefined, 0.55);
      drawWave(ctx, result.pllTrackingErrorRad, sx + 2, sy + 2, sw - 4, sh - 4, '#38bdf8', phaseOffsetNorm, 1.9, Math.PI, 0.55);
      drawWave(ctx, result.freqDeviationHz, fx + 2, fy + 2, fw - 4, fh - 4, 'rgba(251, 191, 36, 0.7)', phaseOffsetNorm, 1.8, devMax, 0.95);
      drawWave(ctx, result.pllLoopFilterOutHz, fx + 2, fy + 2, fw - 4, fh - 4, accent, phaseOffsetNorm, 2.4, devMax, 0.95);

      ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
      ctx.fillText('PHASE DET [GOLD] & VCO TRACK ERR [BLUE]', sx + 6, sy + 14);
      ctx.fillText('LOOP FILTER OUT [GREEN] vs Δfi(t) [GOLD]', fx + 6, fy + 14);
    }

    const activeRow = result.detectorComparison.find((d) => d.detector === det);
    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = det === 'pll' && !m.pllLocked ? '#fda4af' : '#cbd5e1';
    ctx.fillText(
      det === 'pll'
        ? `PD→LF→VCO  |  Err ${m.pllTrackingErrorRadRms.toFixed(3)}rad  |  THD ${activeRow?.thdPct.toFixed(2) ?? '0.00'}%`
        : `${getFmDetectorShortLabel(det).toUpperCase()}  |  ρ=${activeRow?.correlation.toFixed(3) ?? '—'}  |  THD ${activeRow?.thdPct.toFixed(2) ?? '—'}%`,
      14,
      290
    );
  } else {
    // Stage 4: Recovered Message m̂(t) [green] vs Original m(t) [gold] + Baseband Spectrum
    drawGrid(ctx, sx, sy, sw, sh);
    drawGrid(ctx, fx, fy, fw, fh);
    const msgSt = computeFmStats(result.message);
    const recSt = computeFmStats(result.recoveredMessage);
    const fixedRef = Math.max(0.4, msgSt.peakV * 1.15, recSt.peakV * 1.15);

    drawWave(ctx, result.message, sx + 2, sy + 2, sw - 4, sh - 4, 'rgba(251, 191, 36, 0.8)', phaseOffsetNorm, 1.8, fixedRef, 0.95);
    drawWave(ctx, result.recoveredMessage, sx + 2, sy + 2, sw - 4, sh - 4, accent, phaseOffsetNorm, 2.5, fixedRef, 0.95);

    const fMax = Math.min(m.sampleRateHz * 0.48, Math.max(params.lpfCutoffHz * 1.6, m.messageBandwidthHz * 3, 600));
    drawSpectrumRange(ctx, result.spectrumMessage, 0, fMax, fx + 2, fy + 2, fw - 4, fh - 4, 'rgba(251, 191, 36, 0.5)', 0.1);
    drawSpectrumRange(ctx, result.spectrumRecovered, 0, fMax, fx + 2, fy + 2, fw - 4, fh - 4, accent, 0.3);

    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.fillText(`ORIG m(t) [GOLD] vs ${getFmDetectorShortLabel(det).toUpperCase()} m̂(t) [GREEN]`, sx + 6, sy + 14);
    ctx.fillText(`BASEBAND SPECTRUM (0 – ${formatFmFreq(fMax)})`, fx + 6, fy + 14);

    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = m.correlation < 0.85 ? '#fbbf24' : '#cbd5e1';
    ctx.fillText(
      `ρ=${m.correlation.toFixed(4)}  |  MSE ${m.mseV2.toExponential(1)}  |  SNR ${m.recoveredSnrDb >= 99 ? '>95' : m.recoveredSnrDb.toFixed(1)}dB`,
      14,
      290
    );
  }

  texture.needsUpdate = true;
}
