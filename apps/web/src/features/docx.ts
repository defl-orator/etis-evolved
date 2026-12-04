import type { ConsultationItem } from './store';

/**
 * Нативный браузерный парсер .docx (ZIP + word/document.xml через DecompressionStream)
 * без тяжёлых внешних зависимостей. Извлекает таблицы и строки расписаний консультаций кафедр ПГНИУ.
 */
async function readWordDocumentXml(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);

  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Файл не является корректным архивом .docx');
  }

  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const decoder = new TextDecoder('utf-8');

  let pos = cdOffset;
  for (let entry = 0; entry < totalEntries; entry++) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const compression = view.getUint16(pos + 10, true);
    const compressedSize = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localHeaderOffset = view.getUint32(pos + 42, true);

    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    if (name === 'word/document.xml') {
      const localNameLen = view.getUint16(localHeaderOffset + 26, true);
      const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const slice = bytes.subarray(dataStart, dataStart + compressedSize);

      if (compression === 0) {
        return decoder.decode(slice);
      }
      if (compression === 8) {
        if (typeof DecompressionStream === 'undefined') {
          throw new Error('Ваш браузер не поддерживает DecompressionStream для чтения .docx');
        }
        const ds = new DecompressionStream('deflate-raw');
        const stream = new Blob([slice]).stream().pipeThrough(ds);
        return await new Response(stream).text();
      }
      throw new Error(`Неподдерживаемый метод сжатия ZIP (${compression})`);
    }
  }

  throw new Error('В архиве .docx не найден word/document.xml');
}

