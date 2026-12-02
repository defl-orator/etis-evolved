import { useState } from 'react';
import {
  ArrowLeft,
  CalendarBlank,
  CheckCircle,
  Eye,
  EyeSlash,
  Info,
  Sparkle,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import { recoverPassword } from '../api/client';

interface LoginPageProps {
  onLogin: (username: string, password: string) => Promise<void>;
  onEnterDemo: () => void;
  onOpenGuestSearch: () => void;
  sessionNotice?: string | null;
}

export function LoginPage({
  onLogin,
  onEnterDemo,
  onOpenGuestSearch,
  sessionNotice,
}: LoginPageProps) {
  const [mode, setMode] = useState<'login' | 'recover'>('login');
  const [username, setUsername] = useState(
    () => localStorage.getItem('etis_evolved_last_login') ?? '',
  );
  const [password, setPassword] = useState('');
  const [recoverEmail, setRecoverEmail] = useState(
    () => localStorage.getItem('etis_evolved_last_login') ?? '',
  );
  const [showPassword, setShowPassword] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(sessionNotice ?? null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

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
      localStorage.setItem('etis_evolved_last_login', username.trim());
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

  return (
    <div className="login-page-wrap">
      <div className="login-help-corner">
        <button
          type="button"
          className="login-help-btn"
          onClick={() => setHelpOpen((v) => !v)}
          title="Информация для входа и техподдержка"
        >
          {helpOpen ? <X size={19} /> : <Info size={20} />}
        </button>

        {helpOpen && (
          <div className="login-help-popover">
            <p>
              Студенты 1-го курса для входа используют email и пароль личного кабинета абитуриента.
            </p>
            <p>
              По всем вопросам звоните по телефону <strong>2396870</strong>. Специалист службы
              технической поддержки находится в 214 кабинете 2 корпуса.
            </p>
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
              <>
                Войдите в аккаунт
                <br />
                ЕТИС
              </>
            ) : (
              <>
                Восстановление
                <br />
                пароля
              </>
            )}
          </h1>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
            <button
              type="button"
              className="login-demo-chip"
              style={{ marginTop: 0 }}
              onClick={onOpenGuestSearch}
              title="Найти расписание любой группы, преподавателя или аудитории без входа"
            >
              <CalendarBlank size={15} weight="bold" />
              <span>Расписание без входа</span>
            </button>
            <button
              type="button"
              className="login-demo-chip"
              style={{ marginTop: 0 }}
              onClick={onEnterDemo}
              title="Посмотреть интерфейс на демо-данных без входа"
            >
              <Sparkle size={15} weight="fill" />
              <span>Демо-режим</span>
            </button>
          </div>
        </div>

        {mode === 'login' ? (
          <form onSubmit={handleSubmit} className="login-right-col">
            <div className="login-inputs-stack">
              <div className="login-underline-field">
                <input
                  type="text"
                  autoComplete="username"
                  placeholder="Email"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={loading}
                  autoFocus={!username}
                  required
                />
              </div>

              <div className="login-underline-field">
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Пароль"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={loading}
                  autoFocus={Boolean(username)}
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
                  placeholder="Email"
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
    </div>
  );
}
