/**
 * Декодирование ответа ЕТИС из WINDOWS-1251 в UTF-8 через стандартный Web API.
 * Работает одинаково в Cloudflare Workers, Node.js 18+ и браузерах.
 */
export function decodeWindows1251(buffer: ArrayBuffer | Uint8Array): string {
  const decoder = new TextDecoder('windows-1251');
  return decoder.decode(buffer);
}

/**
 * Кодирование строки в percent-encoded WINDOWS-1251 (application/x-www-form-urlencoded),
 * которое ожидает сервер student.psu.ru при POST-запросах (логин, сообщения и т.д.).
 */
export function encodeWindows1251Component(input: string): string {
  const bytes: number[] = [];

  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code === 0x0401) {
      bytes.push(0xa8); // Ё
    } else if (code === 0x0451) {
      bytes.push(0xb8); // ё
    } else if (code >= 0x0410 && code <= 0x044f) {
      bytes.push(code - 0x0350); // А-я -> 0xC0-0xFF
    } else if (code === 0x2116) {
      bytes.push(0xb9); // №
    } else {
      bytes.push(0x3f); // '?' fallback
    }
  }

  return bytes
    .map((b) => {
      // RFC 3986 unreserved characters
      const isAlphaNum =
        (b >= 0x30 && b <= 0x39) ||
        (b >= 0x41 && b <= 0x5a) ||
        (b >= 0x61 && b <= 0x7a);
      if (isAlphaNum || b === 0x2d || b === 0x5f || b === 0x2e || b === 0x7e) {
        return String.fromCharCode(b);
      }
      if (b === 0x20) return '+';
      return `%${b.toString(16).toUpperCase().padStart(2, '0')}`;
    })
    .join('');
}

export function encodeWindows1251Form(params: Record<string, string | number | undefined>): string {
  return Object.entries(params)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${encodeWindows1251Component(key)}=${encodeWindows1251Component(String(value))}`)
    .join('&');
}
