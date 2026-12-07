import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AndroidLogo,
  AppleLogo,
  ArrowLeft,
  ArrowSquareOut,
  CalendarBlank,
  CaretRight,
  CheckCircle,
  DeviceMobile,
  DotsThree,
  DownloadSimple,
  Eye,
  EyeSlash,
  Sparkle,
  UserCircle,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import { recoverPassword } from '../api/client';
import { LANGUAGE_OPTIONS, useI18n } from '../features/i18n';

const SAVED_ACCOUNTS_KEY = 'etis_evolved_saved_accounts_v1';

interface SavedAccountItem {
  email: string;
  lastUsed: number;
}

function readSavedAccounts(): SavedAccountItem[] {
  try {
    const raw = localStorage.getItem(SAVED_ACCOUNTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (a): a is SavedAccountItem => Boolean(a && typeof a.email === 'string' && a.email.trim()),
        );
      }
    }
    const last = localStorage.getItem('etis_evolved_last_login');
    if (last && last.trim()) {
      return [{ email: last.trim(), lastUsed: Date.now() }];
    }
  } catch {
    // ignore
  }
  return [];
}

function saveAccountEmail(email: string): SavedAccountItem[] {
  const clean = email.trim();
  if (!clean) return readSavedAccounts();
  const next: SavedAccountItem[] = [
    { email: clean, lastUsed: Date.now() },
    ...readSavedAccounts().filter((a) => a.email.toLowerCase() !== clean.toLowerCase()),
  ].slice(0, 5);
  try {
    localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(next));
    localStorage.setItem('etis_evolved_last_login', clean);
  } catch {
    // ignore
  }
  return next;
}

function removeSavedAccount(email: string): SavedAccountItem[] {
  const next = readSavedAccounts().filter((a) => a.email.toLowerCase() !== email.toLowerCase());
  try {
    localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(next));
    if (next.length === 0) {
      localStorage.removeItem('etis_evolved_last_login');
    } else {
      localStorage.setItem('etis_evolved_last_login', next[0].email);
    }
  } catch {
    // ignore
  }
  return next;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface LoginPageProps {
  onLogin: (username: string, password: string) => Promise<void>;
  onEnterDemo: () => void;
  onOpenGuestSearch: () => void;
  quickLoginEnabled?: boolean;
  sessionNotice?: string | null;
}

function detectIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function detectIsMobile(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(max-width: 860px)').matches ||
    /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent)
  );
}

function detectDefaultPlatform(): 'ios' | 'android' {
  if (typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent)) {
    return 'ios';
  }
  return 'android';
}

