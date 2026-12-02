import type { ITimeTable, ITimeTableDay } from '@etis-pwa/core';

interface ScheduleExportOptions {
  timetable: ITimeTable;
  days: ITimeTableDay[];
  watermark: boolean;
  includeOnlineQrNote: boolean;
  isDark: boolean;
  accentPrimary: string;
  accentSecondary: string;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2,
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
      if (lines.length === maxLines - 1) break;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

const PAIR_TAG_COLORS: Record<string, { bg: string; fg: string }> = {
  lecture: { bg: 'rgba(59, 130, 246, 0.16)', fg: '#2563EB' },
  practice: { bg: 'rgba(34, 197, 94, 0.16)', fg: '#16A34A' },
  lab: { bg: 'rgba(139, 92, 246, 0.16)', fg: '#7C3AED' },
  consultation: { bg: 'rgba(245, 158, 11, 0.18)', fg: '#D97706' },
  custom: { bg: 'rgba(236, 72, 153, 0.16)', fg: '#DB2777' },
  external: { bg: 'rgba(14, 165, 233, 0.16)', fg: '#0284C7' },
  other: { bg: 'rgba(148, 163, 184, 0.18)', fg: '#64748B' },
};

/**
 * Генерирует аккуратную PNG-карточку расписания (дня или недели) в стиле ЕТИС REBORN.
 */
export async function renderScheduleToPngBlob(options: ScheduleExportOptions): Promise<Blob> {
  const { timetable, days, watermark, includeOnlineQrNote, isDark, accentPrimary, accentSecondary } = options;

  const width = 920;
  const pad = 42;
  const cardW = width - pad * 2;
  const headerH = 88;
  const footerH = watermark ? 54 : 24;

  // Подсчитываем точную высоту полотна
  let totalHeight = pad + headerH + 18;
  const activeDays = days.length > 0 ? days : timetable.days;
  for (const day of activeDays) {
    totalHeight += 54; // заголовок дня
    if (day.pairs.length === 0) {
      totalHeight += 64;
    } else {
      totalHeight += day.pairs.length * 86 + 10;
    }
    totalHeight += 18;
  }
  totalHeight += footerH + pad;

  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = totalHeight * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D недоступен');
  ctx.scale(scale, scale);

  const bg = isDark ? '#0B0C0E' : '#F2F2F6';
  const cardBg = isDark ? '#1A1C20' : '#FFFFFF';
  const cardHeaderBg = isDark ? '#141619' : '#F8F9FB';
  const textPrimary = isDark ? '#F3F5F8' : '#1C1C1E';
  const textSecondary = isDark ? '#8E949B' : '#71717A';
  const divider = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)';

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, totalHeight);

  // Шапка-баннер с градиентом
  const grad = ctx.createLinearGradient(pad, pad, pad + cardW, pad + headerH);
  grad.addColorStop(0, accentPrimary);
  grad.addColorStop(1, accentSecondary);
  drawRoundedRect(ctx, pad, pad, cardW, headerH, 24);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 28px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(`Расписание · ${timetable.week} неделя`, pad + 28, pad + 42);
  ctx.font = '500 17px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.fillText(timetable.dateRange, pad + 28, pad + 69);

  let y = pad + headerH + 18;

  for (const day of activeDays) {
    const bodyH = day.pairs.length === 0 ? 64 : day.pairs.length * 86 + 10;
    const cardH = 54 + bodyH;

    drawRoundedRect(ctx, pad, y, cardW, cardH, 22);
    ctx.fillStyle = cardBg;
    ctx.fill();
    ctx.strokeStyle = divider;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Шапка карточки дня
    ctx.save();
    drawRoundedRect(ctx, pad, y, cardW, 54, 22);
    ctx.clip();
    ctx.fillStyle = cardHeaderBg;
    ctx.fillRect(pad, y, cardW, 54);
    ctx.restore();

    ctx.fillStyle = textPrimary;
    ctx.font = '700 19px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(day.weekday, pad + 24, y + 34);

    ctx.fillStyle = textSecondary;
    ctx.font = '500 16px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const dateW = ctx.measureText(day.dateLabel).width;
    ctx.fillText(day.dateLabel, pad + cardW - 24 - dateW, y + 34);

    // Разделитель под шапкой
    ctx.fillStyle = divider;
    ctx.fillRect(pad, y + 54, cardW, 1);

    let rowY = y + 54;
    if (day.pairs.length === 0) {
      ctx.fillStyle = textSecondary;
      ctx.font = '600 16px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText('Выходной · 0 пар', pad + 24, rowY + 38);
    } else {
      day.pairs.forEach((pair, idx) => {
        const colors = PAIR_TAG_COLORS[pair.type] ?? PAIR_TAG_COLORS.other;

        // Тег типа пары
        drawRoundedRect(ctx, pad + 22, rowY + 14, 72, 24, 8);
        ctx.fillStyle = colors.bg;
        ctx.fill();
        ctx.fillStyle = colors.fg;
        ctx.font = '700 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        const tagW = ctx.measureText(pair.shortType).width;
        ctx.fillText(pair.shortType, pad + 22 + (72 - tagW) / 2, rowY + 30);

        // Время
        ctx.fillStyle = textSecondary;
        ctx.font = '600 13px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.fillText(`${pair.timeStart}–${pair.timeEnd}`, pad + 22, rowY + 57);
        if (pair.position > 0) {
          ctx.font = '500 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
          ctx.fillText(`${pair.position} пара`, pad + 22, rowY + 74);
        }

        // Предмет
        ctx.fillStyle = textPrimary;
        ctx.font = '700 17px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        const subjLines = wrapText(ctx, pair.subject, cardW - 150, 2);
        subjLines.forEach((ln, li) => {
          ctx.fillText(ln, pad + 118, rowY + 32 + li * 21);
        });

        // Аудитория и преподаватель
        const metaParts = [
          pair.audience ? `📍 ${pair.audience}${pair.building ? '/' + pair.building : ''}` : '',
          pair.teacher ? `👤 ${pair.teacher}` : '',
          includeOnlineQrNote && pair.onlineLink ? `🔗 Онлайн` : '',
        ].filter(Boolean);
        ctx.fillStyle = textSecondary;
        ctx.font = '500 14px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.fillText(metaParts.join('   ·   ').slice(0, 76), pad + 118, rowY + 73);

        rowY += 86;
        if (idx < day.pairs.length - 1) {
          ctx.fillStyle = divider;
          ctx.fillRect(pad + 118, rowY, cardW - 142, 1);
        }
      });
    }

    y += cardH + 18;
  }

  if (watermark) {
    ctx.fillStyle = textSecondary;
    ctx.font = '600 14px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const wm = 'Сделано в ЕТИС EVOLVED · etisevolved.ru';
    const wmW = ctx.measureText(wm).width;
    ctx.fillText(wm, (width - wmW) / 2, totalHeight - pad + 6);
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Не удалось сформировать PNG'));
    }, 'image/png');
  });
}

