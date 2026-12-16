import type {
  CurrencyCode,
  FeasibilityResult,
  ProjectState,
} from '../types/feasibility';
import { computeExecutiveMetrics } from './executiveMetrics';
import { normalizeCurrencyCode } from './currencies';
import {
  formatDisplayCurrency,
  formatIndex,
  formatPercent,
} from './formatters';

export type VideoAspectRatio = '16:9' | '9:16';
export type VideoDurationPreset = 'short' | 'standard';

export interface VideoRenderOptions {
  aspectRatio: VideoAspectRatio;
  durationPreset: VideoDurationPreset;
  isDark: boolean;
  currency: CurrencyCode;
  sceneDurationsSec?: number[];
}

export interface VideoSceneInfo {
  id: number;
  label: string;
  shortLabel: string;
  startSec: number;
  endSec: number;
}

export interface VideoDimensions {
  width: number;
  height: number;
}

export function getVideoDurationSec(
  preset: VideoDurationPreset,
  sceneDurationsSec?: number[],
): number {
  if (sceneDurationsSec && sceneDurationsSec.length === 4) {
    return sceneDurationsSec.reduce((sum, d) => sum + Math.max(1.5, d), 0);
  }
  return preset === 'short' ? 10 : 15;
}

export function getVideoDimensions(aspectRatio: VideoAspectRatio): VideoDimensions {
  return aspectRatio === '9:16'
    ? { width: 720, height: 1280 }
    : { width: 1280, height: 720 };
}

