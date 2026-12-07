import type { ITimeTable, ITimeTableDay } from '@etis-pwa/core';

export interface ScheduleExportOptions {
  timetable: ITimeTable;
  days: ITimeTableDay[];
  scopeLabel?: string;
  watermark: boolean;
  includeOnlineQrNote: boolean;
  isDark: boolean;
  isOled?: boolean;
  accentPrimary: string;
  accentSecondary: string;
}

export interface TopSubjectExportItem {
  name: string;
  current: number;
  max: number;
  percent: number;
}

export interface AnalyticsBentoExportOptions {
  terms: { num: number; avg: number }[];
  termWord: string;
  bestTermsText: string;
  bestAvg: number;
  worstTermsText: string;
  worstAvg: number;
  counts: {
    excellent: number;
    pass: number;
    good: number;
    satisfactory: number;
    debts: number;
  };
  watermark: boolean;
  isDark: boolean;
  isOled?: boolean;
  accentPrimary: string;
}

const FONT_FAMILY = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawTopRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 3,
): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let line = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
      if (lines.length === maxLines - 1) {
        const rest = words.slice(i).join(' ');
        let clipped = rest;
        while (clipped.length > 3 && ctx.measureText(`${clipped}…`).width > maxWidth) {
          clipped = clipped.slice(0, -1);
        }
        line = clipped === rest ? rest : `${clipped.trimEnd()}…`;
        break;
      }
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function computeSafeScale(width: number, height: number, desired = 2): number {
  const maxDim = 4096;
  const maxArea = 12_000_000;
  const byDim = Math.min(maxDim / width, maxDim / height);
  const byArea = Math.sqrt(maxArea / Math.max(1, width * height));
  return Math.max(1, Math.min(desired, byDim, byArea));
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (blob && blob.size > 0) {
          resolve(blob);
          return;
        }
        try {
          const dataUrl = canvas.toDataURL('image/png');
          const bin = atob(dataUrl.split(',')[1] || '');
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          resolve(new Blob([bytes], { type: 'image/png' }));
        } catch (err) {
          reject(err instanceof Error ? err : new Error('Не удалось сформировать PNG'));
        }
      }, 'image/png');
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Не удалось сформировать PNG'));
    }
  });
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6) return `rgba(88, 86, 214, ${alpha})`;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return `rgba(88, 86, 214, ${alpha})`;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const PAIR_TYPE_TEXT_COLORS: Record<string, string> = {
  lecture: '#007AFF',
  practice: '#34C759',
  lab: '#AF52DE',
  consultation: '#8E8E93',
  custom: '#FF9500',
  external: '#FF9500',
  other: '#8E8E93',
};

function toMinsSafe(hm?: string): number {
  if (!hm) return -1;
  const m = hm.match(/(\d{1,2}):(\d{2})/);
  if (!m) return -1;
  return Number.parseInt(m[1], 10) * 60 + Number.parseInt(m[2], 10);
}

function getExportWindowCount(prev: ITimeTableDay['pairs'][number], curr: ITimeTableDay['pairs'][number]): number {
  const prevEnd = toMinsSafe(prev.timeEnd) > 0 ? toMinsSafe(prev.timeEnd) : toMinsSafe(prev.timeStart) + 95;
  const currStart = toMinsSafe(curr.timeStart);
  if (prevEnd <= 0 || currStart <= 0) return 0;
  const gap = currStart - prevEnd;
  if (gap < 80) return 0;
  return Math.max(1, Math.round(gap / 105));
}

function getOnlinePlatformInfo(url: string): { name: string; color: string } {
  const u = url.toLowerCase();
  if (u.includes('zoom')) return { name: 'Zoom', color: '#2D8CFF' };
  if (u.includes('telemost')) return { name: 'Телемост', color: '#FF9500' };
  if (u.includes('teams')) return { name: 'Teams', color: '#5856D6' };
  if (u.includes('meet.google')) return { name: 'Meet', color: '#34C759' };
  return { name: 'Онлайн', color: '#AF52DE' };
}

