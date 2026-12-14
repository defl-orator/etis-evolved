import { useEffect, useState } from 'react';
import { Eye, EyeSlash, SignOut, WarningCircle, X } from '@phosphor-icons/react';

interface ReauthModalProps {
  open: boolean;
  reason?: string | null;
  onReauth: (username: string, password: string) => Promise<void>;
  onLogout: () => void;
  onClose: () => void;
}

export function ReauthModal({
  open,
  reason,
  onReauth,
  onLogout,
  onClose,
}: ReauthModalProps) {
  const [username, setUsername] = useState(() => {
    try {
      return localStorage?.getItem('etis_evolved_last_login') ?? '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setUsername(localStorage.getItem('etis_evolved_last_login') ?? '');
      setPassword('');
      setError(null);
    }
  }, [open]);

  if (!open) return null;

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
      await onReauth(username.trim(), password);
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось продлить сессию ЕТИС');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="modal-backdrop reauth-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onClose();
      }}
    >
      <div className="modal-panel reauth-modal-card" role="dialog" aria-modal="true">
        <div className="drawer-handle modal-sheet-handle" />
        <div className="reauth-header">
          <div className="reauth-brand">
            <img
              src="/bear-logo.png"
              alt="ЕТИС EVOLVED"
              className="bear-logo-img"
              width={32}
              height={32}
            />
            <div>
              <h3 className="reauth-title">Продление сессии</h3>
              <p className="reauth-subtitle">
                {reason && reason !== 'Сессия ЕТИС истекла' && reason !== 'Не авторизован'
                  ? `${reason} - введите данные снова`
                  : 'Ваша сессия ЕТИС истекла - введите данные снова'}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="modal-sheet-close-btn"
            onClick={onClose}
            disabled={loading}
            title="Закрыть"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="reauth-form">
          <div className="login-inputs-stack">
            <div className="login-underline-field">
              <input
                type="text"
                autoComplete="username"
                placeholder="Email"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                onBlur={() => {
                  if (window.innerWidth <= 860) {
                    window.setTimeout(() => window.scrollTo(0, 0), 50);
                  }
                }}
                disabled={loading}
                autoFocus={window.innerWidth > 860 && !username}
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
                onBlur={() => {
                  if (window.innerWidth <= 860) {
                    window.setTimeout(() => window.scrollTo(0, 0), 50);
                  }
                }}
                disabled={loading}
                autoFocus={window.innerWidth > 860 && Boolean(username)}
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

          <div className="reauth-actions">
            <button
              type="button"
              className="reauth-logout-btn"
              onClick={onLogout}
              disabled={loading}
            >
              <SignOut size={16} />
              Выйти
            </button>

            <button type="submit" className="login-pill-submit" disabled={loading}>
              {loading ? 'Вход…' : 'Продолжить'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
