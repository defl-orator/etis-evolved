export interface DocumentReaderRequest {
  url: string;
  title?: string;
  fileName?: string;
}

type ReaderListener = (req: DocumentReaderRequest) => void;
const listeners = new Set<ReaderListener>();

export function openDocumentReader(req: DocumentReaderRequest): void {
  for (const fn of listeners) {
    fn(req);
  }
}

export function subscribeDocumentReader(fn: ReaderListener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}

export function parseContentDispositionFilename(header: string | null): string | null {
  if (!header) return null;
  const starMatch = header.match(/filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;\r\n]+)/i);
  if (starMatch?.[1]) {
    try {
      return decodeURIComponent(starMatch[1].trim().replace(/^["']|["']$/g, ''));
    } catch {
      return starMatch[1].trim().replace(/^["']|["']$/g, '');
    }
  }
  const plainMatch = header.match(/filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;\r\n]+)/i);
  const raw = (plainMatch?.[1] || plainMatch?.[2] || '').trim();
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function getFileExtension(nameOrUrl: string): string {
  const clean = nameOrUrl.split('?')[0].split('#')[0];
  const m = clean.match(/\.([a-z0-9]{1,8})$/i);
  return m ? m[1].toLowerCase() : '';
}

export function decodeTextSmart(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  // Если много символов замены (U+FFFD), пробуем windows-1251 (классика ЕТИС)
  const replacementCount = (utf8.match(/\uFFFD/g) || []).length;
  if (replacementCount > 2) {
    try {
      return new TextDecoder('windows-1251', { fatal: false }).decode(bytes);
    } catch {
      return utf8;
    }
  }
  return utf8;
}

export type DocxBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'paragraph'; text: string; bold?: boolean }
  | { kind: 'table'; rows: string[][] };

async function inflateRawBytes(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Браузер не поддерживает распаковку DOCX');
  }
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Извлекает конкретный файл из ZIP-архива (без внешних зависимостей, работает в браузере).
 */
async function extractZipEntry(buffer: ArrayBuffer, targetPath: string): Promise<Uint8Array | null> {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder('utf-8');

  // Ищем End of Central Directory (0x06054b50) с конца файла
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return null;

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  let cdOffset = view.getUint32(eocdOffset + 16, true);

  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (cdOffset + 46 > bytes.length || view.getUint32(cdOffset, true) !== 0x02014b50) break;
    const compressionMethod = view.getUint16(cdOffset + 10, true);
    const compressedSize = view.getUint32(cdOffset + 20, true);
    const nameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localHeaderOffset = view.getUint32(cdOffset + 42, true);

    const entryName = decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (entryName.toLowerCase() !== targetPath.toLowerCase()) continue;

    if (localHeaderOffset + 30 > bytes.length) return null;
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const compressed = bytes.subarray(dataStart, dataStart + compressedSize);

    if (compressionMethod === 0) return compressed;
    if (compressionMethod === 8) return inflateRawBytes(compressed);
    return null;
  }

  return null;
}

/**
 * Разбирает DOCX (word/document.xml) в структурированные блоки (заголовки, абзацы, таблицы).
 */
export async function parseDocxToBlocks(buffer: ArrayBuffer): Promise<DocxBlock[]> {
  const xmlBytes = await extractZipEntry(buffer, 'word/document.xml');
  if (!xmlBytes) {
    throw new Error('Не удалось прочитать содержимое DOCX');
  }
  const xmlStr = new TextDecoder('utf-8').decode(xmlBytes);
  const doc = new DOMParser().parseFromString(xmlStr, 'application/xml');
  const body = doc.getElementsByTagNameNS('*', 'body')[0] || doc.getElementsByTagName('w:body')[0];
  if (!body) return [];

  const extractParagraphText = (pNode: Element): string => {
    const parts: string[] = [];
    const walk = (node: Node) => {
      if (node.nodeType !== 1) return;
      const el = node as Element;
      const local = el.localName;
      if (local === 't') {
        parts.push(el.textContent || '');
        return;
      }
      if (local === 'tab') {
        parts.push('  ');
        return;
      }
      if (local === 'br' || local === 'cr') {
        parts.push('\n');
        return;
      }
      for (let i = 0; i < el.childNodes.length; i += 1) {
        walk(el.childNodes[i]);
      }
    };
    walk(pNode);
    return parts
      .join('')
      .replace(/\u00A0/g, ' ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n[ \t]+/g, '\n')
      .trim();
  };

  const blocks: DocxBlock[] = [];

  for (let i = 0; i < body.childNodes.length; i += 1) {
    const child = body.childNodes[i];
    if (child.nodeType !== 1) continue;
    const el = child as Element;
    const local = el.localName;

    if (local === 'p') {
      const text = extractParagraphText(el);
      if (!text) continue;

      const pStyleEl = el.getElementsByTagNameNS('*', 'pStyle')[0];
      const styleVal = (pStyleEl?.getAttribute('w:val') || pStyleEl?.getAttribute('val') || '').toLowerCase();
      const runs = Array.from(el.getElementsByTagNameNS('*', 'r'));
      const allBold =
        runs.length > 0 &&
        runs.every((r) => {
          const rText = r.textContent?.trim();
          if (!rText) return true;
          return r.getElementsByTagNameNS('*', 'b').length > 0;
        });

      if (styleVal.includes('heading1') || styleVal === 'title' || styleVal === '1') {
        blocks.push({ kind: 'heading', level: 1, text });
      } else if (styleVal.includes('heading2') || styleVal === 'subtitle' || styleVal === '2') {
        blocks.push({ kind: 'heading', level: 2, text });
      } else if (styleVal.includes('heading') || styleVal === '3') {
        blocks.push({ kind: 'heading', level: 3, text });
      } else {
        blocks.push({ kind: 'paragraph', text, bold: allBold && text.length < 180 });
      }
    } else if (local === 'tbl') {
      const rows: string[][] = [];
      const trNodes = Array.from(el.childNodes).filter(
        (n) => n.nodeType === 1 && (n as Element).localName === 'tr',
      ) as Element[];

      for (const tr of trNodes) {
        const tcNodes = Array.from(tr.childNodes).filter(
          (n) => n.nodeType === 1 && (n as Element).localName === 'tc',
        ) as Element[];
        const rowCells = tcNodes.map((tc) => {
          const ps = Array.from(tc.getElementsByTagNameNS('*', 'p'));
          return ps
            .map((p) => extractParagraphText(p))
            .filter(Boolean)
            .join('\n');
        });
        if (rowCells.some((c) => c.length > 0)) {
          rows.push(rowCells);
        }
      }

      if (rows.length > 0) {
        blocks.push({ kind: 'table', rows });
      }
    }
  }

  return blocks;
}

export function parseCsvToRows(text: string): string[][] {
  const lines = text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];

  const first = lines[0];
  const sep = (first.match(/;/g) || []).length >= (first.match(/,/g) || []).length ? ';' : ',';

  return lines.slice(0, 500).map((line) => {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === sep && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  });
}