function drawPinIcon(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(x + 7, y + 5.5, 4.5, Math.PI, 0, false);
  ctx.bezierCurveTo(x + 11.5, y + 9, x + 7, y + 13.5, x + 7, y + 13.5);
  ctx.bezierCurveTo(x + 7, y + 13.5, x + 2.5, y + 9, x + 2.5, y + 5.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x + 7, y + 5.5, 1.6, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawGlobeIcon(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(x + 7, y + 7, 5.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(x + 7, y + 7, 2.5, 5.5, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + 1.8, y + 7);
  ctx.lineTo(x + 12.2, y + 7);
  ctx.stroke();
  ctx.restore();
}

function drawUserIcon(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(x + 7, y + 4.3, 2.7, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x + 7, y + 13.2, 4.8, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();
  ctx.restore();
}

function drawHourglassIcon(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(x + 2, y + 1.5);
  ctx.lineTo(x + 10, y + 1.5);
  ctx.lineTo(x + 6, y + 6.5);
  ctx.lineTo(x + 10, y + 11.5);
  ctx.lineTo(x + 2, y + 11.5);
  ctx.lineTo(x + 6, y + 6.5);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function drawCoffeeIcon(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect?.(x + 2, y + 4, 8, 7.5, [0, 0, 3, 3]);
  if (!ctx.roundRect) {
    ctx.rect(x + 2, y + 4, 8, 7.5);
  }
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x + 10.5, y + 7.2, 2.1, -Math.PI / 2, Math.PI / 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + 1.5, y + 12.5);
  ctx.lineTo(x + 11, y + 12.5);
  ctx.stroke();
  ctx.restore();
}

function formatMergedExportDates(firstLabel: string, lastLabel: string): string {
  const f = firstLabel.trim();
  const l = lastLabel.trim();
  if (!f || !l || f === l) return f || l;
  const fm = f.match(/^(\d{1,2})\s+([а-яёА-ЯЁ]+)$/i);
  const lm = l.match(/^(\d{1,2})\s+([а-яёА-ЯЁ]+)$/i);
  if (fm && lm && fm[2].toLowerCase() === lm[2].toLowerCase()) {
    return `${fm[1]}–${lm[1]} ${fm[2]}`;
  }
  return `${f} – ${l}`;
}

interface ExportDayGroup {
  day: ITimeTableDay;
  daysCount: number;
}

function mergeConsecutiveExportDaysOff(rawDays: ITimeTableDay[]): ExportDayGroup[] {
  const result: ExportDayGroup[] = [];
  for (const day of rawDays) {
    const isOff = day.pairs.length === 0;
    const prev = result[result.length - 1];
    if (isOff && prev && prev.day.pairs.length === 0) {
      const firstWeekday = prev.day.weekday.split('–')[0];
      const firstDate = prev.day.dateLabel.includes('–')
        ? prev.day.dateLabel.split('–')[0].trim()
        : prev.day.dateLabel;
      const firstFullDate = /^\d{1,2}$/.test(firstDate)
        ? `${firstDate} ${(prev.day.dateLabel.match(/[а-яёА-ЯЁ]+/)?.[0] ?? '')}`.trim()
        : firstDate;
      prev.day = {
        ...prev.day,
        weekday: `${firstWeekday}–${day.weekday}`,
        dateLabel: formatMergedExportDates(firstFullDate, day.dateLabel),
      };
      prev.daysCount += 1;
    } else {
      result.push({ day, daysCount: 1 });
    }
  }
  return result;
}

/**
 * Генерирует PNG-карточку расписания (дня или недели) 1-в-1 с реальным интерфейсом ЕТИС EVOLVED.
 */
export async function renderScheduleToPngBlob(options: ScheduleExportOptions): Promise<Blob> {
  const { timetable, days, scopeLabel, watermark, isDark, isOled, accentPrimary } = options;

  const width = 760;
  const pad = 28;
  const cardW = width - pad * 2;
  const leftColW = 62;
  const rightX = pad + 18 + leftColW + 14;
  const rightMaxW = pad + cardW - 22 - rightX;

  const rawActiveDays = days.length > 0 ? days : timetable.days;
  const activeDayGroups =
    rawActiveDays.length > 1
      ? mergeConsecutiveExportDaysOff(rawActiveDays)
      : rawActiveDays.map((day) => ({ day, daysCount: 1 }));

  // Измерительный контекст для точного подсчёта высот
  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) throw new Error('Canvas 2D недоступен');

  interface MetaChip {
    kind: 'aud' | 'online' | 'teacher';
    text: string;
    color?: string;
    bold?: boolean;
  }

  interface MeasuredPairLayout {
    subjLines: string[];
    metaChips: MetaChip[];
    rowH: number;
    seqNum: number;
    windowCountBefore: number;
  }

  interface MeasuredDayLayout {
    day: ITimeTableDay;
    daysCount: number;
    pairs: MeasuredPairLayout[];
    cardH: number;
  }

  const dayLayouts: MeasuredDayLayout[] = [];
  const dayHeaderH = 52;
  const windowRowH = 44;

  for (const group of activeDayGroups) {
    const { day, daysCount } = group;
    if (day.pairs.length === 0) {
      dayLayouts.push({ day, daysCount, pairs: [], cardH: dayHeaderH + 70 });
      continue;
    }

    let seq = 0;
    const measuredPairs: MeasuredPairLayout[] = [];
    let bodyH = 10;

    for (let i = 0; i < day.pairs.length; i += 1) {
      const pair = day.pairs[i];
      const prevPair = i > 0 ? day.pairs[i - 1] : null;
      const windowCountBefore = prevPair ? getExportWindowCount(prevPair, pair) : 0;
      const isConsOrExt = pair.type === 'consultation' || pair.type === 'external';
      const seqNum = isConsOrExt ? 0 : ++seq;

      mctx.font = `400 16.5px ${FONT_FAMILY}`;
      const subjLines = wrapTextLines(mctx, pair.subject || 'Без названия', rightMaxW, 3);

      const metaChips: MetaChip[] = [];
      if (pair.audience) {
        metaChips.push({
          kind: 'aud',
          text: `${pair.audience}${pair.building ? `/${pair.building}` : ''}`,
        });
      }
      if (pair.onlineLink) {
        const pf = getOnlinePlatformInfo(pair.onlineLink);
        metaChips.push({ kind: 'online', text: pf.name, color: pf.color, bold: true });
      }
      if (pair.teacher) {
        metaChips.push({ kind: 'teacher', text: pair.teacher });
      }

      const textH = subjLines.length * 22 + (metaChips.length > 0 ? 10 + 18 : 0);
      const rowH = Math.max(76, textH + 28);
      measuredPairs.push({ subjLines, metaChips, rowH, seqNum, windowCountBefore });
      bodyH += rowH + (windowCountBefore > 0 ? windowRowH : 0);
    }

    dayLayouts.push({ day, daysCount, pairs: measuredPairs, cardH: dayHeaderH + bodyH + 6 });
  }

  const titleH = 40;
  const footerH = watermark ? 34 : 0;
  const totalHeight =
    pad +
    titleH +
    14 +
    dayLayouts.reduce((acc, dl) => acc + dl.cardH + 16, 0) -
    (dayLayouts.length > 0 ? 16 : 0) +
    footerH +
    pad;

  const scale = computeSafeScale(width, totalHeight, 2);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(totalHeight * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D недоступен');
  ctx.scale(scale, scale);

  const bg = isDark ? (isOled ? '#000000' : '#0E0E11') : '#F2F2F7';
  const cardBg = isDark ? (isOled ? '#121215' : '#161619') : '#FFFFFF';
  const textPrimary = isDark ? '#F3F5F8' : '#1D1D1F';
  const textSecondary = isDark ? '#8E8E93' : '#71717A';
  const divider = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';
  const accentSoft = hexToRgba(accentPrimary, isDark ? 0.2 : 0.12);

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, totalHeight);

  // Заголовок (компактный, без баннера)
  const headingText =
    scopeLabel && rawActiveDays.length === 1
      ? `${rawActiveDays[0].weekday} · ${rawActiveDays[0].dateLabel}`
      : `Расписание · ${timetable.dateRange || `${timetable.week} неделя`}`;
  ctx.fillStyle = textPrimary;
  ctx.font = `700 20px ${FONT_FAMILY}`;
  const headW = ctx.measureText(headingText).width;
  ctx.fillText(headingText, (width - headW) / 2, pad + 24);

  let y = pad + titleH + 14;

  for (const layout of dayLayouts) {
    const { day, daysCount, pairs, cardH } = layout;

    // Карточка дня (единый фон + мягкая тень, без отдельной серой шапки — 1-в-1 с реальным UI!)
    ctx.save();
    ctx.shadowColor = isDark ? 'rgba(0,0,0,0.4)' : 'rgba(15, 23, 42, 0.05)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 4;
    drawRoundedRect(ctx, pad, y, cardW, cardH, 22);
    ctx.fillStyle = cardBg;
    ctx.fill();
    ctx.restore();

    // Заголовок дня и дата
    ctx.fillStyle = textPrimary;
    ctx.font = `700 17px ${FONT_FAMILY}`;
    ctx.fillText(day.weekday, pad + 22, y + 32);

    ctx.fillStyle = textSecondary;
    ctx.font = `400 14.5px ${FONT_FAMILY}`;
    const dateW = ctx.measureText(day.dateLabel).width;
    ctx.fillText(day.dateLabel, pad + cardW - 22 - dateW, y + 32);

    // Разделитель под шапкой
    ctx.fillStyle = divider;
    ctx.fillRect(pad, y + dayHeaderH, cardW, 1);

    let rowY = y + dayHeaderH + 4;
    if (pairs.length === 0) {
      // Выходной / Выходные (1-в-1 с реальным UI: ВЫХ / 0 пар / 00:00 + зелёная капсула с чашкой)
      const tagX = pad + 18 + leftColW / 2;
      const offMidY = rowY + 32;
      ctx.save();
      ctx.textBaseline = 'middle';

      ctx.fillStyle = '#34C759';
      ctx.font = `800 10.5px ${FONT_FAMILY}`;
      const wOff = ctx.measureText('ВЫХ').width;
      ctx.fillText('ВЫХ', tagX - wOff / 2, offMidY - 14.5);

      ctx.fillStyle = textPrimary;
      ctx.font = `400 12.5px ${FONT_FAMILY}`;
      const wZero = ctx.measureText('0 пар').width;
      ctx.fillText('0 пар', tagX - wZero / 2, offMidY + 0.5);

      ctx.fillStyle = textSecondary;
      ctx.font = `400 12px ${FONT_FAMILY}`;
      const wTime = ctx.measureText('00:00').width;
      ctx.fillText('00:00', tagX - wTime / 2, offMidY + 15);
      ctx.restore();

      const offLabel = daysCount > 1 ? 'Выходные' : 'Выходной';
      ctx.font = `600 14.5px ${FONT_FAMILY}`;
      const pillW = ctx.measureText(offLabel).width + 48;
      drawRoundedRect(ctx, rightX, offMidY - 17, pillW, 34, 17);
      ctx.fillStyle = isDark ? 'rgba(52, 199, 89, 0.16)' : 'rgba(52, 199, 89, 0.13)';
      ctx.fill();
      drawCoffeeIcon(ctx, rightX + 14, offMidY - 7, '#34C759');
      ctx.fillStyle = '#34C759';
      ctx.fillText(offLabel, rightX + 34, offMidY + 5);
    } else {
      pairs.forEach((pl, idx) => {
        const pair = day.pairs[idx];

        // Капсула «Окно: N пары» перед парой (как в реальном интерфейсе)
        if (pl.windowCountBefore > 0) {
          const wText = `Окно: ${pl.windowCountBefore} ${pl.windowCountBefore === 1 ? 'пара' : 'пары'}`;
          ctx.font = `600 13px ${FONT_FAMILY}`;
          const pillW = ctx.measureText(wText).width + 40;
          const pillY = rowY + 8;
          drawRoundedRect(ctx, rightX, pillY, pillW, 28, 14);
          ctx.fillStyle = accentSoft;
          ctx.fill();
          drawHourglassIcon(ctx, rightX + 12, pillY + 7.5, accentPrimary);
          ctx.fillStyle = accentPrimary;
          ctx.fillText(wText, rightX + 29, pillY + 18.5);
          rowY += windowRowH;
          ctx.fillStyle = divider;
          ctx.fillRect(rightX, rowY, pad + cardW - 22 - rightX, 1);
        }

        const rowMidY = rowY + pl.rowH / 2;
        const leftCenterX = pad + 18 + leftColW / 2;

        // Левая колонка: точные отступы 1-в-1 с .pair-left (line-height: 1.26)
        const typeColor = PAIR_TYPE_TEXT_COLORS[pair.type] ?? accentPrimary;
        const shortType = (pair.shortType || 'ПАРА').toUpperCase();
        ctx.save();
        ctx.textBaseline = 'middle';

        if (pl.seqNum > 0) {
          ctx.fillStyle = typeColor;
          ctx.font = `800 10.5px ${FONT_FAMILY}`;
          ctx.fillText(shortType, leftCenterX - ctx.measureText(shortType).width / 2, rowMidY - 14.5);

          const posTxt = `${pl.seqNum} пара`;
          ctx.fillStyle = textPrimary;
          ctx.font = `400 12.5px ${FONT_FAMILY}`;
          ctx.fillText(posTxt, leftCenterX - ctx.measureText(posTxt).width / 2, rowMidY + 0.5);

          const timeTxt = pair.timeStart || '';
          ctx.fillStyle = textSecondary;
          ctx.font = `400 12px ${FONT_FAMILY}`;
          ctx.fillText(timeTxt, leftCenterX - ctx.measureText(timeTxt).width / 2, rowMidY + 15);
        } else if (pair.timeEnd) {
          ctx.fillStyle = typeColor;
          ctx.font = `800 10.5px ${FONT_FAMILY}`;
          ctx.fillText(shortType, leftCenterX - ctx.measureText(shortType).width / 2, rowMidY - 14.5);

          const startTxt = pair.timeStart || '';
          ctx.fillStyle = textSecondary;
          ctx.font = `400 12px ${FONT_FAMILY}`;
          ctx.fillText(startTxt, leftCenterX - ctx.measureText(startTxt).width / 2, rowMidY + 0.5);
          ctx.fillText(pair.timeEnd, leftCenterX - ctx.measureText(pair.timeEnd).width / 2, rowMidY + 15);
        } else {
          ctx.fillStyle = typeColor;
          ctx.font = `800 10.5px ${FONT_FAMILY}`;
          ctx.fillText(shortType, leftCenterX - ctx.measureText(shortType).width / 2, rowMidY - 7.5);

          const startTxt = pair.timeStart || '';
          ctx.fillStyle = textSecondary;
          ctx.font = `400 12px ${FONT_FAMILY}`;
          ctx.fillText(startTxt, leftCenterX - ctx.measureText(startTxt).width / 2, rowMidY + 8);
        }
        ctx.restore();

        // Правая колонка: предмет (обычный вес 400 как в реальном UI) + метаданные с иконками
        const contentH =
          pl.subjLines.length * 22 + (pl.metaChips.length > 0 ? 10 + 18 : 0);
        let textY = rowY + (pl.rowH - contentH) / 2 + 16;

        ctx.fillStyle = textPrimary;
        ctx.font = `400 16.5px ${FONT_FAMILY}`;
        pl.subjLines.forEach((ln) => {
          ctx.fillText(ln, rightX, textY);
          textY += 22;
        });

        if (pl.metaChips.length > 0) {
          const metaY = textY + 4;
          let cx = rightX;
          const maxRight = pad + cardW - 22;
          for (const chip of pl.metaChips) {
            const chipColor = chip.color ?? textSecondary;
            ctx.font = `${chip.bold ? 600 : 400} 14px ${FONT_FAMILY}`;
            const labelW = ctx.measureText(chip.text).width;
            const totalChipW = 19 + labelW;
            if (cx > rightX && cx + totalChipW > maxRight) break;
            if (chip.kind === 'aud') drawPinIcon(ctx, cx, metaY - 12, chipColor);
            else if (chip.kind === 'online') drawGlobeIcon(ctx, cx, metaY - 12, chipColor);
            else drawUserIcon(ctx, cx, metaY - 12, chipColor);
            ctx.fillStyle = chipColor;
            ctx.fillText(chip.text, cx + 19, metaY);
            cx += totalChipW + 18;
          }
        }

        rowY += pl.rowH;
        if (idx < pairs.length - 1) {
          ctx.fillStyle = divider;
          ctx.fillRect(rightX, rowY, pad + cardW - 22 - rightX, 1);
        }
      });
    }

    y += cardH + 16;
  }

  if (watermark) {
    ctx.fillStyle = isDark ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.28)';
    ctx.font = `700 13px ${FONT_FAMILY}`;
    const wm = 'etisevolved.ru';
    const wmW = ctx.measureText(wm).width;
    ctx.fillText(wm, width - pad - wmW, totalHeight - pad + 4);
  }

  return canvasToPngBlob(canvas);
}

/**
 * Генерирует PNG-карточку «Топ предметов» 1-в-1 с ЕТИС REBORN.
 */
export async function renderTopSubjectsToPngBlob(options: {
  items: TopSubjectExportItem[];
  title: string;
  watermark: boolean;
  isDark: boolean;
  isOled?: boolean;
}): Promise<Blob> {
  const { items, title, watermark, isDark, isOled } = options;
  const width = 760;
  const pad = 28;
  const cardW = width - pad * 2;
  const itemH = 74;
  const gap = 10;
  const headerH = 44;
  const footerH = watermark ? 30 : 0;
  const height =
    pad + headerH + items.length * itemH + Math.max(0, items.length - 1) * gap + footerH + pad;

  const scale = computeSafeScale(width, height, 2);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D недоступен');
  ctx.scale(scale, scale);

  const bg = isDark ? (isOled ? '#000000' : '#141416') : '#F2F2F6';
  const cardBg = isDark ? (isOled ? '#121316' : '#1E1F23') : '#FFFFFF';
  const circleBg = isDark ? '#25272C' : '#EFEFF4';
  const textPrimary = isDark ? '#F3F5F8' : '#1C1C1E';
  const textSecondary = isDark ? '#8E949B' : '#71717A';

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = textPrimary;
  ctx.font = `800 20px ${FONT_FAMILY}`;
  ctx.fillText(title, pad + 4, pad + 26);

  let y = pad + headerH;
  items.forEach((item, idx) => {
    drawRoundedRect(ctx, pad, y, cardW, itemH, 18);
    ctx.fillStyle = cardBg;
    ctx.fill();

    // Номер в кружке
    const cx = pad + 34;
    const cy = y + itemH / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 20, 0, Math.PI * 2);
    if (idx === 0) {
      const g = ctx.createLinearGradient(cx - 20, cy - 20, cx + 20, cy + 20);
      g.addColorStop(0, '#FFD700');
      g.addColorStop(1, '#FDB931');
      ctx.fillStyle = g;
    } else if (idx === 1) {
      const g = ctx.createLinearGradient(cx - 20, cy - 20, cx + 20, cy + 20);
      g.addColorStop(0, '#E0E0E0');
      g.addColorStop(1, '#BDBDBD');
      ctx.fillStyle = g;
    } else if (idx === 2) {
      const g = ctx.createLinearGradient(cx - 20, cy - 20, cx + 20, cy + 20);
      g.addColorStop(0, '#FFB870');
      g.addColorStop(1, '#CD7F32');
      ctx.fillStyle = g;
    } else {
      ctx.fillStyle = circleBg;
    }
    ctx.fill();

    ctx.fillStyle = idx < 3 ? '#FFFFFF' : textPrimary;
    ctx.font = `800 16px ${FONT_FAMILY}`;
    const numStr = String(idx + 1);
    ctx.fillText(numStr, cx - ctx.measureText(numStr).width / 2, cy + 6);

    // Процентная капсула справа
    const pillW = 68;
    const pillH = 34;
    const pillX = pad + cardW - 18 - pillW;
    const pillY = cy - pillH / 2;
    const pillBg =
      item.percent < 41
        ? '#FF3B30'
        : item.percent < 61
          ? '#FFCC00'
          : item.percent < 81
            ? '#8BC34A'
            : '#34C759';
    const pillFg = item.percent >= 41 && item.percent < 61 ? '#111111' : '#FFFFFF';
    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 17);
    ctx.fillStyle = pillBg;
    ctx.fill();

    const pctStr = `${item.percent}%`;
    ctx.fillStyle = pillFg;
    ctx.font = `800 14.5px ${FONT_FAMILY}`;
    ctx.fillText(pctStr, pillX + (pillW - ctx.measureText(pctStr).width) / 2, cy + 5);

    // Название и мета
    const textX = pad + 68;
    const maxW = pillX - textX - 16;
    ctx.fillStyle = textPrimary;
    ctx.font = `700 15px ${FONT_FAMILY}`;
    const titleLines = wrapTextLines(ctx, item.name, maxW, 1);
    ctx.fillText(titleLines[0] || item.name, textX, cy - 4);

    ctx.fillStyle = textSecondary;
    ctx.font = `500 13px ${FONT_FAMILY}`;
    ctx.fillText(`Набрано: ${item.current} из ${item.max}`, textX, cy + 17);

    y += itemH + gap;
  });

  if (watermark) {
    ctx.fillStyle = isDark ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.28)';
    ctx.font = `700 13px ${FONT_FAMILY}`;
    const wm = 'etisevolved.ru';
    ctx.fillText(wm, width - pad - ctx.measureText(wm).width, height - pad + 4);
  }

  return canvasToPngBlob(canvas);
}