/**
 * Генерирует PNG-карточку аналитики успеваемости GPA (как в ETIS Reborn session.js).
 */
export async function renderAnalyticsToPngBlob(options: {
  overallGpa: number;
  currentGpa: number;
  counts: { five: number; four: number; three: number; pass: number };
  points: { label: string; value: number }[];
  watermark: boolean;
  isDark: boolean;
  accentPrimary: string;
  accentSecondary: string;
}): Promise<Blob> {
  const { overallGpa, currentGpa, counts, points, watermark, isDark, accentPrimary, accentSecondary } = options;
  const width = 820;
  const height = watermark ? 540 : 500;
  const scale = 2;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D недоступен');
  ctx.scale(scale, scale);

  const bg = isDark ? '#0B0C0E' : '#F2F2F6';
  const cardBg = isDark ? '#1A1C20' : '#FFFFFF';
  const textPrimary = isDark ? '#F3F5F8' : '#1C1C1E';
  const textSecondary = isDark ? '#8E949B' : '#71717A';
  const divider = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)';

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Header gradient
  const grad = ctx.createLinearGradient(36, 36, width - 36, 110);
  grad.addColorStop(0, accentPrimary);
  grad.addColorStop(1, accentSecondary);
  drawRoundedRect(ctx, 36, 36, width - 72, 76, 22);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 24px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Аналитика успеваемости ЕТИС', 62, 82);

  // 2 Bento cards
  const boxW = (width - 88) / 2;
  drawRoundedRect(ctx, 36, 128, boxW, 102, 20);
  ctx.fillStyle = cardBg;
  ctx.fill();
  ctx.fillStyle = textSecondary;
  ctx.font = '600 14px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Общий средний балл (GPA)', 58, 158);
  ctx.fillStyle = '#27B853';
  ctx.font = '800 42px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(overallGpa.toFixed(2), 58, 208);

  drawRoundedRect(ctx, 52 + boxW, 128, boxW, 102, 20);
  ctx.fillStyle = cardBg;
  ctx.fill();
  ctx.fillStyle = textSecondary;
  ctx.font = '600 14px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Прогноз текущего семестра', 74 + boxW, 158);
  ctx.fillStyle = accentPrimary;
  ctx.font = '800 42px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(currentGpa.toFixed(2), 74 + boxW, 208);

  // Grade counts strip
  drawRoundedRect(ctx, 36, 246, width - 72, 62, 18);
  ctx.fillStyle = cardBg;
  ctx.fill();
  ctx.font = '700 16px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const statItems = [
    { label: `Отлично (5): ${counts.five}`, color: '#27B853' },
    { label: `Хорошо (4): ${counts.four}`, color: '#3B82F6' },
    { label: `Удовл. (3): ${counts.three}`, color: '#F59E0B' },
    { label: `Зачётов: ${counts.pass}`, color: textSecondary },
  ];
  statItems.forEach((s, i) => {
    ctx.fillStyle = s.color;
    ctx.fillText(s.label, 58 + i * 185, 282);
  });

  // Chart card
  drawRoundedRect(ctx, 36, 324, width - 72, 156, 20);
  ctx.fillStyle = cardBg;
  ctx.fill();

  const chartX = 80;
  const chartY = 348;
  const chartW = width - 160;
  const chartH = 92;

  [3, 4, 5].forEach((lvl) => {
    const gy = chartY + chartH - ((lvl - 2) / 3) * chartH;
    ctx.strokeStyle = divider;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(chartX, gy);
    ctx.lineTo(chartX + chartW, gy);
    ctx.stroke();
    ctx.fillStyle = textSecondary;
    ctx.font = '500 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(String(lvl), chartX - 24, gy + 4);
  });

  if (points.length > 0) {
    const coords = points.map((p, i) => ({
      x: chartX + (points.length === 1 ? chartW / 2 : (i * chartW) / (points.length - 1)),
      y: chartY + chartH - ((Math.max(2, Math.min(5, p.value)) - 2) / 3) * chartH,
      ...p,
    }));

    if (coords.length > 1) {
      ctx.strokeStyle = accentPrimary;
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      coords.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();
    }

    coords.forEach((pt) => {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#27B853';
      ctx.fill();

      ctx.fillStyle = textPrimary;
      ctx.font = '700 13px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const valTxt = pt.value.toFixed(2);
      ctx.fillText(valTxt, pt.x - ctx.measureText(valTxt).width / 2, pt.y - 12);

      ctx.fillStyle = textSecondary;
      ctx.font = '500 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText(pt.label, pt.x - ctx.measureText(pt.label).width / 2, chartY + chartH + 22);
    });
  }

  if (watermark) {
    ctx.fillStyle = textSecondary;
    ctx.font = '600 13px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const wm = 'ЕТИС EVOLVED · etisevolved.ru';
    ctx.fillText(wm, (width - ctx.measureText(wm).width) / 2, height - 20);
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Не удалось сформировать PNG'));
    }, 'image/png');
  });
}
