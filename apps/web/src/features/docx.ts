import type { ConsultationItem } from './store';

/**
 * Нативный браузерный парсер .docx (ZIP + word/document.xml через DecompressionStream)
 * без тяжёлых внешних зависимостей. Извлекает таблицы и строки расписаний консультаций кафедр ПГНИУ.
 */
async function readWordDocumentXml(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);

  // Ищем End of Central Directory (EOCD) signature 0x06054b50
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

const DAY_TIME_RE =
  /(понедельник|вторник|среда|четверг|пятница|суббота|пн|вт|ср|чт|пт|сб|\d{1,2}[:.]\d{2})/i;
const ROOM_RE = /(?:ауд\.?\s*)?(\d{2,4}[а-яА-Яa-zA-Z]?(?:\s*\/\s*\d{1,2})?)/;
const TEACHER_RE = /([А-ЯЁ][а-яё-]+\s+[А-ЯЁ]\.\s*[А-ЯЁ]\.|[А-ЯЁ][а-яё-]+\s+[А-ЯЁ][а-яё-]+\s+[А-ЯЁ][а-яё-]+)/;

export async function parseConsultationsDocx(
  file: File,
): Promise<Omit<ConsultationItem, 'id'>[]> {
  const xml = await readWordDocumentXml(file);
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const departmentFromName = file.name.replace(/\.docx?$/i, '').replace(/[_-]+/g, ' ').trim() || 'Кафедра ПГНИУ';

  const results: Omit<ConsultationItem, 'id'>[] = [];
  const seen = new Set<string>();

  // 1. Парсим таблицы (<w:tr> / <w:tc>)
  const rows = Array.from(doc.getElementsByTagName('w:tr'));
  for (const row of rows) {
    const cells = Array.from(row.getElementsByTagName('w:tc')).map((tc) =>
      cleanText(
        Array.from(tc.getElementsByTagName('w:t'))
          .map((t) => t.textContent ?? '')
          .join(''),
      ),
    );
    const nonEmpty = cells.filter(Boolean);
    if (nonEmpty.length < 2) continue;

    const joined = nonEmpty.join(' ');
    if (/фио|преподавател|должност|график|время\s+проведения/i.test(joined) && !/\d{1,2}[:.]\d{2}/.test(joined)) {
      continue; // пропускаем шапку таблицы
    }

    const teacherCell =
      nonEmpty.find((c) => TEACHER_RE.test(c)) ??
      nonEmpty.find((c) => !DAY_TIME_RE.test(c) && c.length > 4 && !/^\d+$/.test(c));
    const scheduleCell = nonEmpty.find((c) => c !== teacherCell && DAY_TIME_RE.test(c));
    const roomCell = nonEmpty.find(
      (c) => c !== teacherCell && c !== scheduleCell && ROOM_RE.test(c),
    );

    if (!teacherCell || !scheduleCell) continue;
    const key = `${teacherCell.toLowerCase()}|${scheduleCell.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    results.push({
      teacher: teacherCell,
      department: departmentFromName,
      schedule: scheduleCell,
      room: roomCell || 'Уточняется',
    });
  }

  // 2. Если таблиц нет — пробуем распарсить абзацы (<w:p>)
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
        const roomMatch = rest.match(/ауд\.?\s*([^\s,;]+)/i);
        const key = `${teacher.toLowerCase()}|${rest.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        results.push({
          teacher,
          department: departmentFromName,
          schedule: rest || 'По графику кафедры',
          room: roomMatch ? roomMatch[1] : 'Уточняется',
        });
      }
    }
  }

  return results;
}