/**
 * Генерирует PNG-карточку «Аналитика успеваемости» 1-в-1 с бенто-карточкой ЕТИС REBORN.
 */
export async function renderAnalyticsToPngBlob(
  options: AnalyticsBentoExportOptions,
): Promise<Blob> {
  const {
    terms,
    termWord,
    bestTermsText,
    bestAvg,
    worstTermsText,
    worstAvg,
    counts,
    watermark,
    isDark,
    isOled,
    accentPrimary,
  } = options;

  const width = 760;
  const pad = 28;
  const bentoW = width - pad * 2;
  const height = watermark ? 560 : 532;
  const scale = computeSafeScale(width, height, 2);

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D недоступен');
  ctx.scale(scale, scale);

  const bg = isDark ? (isOled ? '#000000' : '#141416') : '#F2F2F6';
  const bentoBg = isDark ? (isOled ? '#121316' : '#1C1D21') : '#FFFFFF';
  const tileBg = isDark ? (isOled ? '#1B1C21' : '#26282E') : '#F3F4F7';
  const textPrimary = isDark ? '#F3F5F8' : '#1C1C1E';
  const textSecondary = isDark ? '#8E949B' : '#71717A';
  const divider = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)';

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Внешняя бенто-карточка
  const bentoH = height - pad * 2 - (watermark ? 26 : 0);
  drawRoundedRect(ctx, pad, pad, bentoW, bentoH, 22);
  ctx.fillStyle = bentoBg;
  ctx.fill();
  ctx.strokeStyle = divider;
  ctx.lineWidth = 1;
  ctx.stroke();

  const innerX = pad + 16;
  const innerW = bentoW - 32;

  // 1. Блок графика: ДИНАМИКА СРЕДНЕГО БАЛЛА
  const chartBoxY = pad + 16;
  const chartBoxH = 240;
  drawRoundedRect(ctx, innerX, chartBoxY, innerW, chartBoxH, 16);
  ctx.fillStyle = tileBg;
  ctx.fill();

  ctx.fillStyle = textSecondary;
  ctx.font = `800 12px ${FONT_FAMILY}`;
  ctx.fillText('ДИНАМИКА СРЕДНЕГО БАЛЛА', innerX + 18, chartBoxY + 26);

  const plotX = innerX + 42;
  const plotY = chartBoxY + 46;
  const plotW = innerW - 64;
  const plotH = 148;

  // Сетка 2..5
  [2, 3, 4, 5].forEach((lvl) => {
    const gy = plotY + plotH - ((lvl - 2) / 3) * plotH;
    ctx.strokeStyle = divider;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plotX, gy);
    ctx.lineTo(plotX + plotW, gy);
    ctx.stroke();

    ctx.fillStyle = textSecondary;
    ctx.font = `700 11.5px ${FONT_FAMILY}`;
    ctx.fillText(String(lvl), plotX - 20, gy + 4);
  });

  if (terms.length > 0) {
    const pts = terms.map((t, i) => ({
      x: plotX + (terms.length === 1 ? plotW / 2 : (i * plotW) / (terms.length - 1)),
      y: plotY + plotH - ((Math.max(2, Math.min(5, t.avg)) - 2) / 3) * plotH,
      label: String(t.num),
    }));

    // Градиентная заливка под сглаженной кривой
    if (pts.length > 1) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[Math.max(0, i - 1)];
        const p1 = pts[i];
        const p2 = pts[i + 1];
        const p3 = pts[Math.min(pts.length - 1, i + 2)];
        const cp1x = p1.x + (p2.x - p0.x) / 6;
        const cp1y = p1.y + (p2.y - p0.y) / 6;
        const cp2x = p2.x - (p3.x - p1.x) / 6;
        const cp2y = p2.y - (p3.y - p1.y) / 6;
        ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
      }
      ctx.lineTo(pts[pts.length - 1].x, plotY + plotH);
      ctx.lineTo(pts[0].x, plotY + plotH);
      ctx.closePath();

      const areaGrad = ctx.createLinearGradient(0, plotY, 0, plotY + plotH);
      areaGrad.addColorStop(0, hexToRgba(accentPrimary, 0.32));
      areaGrad.addColorStop(1, hexToRgba(accentPrimary, 0.02));
      ctx.fillStyle = areaGrad;
      ctx.fill();

      // Кривая
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[Math.max(0, i - 1)];
        const p1 = pts[i];
        const p2 = pts[i + 1];
        const p3 = pts[Math.min(pts.length - 1, i + 2)];
        const cp1x = p1.x + (p2.x - p0.x) / 6;
        const cp1y = p1.y + (p2.y - p0.y) / 6;
        const cp2x = p2.x - (p3.x - p1.x) / 6;
        const cp2y = p2.y - (p3.y - p1.y) / 6;
        ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
      }
      ctx.strokeStyle = accentPrimary;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();
    }

    // Точки и подписи оси X
    pts.forEach((pt) => {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = accentPrimary;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();

      ctx.fillStyle = textSecondary;
      ctx.font = `700 11.5px ${FONT_FAMILY}`;
      ctx.fillText(pt.label, pt.x - ctx.measureText(pt.label).width / 2, plotY + plotH + 22);
    });
  }

  // 2. Лучший и Худший семестр
  const row2Y = chartBoxY + chartBoxH + 12;
  const halfW = (innerW - 12) / 2;
  const row2H = 82;

  const drawTermBox = (
    bx: number,
    title: string,
    termStr: string,
    gpaVal: number,
    pillColor: string,
  ) => {
    drawRoundedRect(ctx, bx, row2Y, halfW, row2H, 16);
    ctx.fillStyle = tileBg;
    ctx.fill();

    ctx.fillStyle = textSecondary;
    ctx.font = `800 11.5px ${FONT_FAMILY}`;
    ctx.fillText(title.toUpperCase(), bx + 18, row2Y + 26);

    ctx.fillStyle = textPrimary;
    ctx.font = `800 22px ${FONT_FAMILY}`;
    ctx.fillText(termStr || '—', bx + 18, row2Y + 62);

    const pillTxt = gpaVal.toFixed(1);
    const pw = 52;
    const ph = 28;
    const px = bx + halfW - 18 - pw;
    const py = row2Y + 40;
    drawRoundedRect(ctx, px, py, pw, ph, 14);
    ctx.fillStyle = pillColor;
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 13.5px ${FONT_FAMILY}`;
    ctx.fillText(pillTxt, px + (pw - ctx.measureText(pillTxt).width) / 2, py + 19);
  };

  drawTermBox(innerX, `ЛУЧШИЙ ${termWord}`, bestTermsText, bestAvg, '#34C759');
  drawTermBox(innerX + halfW + 12, `ХУДШИЙ ${termWord}`, worstTermsText, worstAvg, '#FF3B30');

  // 3. Всего оценок (5 плиток)
  const row3Y = row2Y + row2H + 12;
  const row3H = bentoH - (row3Y - pad) - 16;
  drawRoundedRect(ctx, innerX, row3Y, innerW, row3H, 16);
  ctx.fillStyle = tileBg;
  ctx.fill();

  ctx.fillStyle = textSecondary;
  ctx.font = `800 11.5px ${FONT_FAMILY}`;
  ctx.fillText('ВСЕГО ОЦЕНОК', innerX + 18, row3Y + 26);

  const pills = [
    { count: counts.excellent, label: 'ОТЛИЧНО', bg: 'rgba(52,199,89,0.12)', bd: 'rgba(52,199,89,0.28)', fg: '#34C759' },
    { count: counts.pass, label: 'ЗАЧЕТ', bg: 'rgba(0,191,165,0.12)', bd: 'rgba(0,191,165,0.28)', fg: '#00BFA5' },
    { count: counts.good, label: 'ХОРОШО', bg: 'rgba(0,122,255,0.12)', bd: 'rgba(0,122,255,0.28)', fg: '#007AFF' },
    { count: counts.satisfactory, label: 'УДОВЛ.', bg: 'rgba(255,149,0,0.12)', bd: 'rgba(255,149,0,0.28)', fg: '#FF9500' },
    { count: counts.debts, label: 'ДОЛГИ', bg: 'rgba(255,59,48,0.12)', bd: 'rgba(255,59,48,0.28)', fg: '#FF3B30' },
  ].filter((p) => p.count > 0);

  if (pills.length > 0) {
    const pGap = 10;
    const pW = (innerW - 36 - pGap * (pills.length - 1)) / pills.length;
    const pH = 66;
    const pY = row3Y + 38;
    pills.forEach((p, idx) => {
      const px = innerX + 18 + idx * (pW + pGap);
      drawRoundedRect(ctx, px, pY, pW, pH, 12);
      ctx.fillStyle = p.bg;
      ctx.fill();
      ctx.strokeStyle = p.bd;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = p.fg;
      ctx.font = `800 22px ${FONT_FAMILY}`;
      ctx.fillText(String(p.count), px + 14, pY + 34);
      ctx.font = `700 10.5px ${FONT_FAMILY}`;
      ctx.fillText(p.label, px + 14, pY + 54);
    });
  }

  if (watermark) {
    ctx.fillStyle = isDark ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.28)';
    ctx.font = `700 13px ${FONT_FAMILY}`;
    const wm = 'etisevolved.ru';
    ctx.fillText(wm, width - pad - ctx.measureText(wm).width, height - pad + 4);
  }

  return canvasToPngBlob(canvas);
}

/**
 * Рисует мини-иконку рупора (объявления) или пользователя (сообщения) в цвете акцента.
 */
function drawMessageHeaderIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  isAnnounce: boolean,
  color: string,
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.75;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (isAnnounce) {
    // Рупор (Megaphone) 18×18
    ctx.beginPath();
    ctx.moveTo(x + 2.5, y + 7.5);
    ctx.lineTo(x + 7, y + 7.5);
    ctx.lineTo(x + 14.5, y + 3.5);
    ctx.lineTo(x + 14.5, y + 14.5);
    ctx.lineTo(x + 7, y + 10.5);
    ctx.lineTo(x + 2.5, y + 10.5);
    ctx.closePath();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x + 5.5, y + 10.5);
    ctx.lineTo(x + 6.8, y + 15);
    ctx.stroke();
  } else {
    // Пользователь (User) 18×18
    ctx.beginPath();
    ctx.arc(x + 9, y + 5.5, 3.2, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x + 9, y + 15.8, 5.8, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Рисует мини-иконку скрепки для вложения.
 */
function drawPaperclipIcon(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x + 10.5, y + 4.5);
  ctx.lineTo(x + 5.2, y + 9.8);
  ctx.arc(x + 6.6, y + 11.2, 2, Math.PI * 0.75, Math.PI * 1.75, true);
  ctx.lineTo(x + 12.2, y + 5.6);
  ctx.arc(x + 10.2, y + 3.6, 2.8, Math.PI * 1.75, Math.PI * 0.75, true);
  ctx.lineTo(x + 4.4, y + 9.4);
  ctx.stroke();
  ctx.restore();
}

/**
 * Генерирует PNG-карточку объявления или сообщения 1-в-1 с реальной `.announce-card`.
 */
export async function renderMessageToPngBlob(options: {
  author: string;
  date: string;
  title?: string;
  body: string;
  isAnnounce?: boolean;
  attachments?: Array<{ name: string }>;
  watermark: boolean;
  isDark: boolean;
  isOled?: boolean;
  accentPrimary: string;
}): Promise<Blob> {
  const {
    author,
    date,
    title,
    body,
    isAnnounce = true,
    attachments = [],
    watermark,
    isDark,
    isOled,
    accentPrimary,
  } = options;

  const width = 760;
  const pad = 28;
  const cardW = width - pad * 2;
  const padX = 26;
  const padY = 24;
  const innerW = cardW - padX * 2;

  const mCanvas = document.createElement('canvas');
  const mctx = mCanvas.getContext('2d');
  if (!mctx) throw new Error('Canvas 2D недоступен');

  mctx.font = `500 13.5px ${FONT_FAMILY}`;
  const dateW = date ? mctx.measureText(date).width : 0;

  mctx.font = `800 16.5px ${FONT_FAMILY}`;
  const titleLines = title ? wrapTextLines(mctx, title, innerW, 4) : [];

  mctx.font = `400 15px ${FONT_FAMILY}`;
  const bodyLines: string[] = [];
  for (const para of body.split(/\n+/)) {
    const clean = para.trim();
    if (!clean) continue;
    const wrapped = wrapTextLines(mctx, clean, innerW, 24);
    bodyLines.push(...wrapped, '');
  }
  while (bodyLines.length > 0 && bodyLines[bodyLines.length - 1] === '') {
    bodyLines.pop();
  }
  const clippedBody = bodyLines.slice(0, 64);

  // Расчёт чипов вложений (flow-wrap)
  mctx.font = `600 13px ${FONT_FAMILY}`;
  const pillH = 32;
  const pillGapX = 8;
  const pillGapY = 8;
  interface PillLayout {
    x: number;
    y: number;
    w: number;
    label: string;
  }
  const pillLayouts: PillLayout[] = [];
  let attHeight = 0;
  if (attachments.length > 0) {
    let curX = 0;
    let curY = 0;
    const maxPillW = innerW;
    for (const att of attachments.slice(0, 8)) {
      let label = att.name.trim() || 'Файл';
      const iconPad = 14 + 18 + 14; // left pad + paperclip + right pad
      let textW = mctx.measureText(label).width;
      if (textW + iconPad > maxPillW) {
        while (label.length > 4 && mctx.measureText(`${label}…`).width + iconPad > maxPillW) {
          label = label.slice(0, -1);
        }
        label = `${label}…`;
        textW = mctx.measureText(label).width;
      }
      const pw = Math.min(maxPillW, Math.ceil(textW + iconPad));
      if (curX > 0 && curX + pw > innerW) {
        curX = 0;
        curY += pillH + pillGapY;
      }
      pillLayouts.push({ x: curX, y: curY, w: pw, label });
      curX += pw + pillGapX;
    }
    attHeight = 16 + curY + pillH;
  }

  const headerRowH = 24;
  const hasSubject = titleLines.length > 0;
  const headerBlockH = hasSubject
    ? headerRowH + 12 + titleLines.length * 23 + 12 + 1 + 14
    : headerRowH + 12 + 1 + 14;
  const bodyH = Math.max(24, clippedBody.reduce((acc, ln) => acc + (ln === '' ? 10 : 23.5), 0));
  const cardH = padY + headerBlockH + bodyH + attHeight + padY;
  const footerH = watermark ? 28 : 0;
  const totalHeight = pad + cardH + footerH + pad;

  const scale = computeSafeScale(width, totalHeight, 2);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(totalHeight * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D недоступен');
  ctx.scale(scale, scale);

  const bg = isDark ? (isOled ? '#000000' : '#141416') : '#F2F2F6';
  const cardBg = isDark ? (isOled ? '#121316' : '#1E1F23') : '#FFFFFF';
  const pillBg = isDark ? 'rgba(255,255,255,0.06)' : '#F5F5F7';
  const textPrimary = isDark ? '#F3F5F8' : '#1C1C1E';
  const textSecondary = isDark ? '#8E949B' : '#71717A';
  const divider = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)';

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, totalHeight);

  // Мягкая тень и единый фон карточки (как `.reborn-card.announce-card`)
  ctx.save();
  ctx.shadowColor = isDark ? 'rgba(0,0,0,0.38)' : 'rgba(15,23,42,0.07)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 6;
  drawRoundedRect(ctx, pad, pad, cardW, cardH, 24);
  ctx.fillStyle = cardBg;
  ctx.fill();
  ctx.restore();

  drawRoundedRect(ctx, pad, pad, cardW, cardH, 24);
  ctx.strokeStyle = divider;
  ctx.lineWidth = 1;
  ctx.stroke();

  const leftX = pad + padX;
  let y = pad + padY;

  // Строка шапки: иконка + автор слева, дата справа
  drawMessageHeaderIcon(ctx, leftX, y + 2, isAnnounce, accentPrimary);

  ctx.fillStyle = accentPrimary;
  ctx.font = `700 15.5px ${FONT_FAMILY}`;
  const authorMaxW = innerW - 26 - (dateW > 0 ? dateW + 14 : 0);
  const authorLines = wrapTextLines(ctx, author || 'ЕТИС ПГНИУ', Math.max(120, authorMaxW), 1);
  ctx.fillText(authorLines[0] || author, leftX + 26, y + 16);

  if (date) {
    ctx.fillStyle = textSecondary;
    ctx.font = `500 13.5px ${FONT_FAMILY}`;
    ctx.fillText(date, pad + cardW - padX - dateW, y + 16);
  }

  y += headerRowH + 12;

  // Тема (если есть) + тонкий разделитель под темой (или под шапкой, если темы нет)
  if (hasSubject) {
    ctx.fillStyle = textPrimary;
    ctx.font = `800 16.5px ${FONT_FAMILY}`;
    for (const ln of titleLines) {
      ctx.fillText(ln, leftX, y + 15);
      y += 23;
    }
    y += 12;
  }

  // Тонкий разделитель (как `.announce-subject` / `.announce-header-row.has-bottom-border`)
  ctx.fillStyle = divider;
  ctx.fillRect(leftX, y, innerW, 1);
  y += 15;

  // Текст объявления
  ctx.fillStyle = textPrimary;
  ctx.font = `400 15px ${FONT_FAMILY}`;
  for (const ln of clippedBody) {
    if (ln === '') {
      y += 10;
    } else {
      ctx.fillText(ln, leftX, y + 15);
      y += 23.5;
    }
  }

  // Чипы вложений
  if (pillLayouts.length > 0) {
    const attTop = y + 16;
    ctx.font = `600 13px ${FONT_FAMILY}`;
    for (const p of pillLayouts) {
      const px = leftX + p.x;
      const py = attTop + p.y;
      drawRoundedRect(ctx, px, py, p.w, pillH, 999);
      ctx.fillStyle = pillBg;
      ctx.fill();
      ctx.strokeStyle = divider;
      ctx.lineWidth = 1;
      ctx.stroke();

      drawPaperclipIcon(ctx, px + 11, py + 9, textSecondary);
      ctx.fillStyle = textPrimary;
      ctx.fillText(p.label, px + 29, py + 20.5);
    }
  }

  if (watermark) {
    ctx.fillStyle = isDark ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.28)';
    ctx.font = `700 13px ${FONT_FAMILY}`;
    const wm = 'etisevolved.ru';
    ctx.fillText(wm, width - pad - ctx.measureText(wm).width, totalHeight - pad + 4);
  }

  return canvasToPngBlob(canvas);
}
