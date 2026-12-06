import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reportCrash } from '../features/crashTelemetry';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class CrashErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error?.message || 'Непредвиденная ошибка интерфейса',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    reportCrash({
      kind: 'react',
      message: error?.message || 'React render crash',
      stack: error?.stack,
      componentStack: info?.componentStack ?? undefined,
    });
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        style={{
          minHeight: '100dvh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 24,
          background: 'var(--color-body, #F2F2F6)',
          color: 'var(--color-text-primary, #1C1C1E)',
        }}
      >
        <div
          className="reborn-card"
          style={{
            maxWidth: 420,
            width: '100%',
            padding: 24,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: '1.15rem', fontWeight: 800 }}>Что-то пошло не так</div>
          <div className="muted" style={{ fontSize: '0.88rem', lineHeight: 1.45 }}>
            Произошла непредвиденная ошибка интерфейса. Попробуйте перезагрузить страницу.
          </div>
          {this.state.errorMessage && (
            <div
              style={{
                fontSize: '0.78rem',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                background: 'var(--color-highlight, rgba(0,0,0,0.04))',
                padding: '8px 10px',
                borderRadius: 12,
                wordBreak: 'break-word',
                color: 'var(--color-text-secondary, #71717A)',
              }}
            >
              {this.state.errorMessage}
            </div>
          )}
          <button
            type="button"
            className="btn btn-gradient"
            style={{ width: '100%', padding: '12px 16px', marginTop: 4 }}
            onClick={() => window.location.reload()}
          >
            Перезагрузить
          </button>
        </div>
      </div>
    );
  }
}