export function LoginPage({
  onLogin,
  onEnterDemo,
  onOpenGuestSearch,
  quickLoginEnabled = true,
  sessionNotice,
}: LoginPageProps) {
  const { lang, setLang, t } = useI18n();
  const [mode, setMode] = useState<'login' | 'recover'>('login');
  const [savedAccounts, setSavedAccounts] = useState<SavedAccountItem[]>(() =>
    quickLoginEnabled ? readSavedAccounts() : [],
  );
  const [username, setUsername] = useState(() =>
    quickLoginEnabled ? (readSavedAccounts()[0]?.email ?? '') : '',
  );
  const [password, setPassword] = useState('');
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const [recoverEmail, setRecoverEmail] = useState(() =>
    quickLoginEnabled ? (readSavedAccounts()[0]?.email ?? '') : '',
  );
  const [showPassword, setShowPassword] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const cornerRef = useRef<HTMLDivElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(sessionNotice ?? null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // PWA Install Modal state (показывается только если пользователь НЕ в PWA)
  const [isStandalone] = useState(detectIsStandalone);
  const [isMobile, setIsMobile] = useState(detectIsMobile);
  const [installOpen, setInstallOpen] = useState(false);
  const [installTab, setInstallTab] = useState<'ios' | 'android'>(detectDefaultPlatform);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 860px)');
    const onChange = () => setIsMobile(detectIsMobile());
    mq.addEventListener('change', onChange);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);

    const onOutsideClick = (e: MouseEvent) => {
      if (cornerRef.current && !cornerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);

    return () => {
      mq.removeEventListener('change', onChange);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      document.removeEventListener('mousedown', onOutsideClick);
    };
  }, []);

  useEffect(() => {
    if (!installOpen || isMobile) return;
    const url = `${window.location.origin}/app/`;
    QRCode.toDataURL(url, {
      width: 220,
      margin: 2,
      color: { dark: '#111111', light: '#FFFFFF' },
    })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [installOpen, isMobile]);

  const handleNativeInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const res = await deferredPrompt.userChoice;
    if (res.outcome === 'accepted') {
      setDeferredPrompt(null);
      setInstallOpen(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password.trim()) {
      setError('Введите Email и пароль');
      return;
    }

    setLoading(true);
    setError(null);
    setSuccessMsg(null);
    try {
      if (quickLoginEnabled) {
        setSavedAccounts(saveAccountEmail(username.trim()));
      }
      await onLogin(username.trim(), password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось войти в ЕТИС');
    } finally {
      setLoading(false);
    }
  };

  const handleRecover = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recoverEmail.trim()) {
      setError('Введите Email, привязанный к ЕТИС');
      return;
    }
    setLoading(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await recoverPassword(recoverEmail.trim());
      setSuccessMsg(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отправить письмо');
    } finally {
      setLoading(false);
    }
  };

  const appUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/app/` : '';

  return (
    <div className="login-page-wrap">
      <div className="login-help-corner" ref={cornerRef}>
        <button
          type="button"
          className="login-help-btn"
          onClick={() => setMenuOpen((v) => !v)}
          title="Меню"
          aria-label="Меню"
        >
          {menuOpen ? <X size={19} /> : <DotsThree size={22} weight="bold" />}
        </button>

        {menuOpen && (
          <div className="login-menu-popover">
            <button
              type="button"
              className="login-menu-item"
              onClick={() => {
                setMenuOpen(false);
                onOpenGuestSearch();
              }}
            >
              <span className="login-menu-icon">
                <CalendarBlank size={18} weight="bold" />
              </span>
              <span className="login-menu-text">
                <strong>{t('login.guest')}</strong>
                <span>{lang === 'ru' ? 'Группы, преподаватели и аудитории' : 'Groups, teachers & rooms'}</span>
              </span>
            </button>

            <button
              type="button"
              className="login-menu-item"
              onClick={() => {
                setMenuOpen(false);
                onEnterDemo();
              }}
            >
              <span className="login-menu-icon accent">
                <Sparkle size={18} weight="fill" />
              </span>
              <span className="login-menu-text">
                <strong>{t('login.demo')}</strong>
                <span>{lang === 'ru' ? 'Посмотреть интерфейс без аккаунта' : t('common.demoBanner')}</span>
              </span>
            </button>

            {/* На ПК кнопка установки остаётся в меню, на телефоне перенесена под карточку входа */}
            {!isStandalone && !isMobile && (
              <button
                type="button"
                className="login-menu-item"
                onClick={() => {
                  setMenuOpen(false);
                  setInstallOpen(true);
                }}
              >
                <span className="login-menu-icon">
                  <DeviceMobile size={18} weight="bold" />
                </span>
                <span className="login-menu-text">
                  <strong>Установить на телефон</strong>
                  <span>QR-код и установка на телефон</span>
                </span>
              </button>
            )}

            <div className="login-menu-divider" />

            <div
              className="login-menu-lang-row"
              data-i18n-managed="1"
              style={{ padding: '8px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}
            >
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-text-secondary)' }}>
                {t('settings.language.title')}
              </span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {LANGUAGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => setLang(opt.code)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      padding: '4px 10px',
                      borderRadius: 999,
                      fontSize: 12,
                      fontWeight: lang === opt.code ? 700 : 500,
                      border:
                        lang === opt.code
                          ? '1.5px solid var(--color-accent-primary, var(--color-accent))'
                          : '1px solid var(--color-divider)',
                      background:
                        lang === opt.code
                          ? 'var(--color-highlight)'
                          : 'transparent',
                      color:
                        lang === opt.code
                          ? 'var(--color-accent-primary, var(--color-accent))'
                          : 'var(--color-text-secondary)',
                      cursor: 'pointer',
                    }}
                  >
                    {opt.nativeLabel}
                  </button>
                ))}
              </div>
            </div>

            <div className="login-menu-divider" />

            <a
              href="https://student.psu.ru"
              target="_blank"
              rel="noreferrer"
              className="login-menu-item login-menu-about-link"
              onClick={() => setMenuOpen(false)}
            >
              <span className="login-menu-text">
                <strong>ЕТИС EVOLVED — неофициальный клиент ЕТИС ПГНИУ</strong>
                <span className="login-menu-external-hint">
                  student.psu.ru <ArrowSquareOut size={13} />
                </span>
              </span>
            </a>
          </div>
        )}
      </div>

      <div className="login-card-split">
        <div className="login-left-col">
          <img
            src="/bear-logo.png"
            alt="ЕТИС EVOLVED"
            className="bear-logo-img login-bear-logo"
            width={52}
            height={52}
          />
          <h1 className="login-heading">
            {mode === 'login' ? (
              lang === 'ru' ? (
                <>
                  Войдите в аккаунт
                  <br />
                  ЕТИС
                </>
              ) : (
                t('login.subtitle')
              )
            ) : (
              <>
                Восстановление
                <br />
                пароля
              </>
            )}
          </h1>
        </div>

        {mode === 'login' ? (
          <form onSubmit={handleSubmit} className="login-right-col">
            <div className="login-inputs-stack">
              {quickLoginEnabled && savedAccounts.length > 0 && (
                <div className="login-quick-accounts">
                  {savedAccounts.map((acc) => {
                    const selected = acc.email.toLowerCase() === username.trim().toLowerCase();
                    return (
                      <div
                        key={acc.email}
                        className={`login-quick-chip ${selected ? 'active' : ''}`}
                      >
                        <button
                          type="button"
                          className="login-quick-chip-btn"
                          onClick={() => {
                            setUsername(acc.email);
                            window.setTimeout(() => passwordInputRef.current?.focus(), 20);
                          }}
                          title="Быстрый выбор аккаунта"
                        >
                          <UserCircle size={15} weight="duotone" />
                          <span>{acc.email}</span>
                        </button>
                        <button
                          type="button"
                          className="login-quick-chip-del"
                          onClick={() => {
                            const updated = removeSavedAccount(acc.email);
                            setSavedAccounts(updated);
                            if (selected) setUsername(updated[0]?.email ?? '');
                          }}
                          title="Удалить сохранённый логин"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="login-underline-field">
                <input
                  type="text"
                  autoComplete="username"
                  placeholder={t('login.emailPlaceholder')}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  onBlur={() => {
                    if (window.innerWidth <= 860) {
                      window.setTimeout(() => window.scrollTo(0, 0), 50);
                    }
                  }}
                  disabled={loading}
                  autoFocus={!isMobile && !username}
                  required
                />
              </div>

              <div className="login-underline-field">
                <input
                  ref={passwordInputRef}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder={t('login.passwordPlaceholder')}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onBlur={() => {
                    if (window.innerWidth <= 860) {
                      window.setTimeout(() => window.scrollTo(0, 0), 50);
                    }
                  }}
                  disabled={loading}
                  autoFocus={!isMobile && Boolean(username)}
                  required
                />
                <button
                  type="button"
                  className="login-eye-btn"
                  onClick={() => setShowPassword((v) => !v)}
                  tabIndex={-1}
                  title={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                >
                  {showPassword ? <EyeSlash size={18} /> : <Eye size={18} />}
                </button>
              </div>

              {error && (
                <div className="login-error-box">
                  <WarningCircle size={17} weight="fill" style={{ flexShrink: 0 }} />
                  <span>{error}</span>
                </div>
              )}
            </div>

            <div className="login-bottom-actions">
              <button
                type="button"
                className="login-forgot-link"
                style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer' }}
                onClick={() => {
                  setMode('recover');
                  setError(null);
                  setSuccessMsg(null);
                }}
              >
                Забыли пароль?
              </button>

              <button type="submit" className="login-pill-submit" disabled={loading}>
                {loading ? 'Вход…' : 'Войти'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleRecover} className="login-right-col">
            <div className="login-inputs-stack">
              <div className="muted" style={{ fontSize: '0.86rem', lineHeight: 1.45 }}>
                Укажите email от ЕТИС — система отправит ссылку для сброса пароля.
              </div>
              <div className="login-underline-field">
                <input
                  type="email"
                  autoComplete="email"
                  placeholder={t('login.emailPlaceholder')}
                  value={recoverEmail}
                  onChange={(e) => setRecoverEmail(e.target.value)}
                  disabled={loading}
                  autoFocus
                  required
                />
              </div>

              {error && (
                <div className="login-error-box">
                  <WarningCircle size={17} weight="fill" style={{ flexShrink: 0 }} />
                  <span>{error}</span>
                </div>
              )}
              {successMsg && (
                <div className="login-success-box">
                  <CheckCircle size={17} weight="fill" style={{ flexShrink: 0 }} />
                  <span>{successMsg}</span>
                </div>
              )}
            </div>

            <div className="login-bottom-actions">
              <button
                type="button"
                className="login-forgot-link"
                style={{
                  border: 'none',
                  background: 'transparent',
                  padding: 0,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                }}
                onClick={() => {
                  setMode('login');
                  setError(null);
                  setSuccessMsg(null);
                }}
              >
                <ArrowLeft size={15} /> Назад ко входу
              </button>

              <button type="submit" className="login-pill-submit" disabled={loading}>
                {loading ? 'Отправка…' : 'Отправить'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Кнопка установки PWA на телефонах (если открыто в браузере, а не как PWA) — снизу карточки */}
      {isMobile && !isStandalone && (
        <button
          type="button"
          className="login-mobile-install-btn"
          onClick={() => {
            if (deferredPrompt) {
              void handleNativeInstall();
            } else {
              setInstallOpen(true);
            }
          }}
        >
          <span className="login-mobile-install-icon">
            <DownloadSimple size={20} weight="bold" />
          </span>
          <span className="login-mobile-install-text">
            <strong>Установить приложение</strong>
            <span>Открывать на весь экран и без браузера</span>
          </span>
          <CaretRight size={17} color="var(--color-text-secondary)" />
        </button>
      )}

      {/* Модалка / шторка с инструкцией установки PWA (и QR-кодом на ПК) */}
      {installOpen && (
        <div className="modal-backdrop" onClick={() => setInstallOpen(false)}>
          <div
            className="modal-panel pwa-install-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="drawer-handle modal-sheet-handle" />
            <div className="modal-header" style={{ marginBottom: 4 }}>
              <div>
                <h3 className="modal-pane-title">
                  {isMobile ? 'Установить ЕТИС EVOLVED' : 'Установить на телефон'}
                </h3>
                <div className="muted" style={{ fontSize: '0.84rem', marginTop: 2 }}>
                  Работает как нативное приложение — на весь экран и с оффлайн-кэшем
                </div>
              </div>
              <button
                type="button"
                className="modal-sheet-close-btn modal-mobile-close"
                onClick={() => setInstallOpen(false)}
                title="Закрыть"
              >
                <X size={21} />
              </button>
            </div>

            {!isMobile && qrDataUrl && (
              <div className="pwa-qr-section">
                <div className="pwa-qr-frame">
                  <img src={qrDataUrl} alt="QR-код ЕТИС EVOLVED" width={176} height={176} />
                </div>
                <div className="pwa-qr-caption">
                  Наведите камеру телефона на QR-код, чтобы открыть сайт и установить приложение
                </div>
                <div className="pwa-qr-url">{appUrl}</div>
              </div>
            )}

            {deferredPrompt && (
              <button
                type="button"
                className="btn btn-gradient"
                style={{ width: '100%', padding: '12px 16px', fontSize: '0.94rem' }}
                onClick={handleNativeInstall}
              >
                <DownloadSimple size={18} weight="bold" />
                <span>Установить приложение в 1 клик</span>
              </button>
            )}

            <div className="segmented-capsule" style={{ padding: 4 }}>
              <button
                type="button"
                className={`segment-btn ${installTab === 'ios' ? 'active' : ''}`}
                style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                onClick={() => setInstallTab('ios')}
              >
                <AppleLogo size={16} weight="fill" /> iOS (Safari)
              </button>
              <button
                type="button"
                className={`segment-btn ${installTab === 'android' ? 'active' : ''}`}
                style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                onClick={() => setInstallTab('android')}
              >
                <AndroidLogo size={16} weight="fill" /> Android (Chrome)
              </button>
            </div>

            <div className="modal-group-card">
              {installTab === 'ios' ? (
                <>
                  <div className="modal-row pwa-step-row">
                    <span className="pwa-step-num">1</span>
                    <div>
                      <div className="modal-row-title">Откройте сайт в Safari</div>
                      <div className="modal-row-sub">Установка веб-приложения на iPhone/iPad работает из стандартного Safari</div>
                    </div>
                  </div>
                  <div className="modal-row pwa-step-row">
                    <span className="pwa-step-num">2</span>
                    <div>
                      <div className="modal-row-title">Нажмите кнопку «Поделиться»</div>
                      <div className="modal-row-sub">Иконка квадрата со стрелкой вверх на нижней панели браузера</div>
                    </div>
                  </div>
                  <div className="modal-row pwa-step-row">
                    <span className="pwa-step-num">3</span>
                    <div>
                      <div className="modal-row-title">Выберите «На экран «Домой»»</div>
                      <div className="modal-row-sub">Пролистайте меню вниз и нажмите «Добавить» в правом верхнем углу</div>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="modal-row pwa-step-row">
                    <span className="pwa-step-num">1</span>
                    <div>
                      <div className="modal-row-title">Откройте сайт в Chrome, Edge или Яндекс Браузере</div>
                      <div className="modal-row-sub">Дождитесь загрузки страницы входа</div>
                    </div>
                  </div>
                  <div className="modal-row pwa-step-row">
                    <span className="pwa-step-num">2</span>
                    <div>
                      <div className="modal-row-title">Откройте меню браузера (⋮)</div>
                      <div className="modal-row-sub">Кнопка с тремя точками в правом верхнем или нижнем углу экрана</div>
                    </div>
                  </div>
                  <div className="modal-row pwa-step-row">
                    <span className="pwa-step-num">3</span>
                    <div>
                      <div className="modal-row-title">Нажмите «Установить приложение»</div>
                      <div className="modal-row-sub">Или «Добавить на главный экран» — иконка ЕТИС EVOLVED появится на рабочем столе</div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
