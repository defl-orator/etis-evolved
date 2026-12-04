export type ThemeMode = 'auto' | 'light' | 'dark' | 'night';
export type ThemeSwitchMode = 'system' | 'schedule' | 'off';

// Полная палитра 60 цветов (6×10, как на скриншоте настроек)
export const PALETTE_COLORS: string[] = [
  // Ряд 1: Красные / Розовые
  '#FF3B30', '#DC143C', '#C2185B', '#800000', '#880E4F', '#FF2D55', '#FF007F', '#FF94A5', '#E91E63', '#FFAB91',
  // Ряд 2: Фиолетовые / Индиго
  '#9C27B0', '#673AB7', '#4A148C', '#7C4DFF', '#5856D6', '#CE93D8', '#E58FFF', '#B388FF', '#0D1B2A', '#1A237E',
  // Ряд 3: Синие / Голубые / Бирюзовые
  '#3F51B5', '#2979FF', '#007AFF', '#5AC8FA', '#80D8FF', '#00E5FF', '#00B0FF', '#006064', '#00BCD4', '#30B0C7',
  // Ряд 4: Мятные / Зелёные / Лаймовые
  '#1DE9B6', '#00C7BE', '#00E676', '#004D40', '#1B5E20', '#2E7D32', '#34C759', '#76FF03', '#AEEA00', '#C6FF00',
  // Ряд 5: Оливковые / Жёлтые / Оранжевые
  '#827717', '#FFCC00', '#FFD700', '#FFAB00', '#FF9500', '#FF6D00', '#FF5722', '#FF6E40', '#D84315', '#BF360C',
  // Ряд 6: Коричневые / Серые / Чёрные
  '#5D4037', '#A2845E', '#8D6E63', '#CDB380', '#607D8B', '#708090', '#37474F', '#9E9E9E', '#333333', '#212121',
];

export interface AccentConfig {
  separateThemeColors: boolean;
  useGradient: boolean;
  threeColors: boolean;
  lightColors: [string, string, string];
  darkColors: [string, string, string];
}

export interface ThemeResolveOptions {
  themeSwitchMode?: ThemeSwitchMode;
  oledNight?: boolean;
  manualTheme?: 'light' | 'dark';
  scheduleStart?: string;
  scheduleEnd?: string;
}

export const DEFAULT_ACCENT_CONFIG: AccentConfig = {
  separateThemeColors: true,
  useGradient: true,
  threeColors: false,
  lightColors: ['#8A7CE8', '#E6399B', '#00E5FF'],
  darkColors: ['#5856D6', '#007AFF', '#00E5FF'],
};

function isInScheduleWindow(start: string, end: string): boolean {
  const now = new Date();
  const cur = now.getHours() * 60 + now.getMinutes();
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  const startMin = (sh || 21) * 60 + (sm || 0);
  const endMin = (eh || 7) * 60 + (em || 0);
  if (startMin <= endMin) {
    return cur >= startMin && cur < endMin;
  }
  return cur >= startMin || cur < endMin;
}

export function resolveTheme(
  mode: ThemeMode,
  options?: ThemeResolveOptions,
): 'light' | 'dark' | 'night' {
  const oled = options?.oledNight ?? false;
  const switchMode = options?.themeSwitchMode;

  if (switchMode === 'system') {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (!prefersDark) return 'light';
    return oled ? 'night' : 'dark';
  }
  if (switchMode === 'schedule') {
    const darkNow = isInScheduleWindow(
      options?.scheduleStart ?? '21:00',
      options?.scheduleEnd ?? '07:00',
    );
    if (!darkNow) return 'light';
    return oled ? 'night' : 'dark';
  }
  if (switchMode === 'off') {
    const manual = options?.manualTheme ?? 'light';
    if (manual === 'light') return 'light';
    return oled ? 'night' : 'dark';
  }

  if (mode !== 'auto') return mode;
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  if (!prefersDark) return 'light';
  return oled ? 'night' : 'dark';
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(88, 86, 214, ${alpha})`;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function applyVisualSettings(
  mode: ThemeMode,
  accent: AccentConfig,
  glassmorphism: boolean,
  options?: ThemeResolveOptions,
): void {
  const resolved = resolveTheme(mode, options);
  const isDark = resolved !== 'light';
  const palette =
    accent.separateThemeColors && isDark
      ? accent.darkColors
      : accent.lightColors;

  const [raw1, raw2, raw3] = palette;
  // Как в ЕТИС REBORN (core/accent.ts): при включённом стекле цвета полупрозрачные
  const glassAlpha = isDark ? 0.68 : 0.78;
  const c1 = glassmorphism ? hexToRgba(raw1, glassAlpha) : raw1;
  const c2 = glassmorphism ? hexToRgba(raw2, glassAlpha) : raw2;
  const c3 = glassmorphism ? hexToRgba(raw3, glassAlpha) : raw3;

  const gradient = !accent.useGradient
    ? c1
    : accent.threeColors
      ? `linear-gradient(135deg, ${c1} 0%, ${c2} 50%, ${c3} 100%)`
      : `linear-gradient(135deg, ${c1} 0%, ${c2} 100%)`;

  const root = document.documentElement;
  root.setAttribute('theme', resolved);
  root.setAttribute('data-glass', glassmorphism ? 'on' : 'off');
  root.style.setProperty('--color-accent-primary', raw1);
  root.style.setProperty('--color-accent', accent.useGradient ? raw2 : raw1);
  root.style.setProperty('--color-accent-active', hexToRgba(raw1, isDark ? 0.2 : 0.14));
  root.style.setProperty('--accent-glow', hexToRgba(accent.useGradient ? raw2 : raw1, 0.34));
  root.style.setProperty('--accent-gradient', gradient);

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute(
      'content',
      resolved === 'light' ? '#F2F2F6' : resolved === 'night' ? '#000000' : '#141618',
    );
  }
}