export function getVideoScenes(
  totalDurationSec: number,
  sceneDurationsSec?: number[],
): VideoSceneInfo[] {
  if (sceneDurationsSec && sceneDurationsSec.length === 4) {
    const d0 = Math.max(1.5, sceneDurationsSec[0]);
    const d1 = Math.max(1.5, sceneDurationsSec[1]);
    const d2 = Math.max(1.5, sceneDurationsSec[2]);
    const d3 = Math.max(1.5, sceneDurationsSec[3]);
    return [
      { id: 0, label: '01 · Profil & Keputusan Kelayakan', shortLabel: 'Profil', startSec: 0, endSec: d0 },
      { id: 1, label: '02 · Empat Indikator KPI Utama', shortLabel: 'KPI', startSec: d0, endSec: d0 + d1 },
      { id: 2, label: '03 · Proyeksi Kinerja & Arus Kas', shortLabel: 'Grafik', startSec: d0 + d1, endSec: d0 + d1 + d2 },
      { id: 3, label: '04 · Ketahanan Skenario & Rekomendasi', shortLabel: 'Skenario', startSec: d0 + d1 + d2, endSec: d0 + d1 + d2 + d3 },
    ];
  }
  const s1 = totalDurationSec * 0.24;
  const s2 = totalDurationSec * 0.50;
  const s3 = totalDurationSec * 0.77;
  return [
    { id: 0, label: '01 · Profil & Keputusan Kelayakan', shortLabel: 'Profil', startSec: 0, endSec: s1 },
    { id: 1, label: '02 · Empat Indikator KPI Utama', shortLabel: 'KPI', startSec: s1, endSec: s2 },
    { id: 2, label: '03 · Proyeksi Kinerja & Arus Kas', shortLabel: 'Grafik', startSec: s2, endSec: s3 },
    { id: 3, label: '04 · Ketahanan Skenario & Rekomendasi', shortLabel: 'Skenario', startSec: s3, endSec: totalDurationSec },
  ];
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function easeOutBack(t: number): number {
  const x = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawSurfaceCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
  stroke: string,
  shadowColor: string,
  lineWidth = 1.5,
): void {
  ctx.save();
  ctx.shadowColor = shadowColor;
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = fill;
  drawRoundedRect(ctx, x, y, w, h, r);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  drawRoundedRect(ctx, x, y, w, h, r);
  ctx.stroke();
  ctx.restore();
}

function drawStatusVectorIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  isFeasible: boolean,
  bgColor: string,
  fgColor: string,
): void {
  ctx.save();
  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = fgColor;
  ctx.lineWidth = Math.max(2.5, radius * 0.22);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (isFeasible) {
    ctx.beginPath();
    ctx.moveTo(cx - radius * 0.38, cy + radius * 0.04);
    ctx.lineTo(cx - radius * 0.1, cy + radius * 0.34);
    ctx.lineTo(cx + radius * 0.42, cy - radius * 0.32);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(cx, cy - radius * 0.36);
    ctx.lineTo(cx, cy + radius * 0.1);
    ctx.stroke();

    ctx.fillStyle = fgColor;
    ctx.beginPath();
    ctx.arc(cx, cy + radius * 0.38, Math.max(1.8, radius * 0.12), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (!clean) return [''];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        current = word;
      } else {
        lines.push(word);
        current = '';
      }
      if (lines.length === maxLines) {
        break;
      }
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  const consumedWords = lines.join(' ').split(' ').length;
  if (consumedWords < words.length && lines.length > 0) {
    let last = lines[lines.length - 1];
    while (last.length > 3 && ctx.measureText(`${last}...`).width > maxWidth) {
      last = last.slice(0, -1).trimEnd();
    }
    lines[lines.length - 1] = `${last}...`;
  }

  return lines;
}

interface Palette {
  bgTop: string;
  bgBottom: string;
  subtleGrid: string;
  surface: string;
  surfaceAlt: string;
  shadow: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  gridLine: string;
  trackBg: string;
  accentBlue: string;
  accentEmerald: string;
  accentCrimson: string;
  accentAmber: string;
  accentPurple: string;
  verdictSoftBg: string;
  verdictSolidBg: string;
  verdictText: string;
}

function getPalette(isDark: boolean, isFeasible: boolean): Palette {
  if (isDark) {
    return {
      bgTop: '#060A13',
      bgBottom: '#0D1526',
      subtleGrid: 'rgba(148, 163, 184, 0.04)',
      surface: '#111A2E',
      surfaceAlt: '#17223B',
      shadow: 'rgba(0, 0, 0, 0.42)',
      border: 'rgba(255, 255, 255, 0.09)',
      textPrimary: '#F8FAFC',
      textSecondary: '#CBD5E1',
      textMuted: '#94A3B8',
      gridLine: 'rgba(255, 255, 255, 0.08)',
      trackBg: 'rgba(255, 255, 255, 0.08)',
      accentBlue: '#38BDF8',
      accentEmerald: '#34D399',
      accentCrimson: '#FB7185',
      accentAmber: '#FBBF24',
      accentPurple: '#C084FC',
      verdictSoftBg: isFeasible
        ? 'rgba(16, 185, 129, 0.16)'
        : 'rgba(244, 63, 94, 0.16)',
      verdictSolidBg: isFeasible ? '#10B981' : '#F43F5E',
      verdictText: isFeasible ? '#34D399' : '#FB7185',
    };
  }
  return {
    bgTop: '#F6F8FC',
    bgBottom: '#EAEFF8',
    subtleGrid: 'rgba(15, 23, 42, 0.032)',
    surface: '#FFFFFF',
    surfaceAlt: '#F3F6FB',
    shadow: 'rgba(15, 23, 42, 0.065)',
    border: 'rgba(15, 23, 42, 0.08)',
    textPrimary: '#0F172A',
    textSecondary: '#334155',
    textMuted: '#64748B',
    gridLine: 'rgba(15, 23, 42, 0.08)',
    trackBg: 'rgba(15, 23, 42, 0.08)',
    accentBlue: '#007AFF',
    accentEmerald: '#059669',
    accentCrimson: '#E11D48',
    accentAmber: '#D97706',
    accentPurple: '#7C3AED',
    verdictSoftBg: isFeasible
      ? 'rgba(5, 150, 105, 0.11)'
      : 'rgba(225, 29, 72, 0.11)',
    verdictSolidBg: isFeasible ? '#059669' : '#E11D48',
    verdictText: isFeasible ? '#047857' : '#BE123C',
  };
}

const FONT_DISPLAY = '"Manrope", "DM Sans", system-ui, sans-serif';
const FONT_BODY = '"DM Sans", system-ui, sans-serif';
const FONT_MONO = '"JetBrains Mono", ui-monospace, monospace';

export interface PreparedVideoData {
  projectName: string;
  periodLabel: string;
  durationYears: number;
  discountRate: number;
  isFeasible: boolean;
  feasibleCriteriaCount: number;
  totalInvestmentIdr: number;
  totalRevenueIdr: number;
  totalOpexIdr: number;
  totalNetProfitIdr: number;
  npvIdr: number;
  irrPct: number | null;
  simplePaybackLabel: string;
  simplePaybackYears: number | null;
  discountedPaybackLabel: string;
  piValue: number | null;
  avgEbitdaMarginPct: number;
  avgNetMarginPct: number;
  roiPct: number;
  conclusion: string;
  operationalRows: Array<{
    label: string;
    revenueIdr: number;
    opexIdr: number;
    netCashFlowIdr: number;
  }>;
  cumulativeRows: Array<{
    label: string;
    yearIndex: number;
    cumulativeCashFlowIdr: number;
    cumulativePvIdr: number;
  }>;
  scenarios: Array<{
    label: string;
    key: string;
    feasible: boolean;
    npvIdr: number;
    irrPct: number | null;
    revDeltaPct: number;
    opexDeltaPct: number;
  }>;
}

export function prepareVideoData(
  state: ProjectState,
  result: FeasibilityResult,
): PreparedVideoData {
  const metrics = computeExecutiveMetrics(state, result);
  const operationalFlows = result.cashFlows.filter((cf) => cf.yearIndex >= 1);

  return {
    projectName: state.general.projectName.trim() || 'Studi Kelayakan Proyek',
    periodLabel: `${state.general.baseYear}–${state.general.baseYear + state.general.duration}`,
    durationYears: state.general.duration,
    discountRate: state.general.discountRate,
    isFeasible: result.overallFeasible,
    feasibleCriteriaCount: metrics.feasibleCriteriaCount,
    totalInvestmentIdr: result.totalInvestmentNominal,
    totalRevenueIdr: result.totalRevenueNominal,
    totalOpexIdr: result.totalOpexNominal,
    totalNetProfitIdr: result.totalNetProfitNominal,
    npvIdr: result.npv,
    irrPct: result.irr.value,
    simplePaybackLabel: result.simplePayback.formatted,
    simplePaybackYears: result.simplePayback.totalYears,
    discountedPaybackLabel: result.discountedPayback.formatted,
    piValue: result.pi,
    avgEbitdaMarginPct: metrics.avgEbitdaMarginPct,
    avgNetMarginPct: metrics.avgNetMarginPct,
    roiPct: metrics.roiPct,
    conclusion: result.conclusion,
    operationalRows: operationalFlows.map((cf) => ({
      label: `T${cf.yearIndex}`,
      revenueIdr: cf.totalRevenue,
      opexIdr: cf.totalOpex,
      netCashFlowIdr: cf.netCashFlow,
    })),
    cumulativeRows: result.cashFlows.map((cf) => ({
      label: `T${cf.yearIndex}`,
      yearIndex: cf.yearIndex,
      cumulativeCashFlowIdr: cf.cumulativeCashFlow,
      cumulativePvIdr: cf.cumulativePv,
    })),
    scenarios: metrics.scenarios.map(({ config, result: sRes }) => ({
      label: config.label,
      key: config.key,
      feasible: sRes.overallFeasible,
      npvIdr: sRes.npv,
      irrPct: sRes.irr.value,
      revDeltaPct: config.revenueDeltaPct,
      opexDeltaPct: config.opexDeltaPct,
    })),
  };
}

export function renderFsVideoFrame(
  ctx: CanvasRenderingContext2D,
  data: PreparedVideoData,
  state: ProjectState,
  options: VideoRenderOptions,
  timeSec: number,
): void {
  const { width, height } = getVideoDimensions(options.aspectRatio);
  const totalSec = getVideoDurationSec(
    options.durationPreset,
    options.sceneDurationsSec,
  );
  const clampedTime = Math.max(0, Math.min(totalSec, timeSec));
  const scenes = getVideoScenes(totalSec, options.sceneDurationsSec);
  const isPortrait = options.aspectRatio === '9:16';
  const currency = normalizeCurrencyCode(options.currency);
  const pal = getPalette(options.isDark, data.isFeasible);

  const fmtMoney = (amountIdr: number, compact = true) =>
    formatDisplayCurrency(amountIdr, currency, state.general, { compact });

  // 1. Editorial gradient backdrop
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, pal.bgTop);
  bgGrad.addColorStop(1, pal.bgBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle architectural dot/grid lines
  ctx.save();
  ctx.strokeStyle = pal.subtleGrid;
  ctx.lineWidth = 1;
  const gridStep = 64;
  for (let gx = gridStep; gx < width; gx += gridStep) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, height);
    ctx.stroke();
  }
  for (let gy = gridStep; gy < height; gy += gridStep) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(width, gy);
    ctx.stroke();
  }
  ctx.restore();

  // Drifting ambient radial highlight
  const drift = clampedTime / Math.max(1, totalSec);
  const orbX = width * (0.15 + 0.7 * drift);
  const orbY = height * 0.16;
  const orbGrad = ctx.createRadialGradient(orbX, orbY, 20, orbX, orbY, width * 0.58);
  orbGrad.addColorStop(
    0,
    data.isFeasible
      ? options.isDark
        ? 'rgba(16, 185, 129, 0.13)'
        : 'rgba(5, 150, 105, 0.08)'
      : options.isDark
        ? 'rgba(244, 63, 94, 0.13)'
        : 'rgba(225, 29, 72, 0.08)',
  );
  orbGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = orbGrad;
  ctx.fillRect(0, 0, width, height);

  // Top 4px brand accent bar
  const topAccentGrad = ctx.createLinearGradient(0, 0, width, 0);
  if (data.isFeasible) {
    topAccentGrad.addColorStop(0, pal.accentEmerald);
    topAccentGrad.addColorStop(0.55, pal.accentBlue);
    topAccentGrad.addColorStop(1, pal.accentPurple);
  } else {
    topAccentGrad.addColorStop(0, pal.accentCrimson);
    topAccentGrad.addColorStop(0.6, pal.accentAmber);
    topAccentGrad.addColorStop(1, pal.accentBlue);
  }
  ctx.fillStyle = topAccentGrad;
  ctx.fillRect(0, 0, width, 5);

  const padX = isPortrait ? 44 : 68;
  const topBarY = isPortrait ? 52 : 38;
  const contentTop = isPortrait ? 120 : 94;
  const contentBottom = height - (isPortrait ? 90 : 66);
  const contentW = width - padX * 2;
  const contentH = contentBottom - contentTop;

  // Determine active scene
  let activeSceneIdx = 0;
  for (let i = 0; i < scenes.length; i++) {
    if (clampedTime >= scenes[i].startSec) {
      activeSceneIdx = i;
    }
  }
  const scene = scenes[activeSceneIdx];
  const sceneDur = Math.max(0.5, scene.endSec - scene.startSec);
  const sceneLocal = clamp01((clampedTime - scene.startSec) / sceneDur);
  const enterProgress = easeOutCubic(Math.min(1, (clampedTime - scene.startSec) / 0.34));
  const exitProgress =
    activeSceneIdx < scenes.length - 1
      ? easeOutCubic(Math.min(1, (scene.endSec - clampedTime) / 0.22))
      : 1;
  const sceneAlpha = Math.min(enterProgress, exitProgress);
  const sceneShiftY = (1 - enterProgress) * 14 - (1 - exitProgress) * 10;

  // Persistent crisp executive top header
  ctx.save();
  ctx.fillStyle = pal.accentBlue;
  drawRoundedRect(ctx, padX, topBarY - 8, 16, 16, 4);
  ctx.fill();

  ctx.fillStyle = pal.textPrimary;
  ctx.font = `700 ${isPortrait ? 19 : 17}px ${FONT_DISPLAY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('RINGKASAN STUDI KELAYAKAN', padX + 26, topBarY);

  ctx.textAlign = 'right';
  ctx.fillStyle = pal.textMuted;
  ctx.font = `600 ${isPortrait ? 18 : 16}px ${FONT_MONO}`;
  ctx.fillText(
    `${data.periodLabel} · ${data.durationYears} Tahun · ${currency}`,
    width - padX,
    topBarY,
  );

  ctx.strokeStyle = pal.border;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(padX, topBarY + 24);
  ctx.lineTo(width - padX, topBarY + 24);
  ctx.stroke();
  ctx.restore();

  // Persistent segmented 4-chapter progress bar
  ctx.save();
  const barY = height - (isPortrait ? 44 : 32);
  const segGap = 10;
  const segCount = scenes.length;
  const segW = (contentW - segGap * (segCount - 1)) / segCount;
  const segH = 5;

  scenes.forEach((sc, idx) => {
    const sx = padX + idx * (segW + segGap);
    ctx.fillStyle = pal.trackBg;
    drawRoundedRect(ctx, sx, barY, segW, segH, 3);
    ctx.fill();

    let fillRatio = 0;
    if (clampedTime >= sc.endSec) {
      fillRatio = 1;
    } else if (clampedTime > sc.startSec) {
      fillRatio = clamp01((clampedTime - sc.startSec) / Math.max(0.1, sc.endSec - sc.startSec));
    }

    if (fillRatio > 0) {
      ctx.fillStyle = data.isFeasible ? pal.accentEmerald : pal.accentCrimson;
      drawRoundedRect(ctx, sx, barY, Math.max(5, segW * fillRatio), segH, 3);
      ctx.fill();
    }
  });

  ctx.fillStyle = pal.textMuted;
  ctx.font = `600 ${isPortrait ? 17 : 15}px ${FONT_BODY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText(scene.label, padX, barY - 10);

  ctx.textAlign = 'right';
  ctx.font = `600 ${isPortrait ? 17 : 15}px ${FONT_MONO}`;
  ctx.fillText(
    `${clampedTime.toFixed(1)}s / ${totalSec.toFixed(0)}s`,
    width - padX,
    barY - 10,
  );
  ctx.restore();

  // Render active scene with smooth opacity + micro-translation
  ctx.save();
  ctx.globalAlpha = sceneAlpha;
  ctx.translate(0, sceneShiftY);

  const sceneBox: SceneBox = {
    x: padX,
    y: contentTop,
    w: contentW,
    h: contentH,
    isPortrait,
    localProgress: sceneLocal,
    fmtMoney,
  };

  if (activeSceneIdx === 0) {
    renderScene1IntroVerdict(ctx, data, pal, sceneBox);
  } else if (activeSceneIdx === 1) {
    renderScene2KpiCards(ctx, data, pal, sceneBox);
  } else if (activeSceneIdx === 2) {
    renderScene3Charts(ctx, data, pal, sceneBox);
  } else {
    renderScene4ScenariosSummary(ctx, data, pal, sceneBox);
  }

  ctx.restore();
}