function cleanText(s: string): string {
  return s.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

function readCellLines(cellEl: Element): string[] {
  const paras = Array.from(cellEl.getElementsByTagName('w:p'));
  if (paras.length > 0) {
    return paras
      .map((p) =>
        cleanText(
          Array.from(p.getElementsByTagName('w:t'))
            .map((t) => t.textContent ?? '')
            .join(''),
        ),
      )
      .filter(Boolean);
  }
  const single = cleanText(
    Array.from(cellEl.getElementsByTagName('w:t'))
      .map((t) => t.textContent ?? '')
      .join(''),
  );
  return single ? [single] : [];
}

const CONCRETE_DAY_TIME_RE =
  /(понедельник|вторник|среда|четверг|пятница|суббота|воскресенье|\bпн\b|\bвт\b|\bср\b|\bчт\b|\bпт\b|\bсб\b|\d{1,2}[:.]\d{2})/i;
const DAY_TIME_RE =
  /(понедельник|вторник|среда|четверг|пятница|суббота|воскресенье|\bпн\b|\bвт\b|\bср\b|\bчт\b|\bпт\b|\bсб\b|договоренност|договорённост|\d{1,2}[:.]\d{2})/i;
const AUD_RE = /(кабинет\s+декана\s*№?\s*\d+\s*корп\.?\s*\d+|ауд\.?\s*\d+[а-яa-z]*\s*[/\\]\s*\d+[а-яa-z]*|ауд\.?\s*\d+[а-яa-z]*|\b\d{2,4}[а-яa-z]?\s*\/\s*\d{1,2}\b)/i;
const EMAIL_RE = /[\w.-]+@[\w.-]+\.\w+/;
const TEACHER_RE = /([А-ЯЁ][а-яё-]+\s+[А-ЯЁ]\.\s*[А-ЯЁ]\.|[А-ЯЁ][а-яё-]+\s+[А-ЯЁ][а-яё-]+\s+[А-ЯЁ][а-яё-]+)/;

export async function parseConsultationsDocx(
  file: File,
): Promise<Omit<ConsultationItem, 'id'>[]> {
  const xml = await readWordDocumentXml(file);
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const departmentFromName =
    file.name.replace(/\.docx?$/i, '').replace(/[_-]+/g, ' ').trim() || 'Кафедра ПГНИУ';

  const results: Omit<ConsultationItem, 'id'>[] = [];
  const seen = new Set<string>();

  // 1. Парсим таблицы (<w:tr> / <w:tc>)
  const rows = Array.from(doc.getElementsByTagName('w:tr'));
  for (const row of rows) {
    const cells = Array.from(row.getElementsByTagName('w:tc'));
    const cellTexts = cells.map((tc) => readCellLines(tc));
    const nonEmptyCells = cellTexts
      .map((lines) => ({ lines, text: lines.join('\n') }))
      .filter((c) => Boolean(c.text));

    if (nonEmptyCells.length < 2) continue;

    const joined = nonEmptyCells.map((c) => c.text).join(' ');
    if (
      /фио|преподавател|должност|график|время\s+проведения/i.test(joined) &&
      !/\d{1,2}[:.]\d{2}/.test(joined)
    ) {
      continue;
    }

    const firstCell = nonEmptyCells[0];
    const teacherName = firstCell.lines[0] ?? '';
    if (!teacherName || /^\d+$/.test(teacherName)) continue;

    const degreeFromFirstCell = firstCell.lines.slice(1).join(', ');
    const detailsJoined = nonEmptyCells
      .slice(1)
      .map((c) => c.lines.join(' | '))
      .join(' | ');

    const emailMatch = detailsJoined.match(EMAIL_RE);
    const email = emailMatch?.[0];

    const audMatch = detailsJoined.match(AUD_RE);
    const room = audMatch ? cleanText(audMatch[0]) : '';

    const linkMatch = detailsJoined.match(/https?:\/\/\S+/i);
    const onlineLink = linkMatch?.[0];

    // Извлекаем расписание (дни/время или «По договорённости»)
    const detailSegments = detailsJoined
      .split(/\s*\|\s*/)
      .map((s) => cleanText(s))
      .filter(Boolean);

    const scheduleParts = detailSegments.filter(
      (seg) =>
        CONCRETE_DAY_TIME_RE.test(seg) &&
        !(email && seg === email) &&
        !(/^https?:\/\//i.test(seg)),
    );
    const schedule = scheduleParts.join('; ');

    if (!schedule && !email && !room && !onlineLink && !/договор|запис/i.test(detailsJoined)) continue;

    const noteParts = [
      /запис/i.test(detailsJoined) ? 'По предварительной записи' : '',
      !schedule && /договор/i.test(detailsJoined) && !/запис/i.test(detailsJoined)
        ? 'По договорённости'
        : '',
      onlineLink ? onlineLink : '',
    ].filter(Boolean);

    const key = `${teacherName.toLowerCase()}|${(schedule || email || noteParts.join()).toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    results.push({
      teacher: teacherName,
      department: degreeFromFirstCell || departmentFromName,
      schedule,
      room: room || (onlineLink ? 'Онлайн' : ''),
      email,
      note: noteParts.length > 0 ? noteParts.join(' · ') : undefined,
    });
  }

  // 2. Fallback: если таблиц нет — парсим абзацы (<w:p>)
  if (results.length === 0) {
    const paragraphs = Array.from(doc.getElementsByTagName('w:p')).map((p) =>
      cleanText(
        Array.from(p.getElementsByTagName('w:t'))
          .map((t) => t.textContent ?? '')
          .join(''),
      ),
    );
    for (const line of paragraphs) {
      if (line.length < 10) continue;
      const tMatch = line.match(TEACHER_RE);
      if (tMatch && DAY_TIME_RE.test(line)) {
        const teacher = tMatch[1];
        const rest = cleanText(line.replace(teacher, '').replace(/^[-–—:,\s]+/, ''));
        const roomMatch = rest.match(AUD_RE);
        const emailMatch = rest.match(EMAIL_RE);
        const key = `${teacher.toLowerCase()}|${rest.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        results.push({
          teacher,
          department: departmentFromName,
          schedule: rest || 'По графику кафедры',
          room: roomMatch ? cleanText(roomMatch[0]) : '',
          email: emailMatch?.[0],
        });
      }
    }
  }

  return results;
}
