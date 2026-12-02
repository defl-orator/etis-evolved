import { useState } from 'react';
import {
  Eye,
  EyeSlash,
  Info,
  WarningCircle,
  X,
} from '@phosphor-icons/react';

interface LoginPageProps {
  onLogin: (username: string, password: string) => Promise<void>;
  sessionNotice?: string | null;
}

export function LoginPage({ onLogin, sessionNotice }: LoginPageProps) {
  const [username, setUsername] = useState(
    () => localStorage.getItem('etis_evolved_last_login') ?? '',
  );
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(sessionNotice ?? null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password.trim()) {
      setError('Введите Email и пароль');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      localStorage.setItem('etis_evolved_last_login', username.trim());
      await onLogin(username.trim(), password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось войти в ЕТИС');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page-wrap">
      {/* Кнопка раскрытия справки в правом верхнем углу вместо переключения тем */}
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

      {/* Карточка входа (ПК — 2 колонки как Image 1, мобильный — 1 колонка как Image 2!) */}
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
            Войдите в аккаунт
            <br />
            ЕТИС
          </h1>
        </div>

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
            <a
              className="login-forgot-link"
              href="https://student.psu.ru/pls/stu_cus_et/stu_email_pkg.send_r_email"
              target="_blank"
              rel="noreferrer"
            >
              Забыли пароль?
            </a>

            <button type="submit" className="login-pill-submit" disabled={loading}>
              {loading ? 'Вход…' : 'Войти'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