interface SceneBox {
  x: number;
  y: number;
  w: number;
  h: number;
  isPortrait: boolean;
  localProgress: number;
  fmtMoney: (amountIdr: number, compact?: boolean) => string;
}

function renderScene1IntroVerdict(
  ctx: CanvasRenderingContext2D,
  data: PreparedVideoData,
  pal: Palette,
  box: SceneBox,
): void {
  const { x, y, w, h, isPortrait, localProgress, fmtMoney } = box;
  const titleAnim = easeOutCubic(localProgress / 0.32);
  const stampAnim = easeOutBack((localProgress - 0.1) / 0.3);
  const statsAnim = easeOutCubic((localProgress - 0.28) / 0.34);

  const cardH = isPortrait ? h * 0.9 : h * 0.94;
  const cardY = y + (h - cardH) * 0.45;
  drawSurfaceCard(ctx, x, cardY, w, cardH, 28, pal.surface, pal.border, pal.shadow);

  const innerPad = isPortrait ? 38 : 52;
  const innerX = x + innerPad;
  const innerW = w - innerPad * 2;

  // Verdict badge with drawn vector checkmark/alert icon
  const verdictY = cardY + innerPad + (1 - titleAnim) * 14;
  const verdictLabel = data.isFeasible ? 'PROYEK LAYAK' : 'TIDAK LAYAK';
  const verdictSub = `${data.feasibleCriteriaCount}/4 Kriteria Terpenuhi`;

  ctx.save();
  const badgeW = isPortrait ? innerW : Math.min(480, innerW);
  const badgeH = isPortrait ? 72 : 62;
  const scale = 0.88 + 0.12 * stampAnim;
  ctx.translate(innerX + badgeW / 2, verdictY + badgeH / 2);
  ctx.scale(scale, scale);
  ctx.translate(-(innerX + badgeW / 2), -(verdictY + badgeH / 2));

  ctx.fillStyle = pal.verdictSoftBg;
  drawRoundedRect(ctx, innerX, verdictY, badgeW, badgeH, 16);
  ctx.fill();

  drawStatusVectorIcon(
    ctx,
    innerX + 32,
    verdictY + badgeH / 2,
    16,
    data.isFeasible,
    pal.verdictSolidBg,
    '#FFFFFF',
  );

  ctx.fillStyle = pal.verdictText;
  ctx.font = `800 ${isPortrait ? 24 : 22}px ${FONT_DISPLAY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(verdictLabel, innerX + 60, verdictY + badgeH / 2);

  ctx.textAlign = 'right';
  ctx.fillStyle = pal.textSecondary;
  ctx.font = `600 ${isPortrait ? 18 : 16}px ${FONT_BODY}`;
  ctx.fillText(verdictSub, innerX + badgeW - 22, verdictY + badgeH / 2);
  ctx.restore();

  // Project Headline
  const titleY = verdictY + badgeH + (isPortrait ? 42 : 34);
  ctx.fillStyle = pal.textPrimary;
  ctx.font = `800 ${isPortrait ? 42 : 44}px ${FONT_DISPLAY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const titleLines = wrapCanvasText(ctx, data.projectName, innerW, 2);
  const lineH = isPortrait ? 54 : 56;
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, innerX, titleY + idx * lineH);
  });

  // Executive Summary Paragraph
  const subY = titleY + titleLines.length * lineH + (isPortrait ? 24 : 16);
  ctx.fillStyle = pal.textSecondary;
  ctx.font = `400 ${isPortrait ? 22 : 20}px ${FONT_BODY}`;
  const summaryText =
    data.conclusion ||
    `Analisis kelayakan finansial untuk periode ${data.durationYears} tahun dengan target WACC ${formatPercent(data.discountRate, 1)}.`;
  const subLines = wrapCanvasText(ctx, summaryText, innerW, isPortrait ? 4 : 2);
  subLines.forEach((line, idx) => {
    ctx.fillText(line, innerX, subY + idx * (isPortrait ? 33 : 30));
  });

  // Bottom 3 Financial Anchors
  ctx.save();
  ctx.globalAlpha *= statsAnim;
  const metricRowY = cardY + cardH - innerPad - (isPortrait ? 264 : 122);
  const cols = isPortrait ? 1 : 3;
  const gap = isPortrait ? 16 : 20;
  const cellW = (innerW - gap * (cols - 1)) / cols;
  const cellH = isPortrait ? 78 : 114;

  const items = [
    {
      label: 'Total Kebutuhan Modal',
      value: fmtMoney(data.totalInvestmentIdr, true),
      color: pal.accentAmber,
    },
    {
      label: `Total Pendapatan (${data.durationYears} Thn)`,
      value: fmtMoney(data.totalRevenueIdr, true),
      color: pal.accentEmerald,
    },
    {
      label: 'Target WACC & Laba Bersih',
      value: `${formatPercent(data.discountRate, 1)} · ${fmtMoney(data.totalNetProfitIdr, true)}`,
      color: pal.accentBlue,
    },
  ];

  items.forEach((item, idx) => {
    const cx = isPortrait ? innerX : innerX + idx * (cellW + gap);
    const cy = isPortrait
      ? metricRowY + idx * (cellH + gap)
      : metricRowY + (1 - statsAnim) * 14;

    ctx.fillStyle = pal.surfaceAlt;
    drawRoundedRect(ctx, cx, cy, cellW, cellH, 16);
    ctx.fill();

    // Subtle top accent strip
    ctx.fillStyle = item.color;
    drawRoundedRect(ctx, cx + 20, cy + 16, 32, 4, 2);
    ctx.fill();

    ctx.fillStyle = pal.textMuted;
    ctx.font = `500 ${isPortrait ? 17 : 15}px ${FONT_BODY}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(item.label, cx + 20, cy + (isPortrait ? 26 : 30));

    ctx.fillStyle = pal.textPrimary;
    ctx.font = `700 ${isPortrait ? 23 : 24}px ${FONT_MONO}`;
    ctx.fillText(item.value, cx + 20, cy + (isPortrait ? 48 : 58));
  });
  ctx.restore();
}

function renderScene2KpiCards(
  ctx: CanvasRenderingContext2D,
  data: PreparedVideoData,
  pal: Palette,
  box: SceneBox,
): void {
  const { x, y, w, h, isPortrait, localProgress, fmtMoney } = box;

  ctx.fillStyle = pal.textPrimary;
  ctx.font = `800 ${isPortrait ? 32 : 30}px ${FONT_DISPLAY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('Empat Indikator Utama Kelayakan', x, y + 2);

  ctx.fillStyle = pal.textMuted;
  ctx.font = `500 ${isPortrait ? 19 : 17}px ${FONT_BODY}`;
  ctx.fillText(data.projectName, x, y + (isPortrait ? 44 : 40));

  const gridTop = y + (isPortrait ? 96 : 84);
  const gridH = h - (isPortrait ? 96 : 84);
  const cols = isPortrait ? 1 : 2;
  const rows = isPortrait ? 4 : 2;
  const gap = isPortrait ? 18 : 22;
  const cardW = (w - gap * (cols - 1)) / cols;
  const cardH = (gridH - gap * (rows - 1)) / rows;

  const countEase = easeOutCubic(Math.min(1, localProgress / 0.62));
  const gaugeEase = easeOutCubic(Math.min(1, (localProgress - 0.14) / 0.56));

  const npvAnimated = data.npvIdr * countEase;
  const irrAnimated = data.irrPct !== null ? data.irrPct * countEase : null;
  const piAnimated = data.piValue !== null ? data.piValue * countEase : null;

  const irrSpread =
    data.irrPct !== null ? data.irrPct - data.discountRate : null;

  const npvRatio =
    data.totalInvestmentIdr > 0
      ? clamp01(Math.abs(data.npvIdr) / data.totalInvestmentIdr)
      : data.npvIdr > 0
        ? 0.7
        : 0.2;

  const irrRatio =
    data.irrPct !== null
      ? clamp01(data.irrPct / Math.max(data.discountRate * 2, data.irrPct, 25))
      : 0;
  const waccMarkerRatio = clamp01(
    data.discountRate / Math.max(data.discountRate * 2, data.irrPct ?? 25, 25),
  );

  const paybackRatio =
    data.simplePaybackYears !== null && data.durationYears > 0
      ? clamp01(data.simplePaybackYears / data.durationYears)
      : 1;

  const piRatio =
    data.piValue !== null ? clamp01(data.piValue / Math.max(2.5, data.piValue)) : 0;
  const piThresholdRatio = clamp01(1 / Math.max(2.5, data.piValue ?? 2.5));

  const cards = [
    {
      title: 'Net Present Value (NPV)',
      value: fmtMoney(npvAnimated, true),
      sub:
        data.npvIdr > 0
          ? 'Memenuhi syarat (NPV > 0)'
          : 'Belum memenuhi (NPV <= 0)',
      accent: data.npvIdr > 0 ? pal.accentEmerald : pal.accentCrimson,
      gaugeRatio: npvRatio,
      markerRatio: null as number | null,
      gaugeLabel: 'Rasio NPV terhadap modal',
    },
    {
      title: 'Internal Rate of Return (IRR)',
      value: irrAnimated !== null ? formatPercent(irrAnimated, 2) : '—',
      sub:
        irrSpread !== null
          ? `Spread ${irrSpread >= 0 ? '+' : ''}${formatPercent(irrSpread, 1)} vs WACC ${formatPercent(data.discountRate, 1)}`
          : `Target WACC ${formatPercent(data.discountRate, 1)}`,
      accent:
        data.irrPct !== null && data.irrPct > data.discountRate
          ? pal.accentPurple
          : pal.accentAmber,
      gaugeRatio: irrRatio,
      markerRatio: waccMarkerRatio,
      gaugeLabel: `Garis batas: WACC ${formatPercent(data.discountRate, 1)}`,
    },
    {
      title: 'Waktu Balik Modal (Payback)',
      value: data.simplePaybackLabel,
      sub: `Teriskonto: ${data.discountedPaybackLabel}`,
      accent: pal.accentAmber,
      gaugeRatio: paybackRatio,
      markerRatio: null as number | null,
      gaugeLabel: `Horizon proyek ${data.durationYears} tahun`,
    },
    {
      title: 'Profitability Index (PI)',
      value: piAnimated !== null ? formatIndex(piAnimated, 2) : 'N/A',
      sub:
        data.piValue !== null && data.piValue > 1
          ? 'Efisien secara nilai (PI > 1,00x)'
          : 'Ambang batas kelayakan > 1,00x',
      accent:
        data.piValue !== null && data.piValue > 1
          ? pal.accentBlue
          : pal.accentCrimson,
      gaugeRatio: piRatio,
      markerRatio: piThresholdRatio,
      gaugeLabel: 'Garis batas: 1,00x',
    },
  ];

  cards.forEach((card, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const delay = idx * 0.08;
    const anim = easeOutCubic((localProgress - delay) / 0.34);

    const cx = x + col * (cardW + gap);
    const cy = gridTop + row * (cardH + gap) + (1 - anim) * 20;

    ctx.save();
    ctx.globalAlpha *= anim;
    drawSurfaceCard(ctx, cx, cy, cardW, cardH, 22, pal.surface, pal.border, pal.shadow);

    const p = 26;
    // Title
    ctx.fillStyle = pal.textSecondary;
    ctx.font = `600 ${isPortrait ? 20 : 18}px ${FONT_BODY}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(card.title, cx + p, cy + (isPortrait ? 22 : 24));

    // Big KPI number
    ctx.fillStyle = card.accent;
    ctx.font = `800 ${isPortrait ? 40 : 42}px ${FONT_MONO}`;
    ctx.fillText(card.value, cx + p, cy + (isPortrait ? 52 : 56));

    // Mini Gauge Bar
    const gY = cy + cardH - (isPortrait ? 62 : 70);
    const gW = cardW - p * 2;
    const gH = 8;
    ctx.fillStyle = pal.trackBg;
    drawRoundedRect(ctx, cx + p, gY, gW, gH, 4);
    ctx.fill();

    const fillW = Math.max(6, gW * card.gaugeRatio * gaugeEase);
    ctx.fillStyle = card.accent;
    drawRoundedRect(ctx, cx + p, gY, fillW, gH, 4);
    ctx.fill();

    if (card.markerRatio !== null) {
      const mx = cx + p + gW * card.markerRatio;
      ctx.fillStyle = pal.textPrimary;
      ctx.fillRect(mx - 1.5, gY - 4, 3, gH + 8);
    }

    // Status sublabel
    ctx.fillStyle = pal.textMuted;
    ctx.font = `500 ${isPortrait ? 16 : 15}px ${FONT_BODY}`;
    ctx.fillText(card.sub, cx + p, cy + cardH - (isPortrait ? 40 : 44));
    ctx.restore();
  });
}

function renderScene3Charts(
  ctx: CanvasRenderingContext2D,
  data: PreparedVideoData,
  pal: Palette,
  box: SceneBox,
): void {
  const { x, y, w, h, isPortrait, localProgress, fmtMoney } = box;

  ctx.fillStyle = pal.textPrimary;
  ctx.font = `800 ${isPortrait ? 30 : 29}px ${FONT_DISPLAY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('Proyeksi Kinerja & Kurva Arus Kas', x, y + 2);

  ctx.fillStyle = pal.textMuted;
  ctx.font = `500 ${isPortrait ? 18 : 17}px ${FONT_BODY}`;
  ctx.fillText(
    `Total Laba Bersih ${fmtMoney(data.totalNetProfitIdr, true)} · ROI ${formatPercent(data.roiPct, 1)}`,
    x,
    y + (isPortrait ? 42 : 40),
  );

  const areaTop = y + (isPortrait ? 90 : 82);
  const areaH = h - (isPortrait ? 90 : 82);
  const gap = 22;

  const chart1Box = isPortrait
    ? { x, y: areaTop, w, h: (areaH - gap) * 0.5 }
    : { x, y: areaTop, w: (w - gap) * 0.52, h: areaH };

  const chart2Box = isPortrait
    ? { x, y: areaTop + (areaH - gap) * 0.5 + gap, w, h: (areaH - gap) * 0.5 }
    : { x: x + (w - gap) * 0.52 + gap, y: areaTop, w: (w - gap) * 0.48, h: areaH };

  const barGrow = easeOutCubic(Math.min(1, localProgress / 0.58));
  const lineDraw = easeInOutCubic(Math.min(1, (localProgress - 0.08) / 0.62));

  drawBarChartCard(ctx, data, pal, chart1Box, barGrow, isPortrait, fmtMoney);
  drawCumulativeLineCard(ctx, data, pal, chart2Box, lineDraw, isPortrait, fmtMoney);
}

function drawBarChartCard(
  ctx: CanvasRenderingContext2D,
  data: PreparedVideoData,
  pal: Palette,
  box: { x: number; y: number; w: number; h: number },
  progress: number,
  isPortrait: boolean,
  fmtMoney: (v: number, compact?: boolean) => string,
): void {
  drawSurfaceCard(ctx, box.x, box.y, box.w, box.h, 22, pal.surface, pal.border, pal.shadow);

  const pad = 26;
  ctx.fillStyle = pal.textPrimary;
  ctx.font = `700 ${isPortrait ? 20 : 19}px ${FONT_DISPLAY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('Pendapatan vs Biaya Operasional', box.x + pad, box.y + pad);

  // Legend
  ctx.font = `500 14px ${FONT_BODY}`;
  ctx.fillStyle = pal.accentEmerald;
  drawRoundedRect(ctx, box.x + pad, box.y + pad + 32, 12, 12, 3);
  ctx.fill();
  ctx.fillStyle = pal.textSecondary;
  ctx.fillText('Pendapatan', box.x + pad + 18, box.y + pad + 30);

  ctx.fillStyle = pal.accentAmber;
  drawRoundedRect(ctx, box.x + pad + 124, box.y + pad + 32, 12, 12, 3);
  ctx.fill();
  ctx.fillStyle = pal.textSecondary;
  ctx.fillText('Biaya Ops', box.x + pad + 142, box.y + pad + 30);

  const labelColW = 74;
  const plotX = box.x + pad + labelColW;
  const plotY = box.y + pad + 70;
  const plotW = box.w - pad * 2 - labelColW;
  const plotH = box.h - pad * 2 - 102;

  const rows = data.operationalRows;
  if (rows.length === 0) {
    ctx.fillStyle = pal.textMuted;
    ctx.font = `500 16px ${FONT_BODY}`;
    ctx.textAlign = 'center';
    ctx.fillText('Belum ada data pendapatan & biaya', box.x + box.w / 2, box.y + box.h / 2);
    return;
  }

  const maxVal = Math.max(
    1,
    ...rows.map((r) => Math.max(r.revenueIdr, r.opexIdr, 0)),
  );

  // Horizontal grid lines + Y ticks
  ctx.strokeStyle = pal.gridLine;
  ctx.lineWidth = 1;
  ctx.font = `500 12px ${FONT_MONO}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= 3; i++) {
    const gy = plotY + (plotH * i) / 3;
    const tickVal = maxVal * (1 - i / 3);
    ctx.beginPath();
    ctx.moveTo(plotX, gy);
    ctx.lineTo(plotX + plotW, gy);
    ctx.stroke();

    ctx.fillStyle = pal.textMuted;
    ctx.fillText(fmtMoney(tickVal, true), plotX - 10, gy);
  }

  const n = rows.length;
  const groupW = plotW / n;
  const innerGroupW = Math.min(48, groupW * 0.72);
  const singleBarW = Math.max(4, (innerGroupW - 4) / 2);
  const labelStep = n > 14 ? 3 : n > 8 ? 2 : 1;

  rows.forEach((row, idx) => {
    const gx = plotX + idx * groupW + (groupW - innerGroupW) / 2;
    const revH = Math.max(2, (Math.max(0, row.revenueIdr) / maxVal) * plotH * progress);
    const opexH = Math.max(2, (Math.max(0, row.opexIdr) / maxVal) * plotH * progress);

    ctx.fillStyle = pal.accentEmerald;
    drawRoundedRect(ctx, gx, plotY + plotH - revH, singleBarW, revH, 4);
    ctx.fill();

    ctx.fillStyle = pal.accentAmber;
    drawRoundedRect(ctx, gx + singleBarW + 4, plotY + plotH - opexH, singleBarW, opexH, 4);
    ctx.fill();

    if (idx % labelStep === 0 || idx === n - 1) {
      ctx.fillStyle = pal.textMuted;
      ctx.font = `500 12px ${FONT_MONO}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(row.label, gx + innerGroupW / 2, plotY + plotH + 10);
    }
  });
}

function drawCumulativeLineCard(
  ctx: CanvasRenderingContext2D,
  data: PreparedVideoData,
  pal: Palette,
  box: { x: number; y: number; w: number; h: number },
  progress: number,
  isPortrait: boolean,
  fmtMoney: (v: number, compact?: boolean) => string,
): void {
  drawSurfaceCard(ctx, box.x, box.y, box.w, box.h, 22, pal.surface, pal.border, pal.shadow);

  const pad = 26;
  ctx.fillStyle = pal.textPrimary;
  ctx.font = `700 ${isPortrait ? 20 : 19}px ${FONT_DISPLAY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('Kurva Arus Kas Kumulatif', box.x + pad, box.y + pad);

  // Legend
  ctx.font = `500 14px ${FONT_BODY}`;
  ctx.fillStyle = pal.accentEmerald;
  drawRoundedRect(ctx, box.x + pad, box.y + pad + 32, 14, 4, 2);
  ctx.fill();
  ctx.fillStyle = pal.textSecondary;
  ctx.fillText('Kumulatif', box.x + pad + 20, box.y + pad + 26);

  ctx.fillStyle = pal.accentPurple;
  drawRoundedRect(ctx, box.x + pad + 106, box.y + pad + 32, 14, 4, 2);
  ctx.fill();
  ctx.fillStyle = pal.textSecondary;
  ctx.fillText('PV Kumulatif', box.x + pad + 126, box.y + pad + 26);

  const labelColW = 74;
  const plotX = box.x + pad + labelColW;
  const plotY = box.y + pad + 70;
  const plotW = box.w - pad * 2 - labelColW;
  const plotH = box.h - pad * 2 - 102;

  const rows = data.cumulativeRows;
  if (rows.length < 2) {
    return;
  }

  const vals = rows.flatMap((r) => [r.cumulativeCashFlowIdr, r.cumulativePvIdr, 0]);
  const minVal = Math.min(...vals);
  const maxVal = Math.max(...vals);
  const span = Math.max(1, maxVal - minVal);
  const toY = (v: number) => plotY + ((maxVal - v) / span) * plotH;
  const zeroY = toY(0);

  // Grid lines & Y-axis ticks
  ctx.strokeStyle = pal.gridLine;
  ctx.lineWidth = 1;
  ctx.font = `500 12px ${FONT_MONO}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  [maxVal, (maxVal + minVal) / 2, minVal].forEach((val, idx) => {
    const gy = plotY + (plotH * idx) / 2;
    ctx.beginPath();
    ctx.moveTo(plotX, gy);
    ctx.lineTo(plotX + plotW, gy);
    ctx.stroke();

    ctx.fillStyle = pal.textMuted;
    ctx.fillText(fmtMoney(val, true), plotX - 10, gy);
  });

  // Zero baseline
  ctx.save();
  ctx.setLineDash([6, 5]);
  ctx.strokeStyle = pal.textMuted;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(plotX, zeroY);
  ctx.lineTo(plotX + plotW, zeroY);
  ctx.stroke();
  ctx.restore();

  const points = rows.map((r, i) => ({
    x: plotX + (i / (rows.length - 1)) * plotW,
    y: toY(r.cumulativeCashFlowIdr),
    pvY: toY(r.cumulativePvIdr),
    label: r.label,
  }));

  ctx.save();
  ctx.beginPath();
  ctx.rect(plotX - 6, plotY - 12, (plotW + 12) * progress, plotH + 24);
  ctx.clip();

  // Area gradient fill under cumulative cash flow
  const areaGrad = ctx.createLinearGradient(0, plotY, 0, plotY + plotH);
  areaGrad.addColorStop(
    0,
    data.isFeasible ? 'rgba(16, 185, 129, 0.24)' : 'rgba(244, 63, 94, 0.20)',
  );
  areaGrad.addColorStop(1, 'rgba(16, 185, 129, 0.01)');

  ctx.beginPath();
  ctx.moveTo(points[0].x, zeroY);
  points.forEach((pt) => ctx.lineTo(pt.x, pt.y));
  ctx.lineTo(points[points.length - 1].x, zeroY);
  ctx.closePath();
  ctx.fillStyle = areaGrad;
  ctx.fill();

  // Cumulative PV dashed curve
  ctx.save();
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = pal.accentPurple;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  points.forEach((pt, idx) => {
    if (idx === 0) ctx.moveTo(pt.x, pt.pvY);
    else ctx.lineTo(pt.x, pt.pvY);
  });
  ctx.stroke();
  ctx.restore();

  // Cumulative Cash Flow main curve
  ctx.strokeStyle = pal.accentEmerald;
  ctx.lineWidth = 3.5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  points.forEach((pt, idx) => {
    if (idx === 0) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  });
  ctx.stroke();

  // Payback crossover highlight dot on zero line
  if (
    data.simplePaybackYears !== null &&
    data.durationYears > 0 &&
    data.simplePaybackYears <= data.durationYears
  ) {
    const pbX = plotX + (data.simplePaybackYears / data.durationYears) * plotW;
    ctx.fillStyle = pal.surface;
    ctx.beginPath();
    ctx.arc(pbX, zeroY, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = pal.accentAmber;
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  // Endpoint dots
  points.forEach((pt, idx) => {
    if (idx === 0 || idx === points.length - 1) {
      ctx.fillStyle = pal.accentEmerald;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  ctx.restore();

  // Payback badge top-right of chart
  ctx.fillStyle = pal.surfaceAlt;
  drawRoundedRect(ctx, box.x + box.w - pad - 155, box.y + pad - 2, 155, 28, 8);
  ctx.fill();
  ctx.fillStyle = pal.accentAmber;
  ctx.font = `700 12px ${FONT_MONO}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `BEP: ${data.simplePaybackLabel}`,
    box.x + box.w - pad - 77.5,
    box.y + pad + 12,
  );

  // X-axis labels
  const labelStep = rows.length > 14 ? 3 : rows.length > 8 ? 2 : 1;
  points.forEach((pt, idx) => {
    if (idx % labelStep === 0 || idx === points.length - 1) {
      ctx.fillStyle = pal.textMuted;
      ctx.font = `500 12px ${FONT_MONO}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(pt.label, pt.x, plotY + plotH + 10);
    }
  });
}

function renderScene4ScenariosSummary(
  ctx: CanvasRenderingContext2D,
  data: PreparedVideoData,
  pal: Palette,
  box: SceneBox,
): void {
  const { x, y, w, h, isPortrait, localProgress, fmtMoney } = box;

  ctx.fillStyle = pal.textPrimary;
  ctx.font = `800 ${isPortrait ? 30 : 29}px ${FONT_DISPLAY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('Ketahanan 3 Skenario & Rekomendasi', x, y + 2);

  ctx.fillStyle = pal.textMuted;
  ctx.font = `500 ${isPortrait ? 18 : 17}px ${FONT_BODY}`;
  ctx.fillText(
    `Margin EBITDA ${formatPercent(data.avgEbitdaMarginPct, 1)} · Margin Laba Bersih ${formatPercent(data.avgNetMarginPct, 1)} · ROI ${formatPercent(data.roiPct, 1)}`,
    x,
    y + (isPortrait ? 42 : 40),
  );

  const cardsTop = y + (isPortrait ? 94 : 84);
  const cols = isPortrait ? 1 : 3;
  const gap = isPortrait ? 16 : 20;
  const cardW = (w - gap * (cols - 1)) / cols;
  const cardH = isPortrait ? 182 : 254;
  const maxAbsNpv = Math.max(1, ...data.scenarios.map((s) => Math.abs(s.npvIdr)));
  const barAnim = easeOutCubic(Math.min(1, (localProgress - 0.16) / 0.45));

  data.scenarios.forEach((scen, idx) => {
    const anim = easeOutCubic((localProgress - idx * 0.08) / 0.34);
    const cx = isPortrait ? x : x + idx * (cardW + gap);
    const cy = isPortrait
      ? cardsTop + idx * (cardH + gap) + (1 - anim) * 16
      : cardsTop + (1 - anim) * 18;

    ctx.save();
    ctx.globalAlpha *= anim;
    drawSurfaceCard(
      ctx,
      cx,
      cy,
      cardW,
      cardH,
      22,
      scen.key === 'moderate' ? pal.surfaceAlt : pal.surface,
      scen.key === 'moderate' ? pal.accentBlue : pal.border,
      pal.shadow,
      scen.key === 'moderate' ? 2.5 : 1.5,
    );

    const p = 24;
    ctx.fillStyle = pal.textPrimary;
    ctx.font = `700 ${isPortrait ? 21 : 20}px ${FONT_DISPLAY}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(scen.label, cx + p, cy + p);

    ctx.textAlign = 'right';
    ctx.fillStyle = scen.feasible ? pal.accentEmerald : pal.accentCrimson;
    ctx.font = `800 ${isPortrait ? 16 : 15}px ${FONT_BODY}`;
    ctx.fillText(
      scen.feasible ? 'LAYAK' : 'TIDAK LAYAK',
      cx + cardW - p,
      cy + p + 3,
    );

    ctx.textAlign = 'left';
    ctx.fillStyle = pal.textMuted;
    ctx.font = `500 14px ${FONT_BODY}`;
    ctx.fillText('Net Present Value (NPV)', cx + p, cy + (isPortrait ? 64 : 74));

    ctx.fillStyle = scen.npvIdr >= 0 ? pal.accentEmerald : pal.accentCrimson;
    ctx.font = `800 ${isPortrait ? 30 : 29}px ${FONT_MONO}`;
    ctx.fillText(fmtMoney(scen.npvIdr, true), cx + p, cy + (isPortrait ? 86 : 98));

    // Relative NPV magnitude bar
    const magW = cardW - p * 2;
    const magY = cy + cardH - (isPortrait ? 58 : 74);
    ctx.fillStyle = pal.trackBg;
    drawRoundedRect(ctx, cx + p, magY, magW, 7, 3.5);
    ctx.fill();

    const fillW = Math.max(8, (Math.abs(scen.npvIdr) / maxAbsNpv) * magW * barAnim);
    ctx.fillStyle = scen.npvIdr >= 0 ? pal.accentEmerald : pal.accentCrimson;
    drawRoundedRect(ctx, cx + p, magY, fillW, 7, 3.5);
    ctx.fill();

    ctx.fillStyle = pal.textSecondary;
    ctx.font = `500 ${isPortrait ? 16 : 15}px ${FONT_MONO}`;
    const revStr = scen.revDeltaPct >= 0 ? `+${scen.revDeltaPct}%` : `${scen.revDeltaPct}%`;
    const opexStr = scen.opexDeltaPct >= 0 ? `+${scen.opexDeltaPct}%` : `${scen.opexDeltaPct}%`;
    ctx.fillText(
      `IRR ${scen.irrPct !== null ? formatPercent(scen.irrPct, 1) : '—'} · Rev ${revStr} · Ops ${opexStr}`,
      cx + p,
      cy + cardH - (isPortrait ? 36 : 44),
    );
    ctx.restore();
  });

  // Final Executive Recommendation Strip
  const footerAnim = easeOutCubic((localProgress - 0.24) / 0.34);
  const bannerY = cardsTop + (isPortrait ? 3 * (cardH + gap) + 14 : cardH + 22);
  const bannerH = Math.max(118, y + h - bannerY);

  ctx.save();
  ctx.globalAlpha *= footerAnim;
  drawSurfaceCard(ctx, x, bannerY, w, bannerH, 22, pal.surface, pal.border, pal.shadow);

  // Soft verdict tint band on left inside banner
  ctx.fillStyle = pal.verdictSoftBg;
  drawRoundedRect(ctx, x + 10, bannerY + 10, w - 20, bannerH - 20, 16);
  ctx.fill();

  drawStatusVectorIcon(
    ctx,
    x + 44,
    bannerY + 40,
    15,
    data.isFeasible,
    pal.verdictSolidBg,
    '#FFFFFF',
  );

  ctx.fillStyle = pal.verdictText;
  ctx.font = `800 ${isPortrait ? 20 : 19}px ${FONT_DISPLAY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    data.isFeasible
      ? 'REKOMENDASI AKHIR: PROYEK LAYAK DILANJUTKAN'
      : 'REKOMENDASI AKHIR: PERLU TINJAUAN & OPTIMASI ULANG',
    x + 70,
    bannerY + 40,
  );

  ctx.fillStyle = pal.textPrimary;
  ctx.font = `400 ${isPortrait ? 19 : 17}px ${FONT_BODY}`;
  ctx.textBaseline = 'top';
  const recLines = wrapCanvasText(ctx, data.conclusion, w - 72, isPortrait ? 5 : 3);
  recLines.forEach((line, idx) => {
    ctx.fillText(line, x + 32, bannerY + 68 + idx * (isPortrait ? 28 : 25));
  });
  ctx.restore();
}

export interface VideoCodecSelection {
  mimeType: string;
  extension: 'mp4' | 'webm';
}

export function detectSupportedVideoCodec(
  hasAudio = false,
): VideoCodecSelection | null {
  if (typeof MediaRecorder === 'undefined') return null;

  const candidates: Array<{ mimeType: string; extension: 'mp4' | 'webm' }> = hasAudio
    ? [
        { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extension: 'mp4' },
        { mimeType: 'video/mp4', extension: 'mp4' },
        { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' },
        { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm' },
        { mimeType: 'video/webm', extension: 'webm' },
      ]
    : [
        { mimeType: 'video/mp4;codecs=avc1.42E01E', extension: 'mp4' },
        { mimeType: 'video/mp4', extension: 'mp4' },
        { mimeType: 'video/webm;codecs=vp9', extension: 'webm' },
        { mimeType: 'video/webm;codecs=vp8', extension: 'webm' },
        { mimeType: 'video/webm', extension: 'webm' },
      ];

  for (const candidate of candidates) {
    if (
      typeof MediaRecorder.isTypeSupported !== 'function' ||
      MediaRecorder.isTypeSupported(candidate.mimeType)
    ) {
      return candidate;
    }
  }
  return null;
}

export interface RenderedVideoArtifact {
  blob: Blob;
  extension: 'mp4' | 'webm';
  mimeType: string;
  durationSec: number;
}

export async function renderAndRecordFsVideo(params: {
  state: ProjectState;
  result: FeasibilityResult;
  options: VideoRenderOptions;
  audioBuffers?: Array<AudioBuffer | null>;
  onProgress: (ratio: number, currentSec: number, totalSec: number) => void;
  abortSignal?: AbortSignal;
}): Promise<RenderedVideoArtifact> {
  const { state, result, options, audioBuffers, onProgress, abortSignal } = params;
  const hasAudio = Boolean(audioBuffers?.some((buf) => buf !== null));
  const codec = detectSupportedVideoCodec(hasAudio);
  if (!codec) {
    throw new Error(
      'Browser ini belum mendukung perekaman video (MediaRecorder). Gunakan Chrome, Edge, atau Safari terbaru.',
    );
  }

  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed with fallback fonts if font loading fails
    }
  }

  const { width, height } = getVideoDimensions(options.aspectRatio);
  const totalSec = getVideoDurationSec(
    options.durationPreset,
    options.sceneDurationsSec,
  );
  const scenes = getVideoScenes(totalSec, options.sceneDurationsSec);
  const data = prepareVideoData(state, result);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof canvas.captureStream !== 'function') {
    throw new Error('Browser tidak mendukung perekaman kanvas ke video.');
  }

  renderFsVideoFrame(ctx, data, state, options, 0);

  const videoStream = canvas.captureStream(30);
  let audioCtx: AudioContext | null = null;
  let combinedStream: MediaStream = videoStream;
  const scheduledSources: AudioBufferSourceNode[] = [];

  if (hasAudio && audioBuffers) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    audioCtx = new AudioCtx();
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }
    const dest = audioCtx.createMediaStreamDestination();
    combinedStream = new MediaStream([
      ...videoStream.getVideoTracks(),
      ...dest.stream.getAudioTracks(),
    ]);

    const audioStartBase = audioCtx.currentTime + 0.08;
    scenes.forEach((scene, idx) => {
      const buf = audioBuffers[idx];
      if (!buf || !audioCtx) return;
      const source = audioCtx.createBufferSource();
      source.buffer = buf;
      source.connect(dest);
      source.start(audioStartBase + scene.startSec + 0.15);
      scheduledSources.push(source);
    });
  }

  const recorder = new MediaRecorder(combinedStream, {
    mimeType: codec.mimeType,
    videoBitsPerSecond: 5_000_000,
    ...(hasAudio ? { audioBitsPerSecond: 128_000 } : {}),
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) {
      chunks.push(e.data);
    }
  };

  return new Promise<RenderedVideoArtifact>((resolve, reject) => {
    let rafId = 0;
    let settled = false;

    const cleanup = () => {
      if (rafId) cancelAnimationFrame(rafId);
      scheduledSources.forEach((src) => {
        try {
          src.stop();
          src.disconnect();
        } catch {
          // Ignore already stopped sources
        }
      });
      if (audioCtx) {
        void audioCtx.close().catch(() => undefined);
        audioCtx = null;
      }
      combinedStream.getTracks().forEach((track) => track.stop());
      abortSignal?.removeEventListener('abort', handleAbort);
    };

    const handleAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
      } catch {
        // Ignore stop errors on abort
      }
      reject(new DOMException('Pembuatan video dibatalkan.', 'AbortError'));
    };

    if (abortSignal?.aborted) {
      handleAbort();
      return;
    }
    abortSignal?.addEventListener('abort', handleAbort);

    recorder.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Terjadi gangguan saat merekam video di browser.'));
    };

    recorder.onstop = () => {
      if (settled) return;
      settled = true;
      cleanup();
      const blob = new Blob(chunks, { type: codec.mimeType });
      if (blob.size === 0) {
        reject(new Error('Hasil video kosong. Silakan coba lagi.'));
        return;
      }
      resolve({
        blob,
        extension: codec.extension,
        mimeType: codec.mimeType,
        durationSec: Math.round(totalSec * 10) / 10,
      });
    };

    recorder.start(250);
    const startMs = performance.now();

    const step = (nowMs: number) => {
      if (settled) return;
      const elapsedSec = (nowMs - startMs) / 1000;
      const clamped = Math.min(totalSec, elapsedSec);

      renderFsVideoFrame(ctx, data, state, options, clamped);
      onProgress(clamp01(clamped / totalSec), clamped, totalSec);

      if (elapsedSec >= totalSec) {
        window.setTimeout(() => {
          if (!settled && recorder.state !== 'inactive') {
            recorder.stop();
          }
        }, 150);
        return;
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
  });
}

export function buildVideoDownloadFilename(
  projectName: string,
  aspectRatio: VideoAspectRatio,
  extension: 'mp4' | 'webm',
): string {
  const safeName = (projectName.trim() || 'Studi_Kelayakan')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  const ratioTag = aspectRatio === '9:16' ? 'Vertical' : 'Landscape';
  return `Video_FS_${safeName || 'Proyek'}_${ratioTag}.${extension}`;
}
