import { useMemo, useState } from 'react';
import {
  Alarm,
  ArrowLeft,
  Bank,
  Books,
  CalendarBlank,
  CaretRight,
  Check,
  CheckSquare,
  CloudCheck,
  Copy,
  Database,
  DownloadSimple,
  Eye,
  EyeSlash,
  Key,
  LockSimple,
  PencilSimple,
  Plus,
  SignOut,
  Trash,
  Trophy,
  UploadSimple,
  UserCircle,
  X,
} from '@phosphor-icons/react';
import type { DiaryNote, StudentInfo } from '@etis-pwa/core';
import type { RebornLocalData } from '../features/store';
import { DEFAULT_ACCENT_CONFIG } from '../features/theme';
import { decryptE2EE, encryptE2EE } from '../features/crypto';
import {
  getLastCloudSyncTs,
  isRebornMasterKey,
  pullCloudSync,
  pushCloudSync,
} from '../features/cloudSync';
import { clearAllOfflineCache, getOfflineCacheStats } from '../features/offlineCache';
import { emitPush } from '../features/push';

/* ==================== ОКНО ПРОФИЛЯ (ДИНАМИЧЕСКИЕ ДОСТИЖЕНИЯ + РЕАЛЬНЫЙ E2EE БЭКАП) ==================== */
interface ProfileModalProps {
  student: StudentInfo;
  localData: RebornLocalData;
  marksCount: number;
  overallGpa: number;
  onClearNotes: () => void;
  onClearCustomPairs: () => void;
  onToggleSync: (enabled: boolean) => void;
  onRegenerateKey: () => void;
  onMarkEncrypted: () => void;
  onRestoreData: (restored: RebornLocalData) => void;
  onClose: () => void;
}

interface AchievementItem {
  id: string;
  emoji: string;
  title: string;
  desc: string;
  unlocked: boolean;
  featured?: boolean;
}

export function ProfileModal({
  student,
  localData,
  marksCount,
  overallGpa,
  onClearNotes,
  onClearCustomPairs,
  onToggleSync,
  onRegenerateKey,
  onMarkEncrypted,
  onRestoreData,
  onClose,
}: ProfileModalProps) {
  const [section, setSection] = useState<'profile' | 'data'>('profile');
  const [mobileAtRoot, setMobileAtRoot] = useState(true);
  const [showAllAchievements, setShowAllAchievements] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [revealKey, setRevealKey] = useState(false);

  // Реальный E2EE облачный сейф (Cloudflare KV) + локальный файл-бэкап
  const [e2eePanelOpen, setE2eePanelOpen] = useState(false);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [connectKeyInput, setConnectKeyInput] = useState('');
  const [lastCloudTs, setLastCloudTs] = useState(() => getLastCloudSyncTs());
  const [restoreToken, setRestoreToken] = useState('');
  const [restorePassphrase, setRestorePassphrase] = useState(localData.recoveryKey);
  const [e2eeStatus, setE2eeStatus] = useState<string | null>(null);
  const [e2eeError, setE2eeError] = useState<string | null>(null);
  const [cacheStats, setCacheStats] = useState(() => getOfflineCacheStats());

  const handleCloudPush = async () => {
    setCloudBusy(true);
    setE2eeError(null);
    setE2eeStatus(null);
    try {
      const res = await pushCloudSync(localData);
      onMarkEncrypted();
      setLastCloudTs(res.updatedAt);
      setE2eeStatus(
        res.provider === 'reborn'
          ? 'Синхронизировано с облаком ЕТИС REBORN (Firebase E2EE)!'
          : 'Зашифрованный снимок отправлен в облако ЕТИС EVOLVED (Cloudflare KV)!',
      );
      emitPush('Облачная синхронизация', 'Данные зашифрованы и сохранены в облаке', 'success');
    } catch (err) {
      setE2eeError(err instanceof Error ? err.message : 'Ошибка отправки в облако');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleCloudPull = async (customKey?: string) => {
    const keyToUse = (customKey ?? localData.recoveryKey).trim();
    if (!keyToUse) {
      setE2eeError('Введите ключ восстановления');
      return;
    }
    setCloudBusy(true);
    setE2eeError(null);
    setE2eeStatus(null);
    try {
      const res = await pullCloudSync(keyToUse, localData);
      if (!res.exists || !res.payload) {
        setE2eeError('Для этого ключа в облаке пока нет сохранённых данных.');
        return;
      }
      onRestoreData({
        ...localData,
        ...res.payload,
        recoveryKey: keyToUse,
        syncEnabled: true,
        usedEncryption: true,
      });
      if (res.updatedAt) setLastCloudTs(res.updatedAt);
      setConnectKeyInput('');
      setE2eeStatus(
        res.provider === 'reborn'
          ? 'Сейф ЕТИС REBORN подключён — темы, настройки и заметки синхронизированы!'
          : `Данные загружены из облака${res.deviceLabel ? ` (${res.deviceLabel})` : ''}!`,
      );
      emitPush('Облако подключено', 'Настройки, заметки и пары синхронизированы', 'success');
    } catch (err) {
      setE2eeError(err instanceof Error ? err.message : 'Не удалось расшифровать облачный сейф');
    } finally {
      setCloudBusy(false);
    }
  };

  const firstName = student.name.split(' ')[1] ?? student.name.split(' ')[0] ?? 'Студент';
  const initial = firstName.charAt(0).toUpperCase();

  const joinedLabel = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('ru-RU', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(new Date(localData.joinedAt));
    } catch {
      return 'Сегодня';
    }
  }, [localData.joinedAt]);

  const achievements = useMemo<AchievementItem[]>(() => {
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches;
    const customAccent =
      JSON.stringify(localData.settings.accent.lightColors) !==
        JSON.stringify(DEFAULT_ACCENT_CONFIG.lightColors) ||
      JSON.stringify(localData.settings.accent.darkColors) !==
        JSON.stringify(DEFAULT_ACCENT_CONFIG.darkColors);

    const list: AchievementItem[] = [
      {
        id: 'pioneer',
        emoji: '🛡️',
        title: 'ЕТИС EVOLVED',
        desc: isStandalone ? 'Установлено как PWA-приложение' : 'Запущен современный клиент ЕТИС',
        unlocked: true,
        featured: true,
      },
      {
        id: 'aesthete',
        emoji: '🎨',
        title: 'Эстет',
        desc: 'Настроены собственные цвета акцента или градиент',
        unlocked: customAccent,
      },
      {
        id: 'planner',
        emoji: '📝',
        title: 'Организатор',
        desc: 'Добавлена хотя бы одна заметка в дневник или своя пара',
        unlocked: localData.notes.length > 0 || localData.customPairs.length > 0,
      },
      {
        id: 'excellent',
        emoji: '🎓',
        title: 'Отличник',
        desc: 'Средний балл (GPA) 4.50 и выше',
        unlocked: overallGpa >= 4.5,
      },
      {
        id: 'crypto',
        emoji: '🔐',
        title: 'Криптограф',
        desc: 'Выполнен E2EE-бэкап настроек и заметок (AES-GCM-256)',
        unlocked: Boolean(localData.usedEncryption),
      },
      {
        id: 'calendar',
        emoji: '📅',
        title: 'Хранитель времени',
        desc: 'Импортирован внешний календарь .ics или график консультаций',
        unlocked: localData.icsEvents.length > 0 || localData.consultations.length > 0,
      },
    ];
    return list;
  }, [localData, overallGpa]);

  const unlockedCount = achievements.filter((a) => a.unlocked).length;

  const copyRecoveryKey = async () => {
    await navigator.clipboard.writeText(localData.recoveryKey);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 1800);
  };

  const handleExportE2ee = async (downloadFile: boolean) => {
    setE2eeError(null);
    setE2eeStatus(null);
    try {
      const token = await encryptE2EE(localData, localData.recoveryKey);
      onMarkEncrypted();
      if (downloadFile) {
        const blob = new Blob([token], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `etis-evolved-backup-${new Date().toISOString().slice(0, 10)}.e2ee.txt`;
        a.click();
        URL.revokeObjectURL(url);
        setE2eeStatus('Зашифрованный бэкап (AES-GCM-256) скачан файлом.');
      } else {
        await navigator.clipboard.writeText(token);
        setE2eeStatus('Зашифрованный токен скопирован в буфер обмена.');
      }
    } catch (err) {
      setE2eeError(err instanceof Error ? err.message : 'Ошибка шифрования');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestoreToken(await file.text());
  };

  const handleRestoreE2ee = async () => {
    setE2eeError(null);
    setE2eeStatus(null);
    if (!restoreToken.trim() || !restorePassphrase.trim()) {
      setE2eeError('Укажите зашифрованный токен и ключ восстановления');
      return;
    }
    try {
      const restored = await decryptE2EE<RebornLocalData>(
        restoreToken.trim(),
        restorePassphrase.trim(),
      );
      if (!restored || !restored.settings) {
        throw new Error('Некорректная структура бэкапа');
      }
      onRestoreData({
        ...localData,
        ...restored,
        recoveryKey: restorePassphrase.trim(),
        usedEncryption: true,
      });
      setRestoreToken('');
      setE2eeStatus('Данные успешно расшифрованы и восстановлены!');
    } catch {
      setE2eeError('Не удалось расшифровать бэкап — проверьте ключ восстановления и токен.');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className={`evolved-modal-shell ${mobileAtRoot ? 'mobile-at-root' : 'mobile-in-detail'}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-handle modal-sheet-handle" />

        <aside className="modal-sidebar">
          <div className="modal-sidebar-head-row">
            <div className="modal-pane-title-wrap">
              <button
                type="button"
                className="modal-subview-back modal-mobile-only"
                onClick={onClose}
                title="Назад"
              >
                <ArrowLeft size={21} />
              </button>
              <div className="modal-sidebar-title">Профиль</div>
            </div>
            <button
              type="button"
              className="modal-sheet-close-btn modal-mobile-only"
              onClick={onClose}
              title="Закрыть"
            >
              <X size={21} />
            </button>
          </div>
          <div className="modal-sidebar-list">
            <button
              type="button"
              className={`modal-nav-btn ${section === 'profile' ? 'active' : ''}`}
              onClick={() => {
                setSection('profile');
                setMobileAtRoot(false);
              }}
            >
              <span className="modal-nav-icon">
                <UserCircle size={20} weight={section === 'profile' ? 'fill' : 'regular'} />
              </span>
              <span className="modal-nav-label">Мой профиль</span>
              <CaretRight size={16} className="modal-nav-caret modal-mobile-only" />
            </button>
            <button
              type="button"
              className={`modal-nav-btn ${section === 'data' ? 'active' : ''}`}
              onClick={() => {
                setSection('data');
                setMobileAtRoot(false);
              }}
            >
              <span className="modal-nav-icon">
                <Database size={20} weight={section === 'data' ? 'fill' : 'regular'} />
              </span>
              <span className="modal-nav-label">Мои данные</span>
              <CaretRight size={16} className="modal-nav-caret modal-mobile-only" />
            </button>
          </div>
        </aside>

        <section className="modal-content-pane">
          <div className="modal-pane-header">
            <div className="modal-pane-title-wrap">
              <button
                type="button"
                className="modal-subview-back modal-mobile-only"
                onClick={() => setMobileAtRoot(true)}
                title="Назад к разделам"
              >
                <ArrowLeft size={21} />
              </button>
              <h3 className="modal-pane-title">
                {section === 'profile' ? 'Мой профиль' : 'Мои данные'}
              </h3>
            </div>
            <button
              type="button"
              className="modal-sheet-close-btn modal-mobile-close"
              onClick={onClose}
              title="Закрыть"
            >
              <X size={21} />
            </button>
          </div>

          {section === 'profile' && (
            <>
              <div className="profile-bento-card">
                <div className="profile-top-grid">
                  <div className="profile-tile">
                    <div className="profile-avatar-circle">{initial}</div>
                    <div style={{ fontWeight: 800, fontSize: '1.05rem' }}>Я {firstName}</div>
                    <div className="muted">Студент ПГНИУ</div>
                  </div>
                  <div className="profile-tile">
                    <Books size={24} color="var(--color-accent-primary)" />
                    <div style={{ fontSize: '0.73rem', fontWeight: 700, color: 'var(--color-text-secondary)', letterSpacing: '0.04em' }}>
                      {student.course <= 1 ? 'ЛИШЬ НАЧИНАЮ УЧИТЬСЯ' : `${student.course} КУРС ПГНИУ`}
                    </div>
                  </div>
                </div>

                <div className="profile-major-pill">
                  <Bank size={18} color="var(--color-accent-primary)" />
                  <span className="muted">изучаю</span>
                  <strong style={{ color: 'var(--color-accent-primary)' }}>{student.faculty}</strong>
                </div>

                <div className="profile-badges-grid">
                  {achievements
                    .slice()
                    .sort((a, b) => Number(b.unlocked) - Number(a.unlocked))
                    .slice(0, 3)
                    .map((a) => (
                      <div
                        key={a.id}
                        className={`profile-badge-tile ${a.featured ? 'featured' : ''}`}
                        style={!a.unlocked ? { opacity: 0.45 } : undefined}
                      >
                        <span style={{ fontSize: '1.35rem' }}>{a.emoji}</span>
                        <span>{a.title}</span>
                      </div>
                    ))}
                </div>
              </div>

              <div className="modal-group-card">
                <button
                  type="button"
                  className="modal-row"
                  style={{ width: '100%', border: 'none', background: 'transparent', cursor: 'pointer', textAlign: 'left' }}
                  onClick={() => setShowAllAchievements((v) => !v)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Trophy size={19} color="var(--color-accent-primary)" />
                    <span className="modal-row-title">
                      Все достижения ({unlockedCount} / {achievements.length})
                    </span>
                  </div>
                  <CaretRight
                    size={15}
                    color="var(--color-text-secondary)"
                    style={{
                      transform: showAllAchievements ? 'rotate(90deg)' : 'rotate(0deg)',
                      transition: 'transform 0.2s ease',
                    }}
                  />
                </button>

                {showAllAchievements &&
                  achievements.map((a) => (
                    <div key={a.id} className="modal-row" style={!a.unlocked ? { opacity: 0.55 } : undefined}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span style={{ fontSize: '1.2rem' }}>{a.emoji}</span>
                        <div>
                          <div className="modal-row-title">{a.title}</div>
                          <div className="modal-row-sub">{a.desc}</div>
                        </div>
                      </div>
                      <span className={`grade-badge ${a.unlocked ? 'g5' : 'pass'}`}>
                        {a.unlocked ? 'Открыто' : 'Закрыто'}
                      </span>
                    </div>
                  ))}
              </div>
            </>
          )}

          {section === 'data' && (
            <>
              <div className="modal-group-card">
                <div className="modal-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span className="data-icon-box" style={{ background: 'var(--color-green-soft)', color: 'var(--color-green)' }}>
                      <CloudCheck size={20} />
                    </span>
                    <div>
                      <div className="modal-row-title">Облачная E2EE-синхронизация</div>
                      <div className="modal-row-sub">
                        {localData.syncEnabled
                          ? lastCloudTs > 0
                            ? `${isRebornMasterKey(localData.recoveryKey) ? 'Совместим с ЕТИС REBORN' : 'Облако EVOLVED'} · ${new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(lastCloudTs))}`
                            : isRebornMasterKey(localData.recoveryKey)
                              ? 'Совместим с ЕТИС REBORN (E2EE AES-GCM-256)'
                              : 'Cloudflare KV · Zero-Knowledge AES-GCM-256'
                          : 'Синхронизация отключена (только локально)'}
                      </div>
                    </div>
                  </div>
                  {localData.syncEnabled && (
                    <button
                      type="button"
                      className="btn btn-gradient"
                      style={{ padding: '7px 12px', fontSize: '0.8rem' }}
                      disabled={cloudBusy}
                      onClick={handleCloudPush}
                    >
                      {cloudBusy ? '…' : 'В облако'}
                    </button>
                  )}
                </div>

                {localData.syncEnabled && (
                  <div className="modal-row">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                      <span className="data-icon-box" style={{ background: 'var(--color-blue-soft)', color: 'var(--color-accent-primary)' }}>
                        <Key size={19} />
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div className="muted" style={{ fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.04em' }}>
                          ВАШ КЛЮЧ ВОССТАНОВЛЕНИЯ
                        </div>
                        <div
                          style={{
                            fontWeight: 700,
                            fontSize: '0.84rem',
                            filter: revealKey ? 'none' : 'blur(4px)',
                            userSelect: revealKey ? 'text' : 'none',
                            wordBreak: 'break-all',
                          }}
                        >
                          {localData.recoveryKey}
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="btn"
                        style={{ padding: 8 }}
                        onClick={() => setRevealKey((v) => !v)}
                        title={revealKey ? 'Скрыть ключ' : 'Показать ключ'}
                      >
                        {revealKey ? <EyeSlash size={15} /> : <Eye size={15} />}
                      </button>
                      <button type="button" className="btn" style={{ padding: 8 }} onClick={copyRecoveryKey} title="Копировать ключ">
                        {copiedKey ? <Check size={15} color="var(--color-green)" /> : <Copy size={15} />}
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  className="modal-row modal-row-clickable"
                  onClick={() => setE2eePanelOpen((v) => !v)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span className="data-icon-box" style={{ background: 'var(--color-blue-soft)', color: 'var(--color-accent-primary)' }}>
                      <LockSimple size={19} />
                    </span>
                    <div>
                      <div className="modal-row-title">Экспорт и перенос данных (E2EE)</div>
                      <div className="modal-row-sub">Сохранить или восстановить зашифрованный бэкап</div>
                    </div>
                  </div>
                  <CaretRight
                    size={15}
                    color="var(--color-text-secondary)"
                    style={{ transform: e2eePanelOpen ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }}
                  />
                </button>

                {e2eePanelOpen && (
                  <div style={{ padding: '12px 16px 16px', display: 'flex', flexDirection: 'column', gap: 10, borderTop: '1px solid var(--color-divider)' }}>
                    <div className="pair-modal-label">ОБЛАЧНАЯ СИНХРОНИЗАЦИЯ МЕЖДУ УСТРОЙСТВАМИ:</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      <button type="button" className="btn btn-gradient" disabled={cloudBusy} onClick={handleCloudPush}>
                        <UploadSimple size={15} /> {cloudBusy ? 'Синхронизация…' : 'Сохранить в облако'}
                      </button>
                      <button type="button" className="btn" disabled={cloudBusy} onClick={() => handleCloudPull()}>
                        <DownloadSimple size={15} /> Загрузить из облака
                      </button>
                    </div>

                    <div style={{ display: 'flex', gap: 8 }}>
                      <input
                        className="input"
                        placeholder="Ключ ЕТИС REBORN (XXXXX-XXXXX-...) или EVLD-..."
                        value={connectKeyInput}
                        onChange={(e) => setConnectKeyInput(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-gradient"
                        disabled={cloudBusy || !connectKeyInput.trim()}
                        onClick={() => handleCloudPull(connectKeyInput)}
                      >
                        Подключить
                      </button>
                    </div>

                    <div className="pair-modal-label" style={{ marginTop: 6 }}>ОФФЛАЙН-БЭКАП (ФАЙЛ / ТОКЕН):</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      <button type="button" className="btn" onClick={() => handleExportE2ee(true)}>
                        <DownloadSimple size={15} /> Скачать E2EE-файл
                      </button>
                      <button type="button" className="btn" onClick={() => handleExportE2ee(false)}>
                        <Copy size={15} /> Копировать токен
                      </button>
                      <button type="button" className="btn" onClick={onRegenerateKey}>
                        Новый ключ
                      </button>
                    </div>

                    <div className="pair-modal-label" style={{ marginTop: 4 }}>ВОССТАНОВЛЕНИЕ ИЗ ФАЙЛА/ТОКЕНА:</div>
                    <input
                      className="input"
                      placeholder="Ключ восстановления (EVLD-...)"
                      value={restorePassphrase}
                      onChange={(e) => setRestorePassphrase(e.target.value)}
                    />
                    <textarea
                      className="textarea"
                      rows={3}
                      placeholder="Вставьте токен ETIS-E2EE-v1:... или выберите файл"
                      value={restoreToken}
                      onChange={(e) => setRestoreToken(e.target.value)}
                    />
                    <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                      <label className="btn">
                        <UploadSimple size={15} /> Загрузить файл
                        <input type="file" accept=".txt,.e2ee" hidden onChange={handleImportFile} />
                      </label>
                      <button type="button" className="btn btn-gradient" onClick={handleRestoreE2ee}>
                        Расшифровать и восстановить
                      </button>
                    </div>

                    {e2eeStatus && <div style={{ color: 'var(--color-green)', fontSize: '0.84rem', fontWeight: 600 }}>{e2eeStatus}</div>}
                    {e2eeError && <div style={{ color: 'var(--color-red)', fontSize: '0.84rem' }}>{e2eeError}</div>}
                  </div>
                )}

                <button
                  type="button"
                  className="modal-row modal-row-clickable"
                  onClick={() => onToggleSync(!localData.syncEnabled)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span className="data-icon-box" style={{ background: 'var(--color-red-soft)', color: 'var(--color-red)' }}>
                      <SignOut size={19} />
                    </span>
                    <div>
                      <div className="modal-row-title" style={{ color: 'var(--color-red)' }}>
                        {localData.syncEnabled ? 'Отключить шифрование' : 'Включить шифрование'}
                      </div>
                      <div className="modal-row-sub">
                        {localData.syncEnabled ? 'Скрыть ключ восстановления' : 'Активировать ключ AES-GCM-256'}
                      </div>
                    </div>
                  </div>
                </button>
              </div>

              <div className="muted" style={{ padding: '0 6px', fontSize: '0.78rem', lineHeight: 1.45 }}>
                Шифрование выполняется полностью в браузере (AES-GCM-256). Логин и пароль от ЕТИС никогда не попадают в бэкап.
              </div>

              <div className="modal-group-card">
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Дата присоединения</div>
                    <div className="modal-row-sub">ЕТИС EVOLVED установлен: {joinedLabel}</div>
                  </div>
                </div>
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Свои пары</div>
                    <div className="modal-row-sub">Сохранено: <strong>{localData.customPairs.length}</strong></div>
                  </div>
                  {localData.customPairs.length > 0 && (
                    <button className="btn" style={{ padding: 8, background: 'var(--color-red-soft)', color: 'var(--color-red)' }} onClick={onClearCustomPairs}>
                      <Trash size={15} />
                    </button>
                  )}
                </div>
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Заметки и ДЗ</div>
                    <div className="modal-row-sub">Сохранено: <strong>{localData.notes.length}</strong></div>
                  </div>
                  {localData.notes.length > 0 && (
                    <button className="btn" style={{ padding: 8, background: 'var(--color-red-soft)', color: 'var(--color-red)' }} onClick={onClearNotes} title="Очистить заметки">
                      <Trash size={15} />
                    </button>
                  )}
                </div>
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">История оценок</div>
                    <div className="modal-row-sub">Записей в сессиях: <strong>{marksCount}</strong></div>
                  </div>
                </div>
                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Оффлайн-кэш ЕТИС</div>
                    <div className="modal-row-sub">
                      Кэшировано разделов/недель: <strong>{cacheStats.entries}</strong> ({cacheStats.sizeKb} КБ)
                    </div>
                  </div>
                  {cacheStats.entries > 0 && (
                    <button
                      className="btn"
                      style={{ padding: 8, background: 'var(--color-red-soft)', color: 'var(--color-red)' }}
                      onClick={() => {
                        clearAllOfflineCache();
                        setCacheStats(getOfflineCacheStats());
                      }}
                      title="Очистить оффлайн-кэш"
                    >
                      <Trash size={15} />
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

/* ==================== ОКНО ДНЕВНИКА (РЕАЛЬНАЯ ФИЛЬТРАЦИЯ ПО НЕДЕЛЯМ/ДНЯМ + РЕДАКТИРОВАНИЕ!) ==================== */
interface DiaryModalProps {
  notes: DiaryNote[];
  currentWeek: number;
  firstWeek?: number;
  lastWeek?: number;
  dateRange: string;
  onAddNote: (note: Omit<DiaryNote, 'id' | 'done' | 'createdAt'>) => void;
  onUpdateNote: (id: string, patch: Partial<Omit<DiaryNote, 'id' | 'createdAt'>>) => void;
  onToggleNote: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onClose: () => void;
}

const SHORT_DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

export function DiaryModal({
  notes,
  currentWeek,
  firstWeek = 1,
  lastWeek = 18,
  dateRange,
  onAddNote,
  onUpdateNote,
  onToggleNote,
  onDeleteNote,
  onClose,
}: DiaryModalProps) {
  const todayDayIdx = (new Date().getDay() + 6) % 7; // 0 = Пн ... 6 = Вс
  const [section, setSection] = useState<'tasks' | 'deadlines'>('tasks');
  const [mobileAtRoot, setMobileAtRoot] = useState(true);
  const [selectedWeek, setSelectedWeek] = useState(currentWeek);
  const [selectedDayIdx, setSelectedDayIdx] = useState<number | 'all'>('all');
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [details, setDetails] = useState('');
  const [dueDate, setDueDate] = useState('');

  const miniWeeks = useMemo(() => {
    const start = Math.max(1, firstWeek);
    const end = Math.max(start, lastWeek);
    return Array.from({ length: end - start + 1 }, (_, i) => start + i);
  }, [firstWeek, lastWeek]);

  // Заметки, относящиеся к выбранной неделе (или без привязки к неделе)
  const weekNotes = useMemo(
    () => notes.filter((n) => n.week === undefined || n.week === selectedWeek),
    [notes, selectedWeek],
  );

  // Реальный счётчик активных задач по каждому дню недели
  const countByDay = useMemo(() => {
    const counts = [0, 0, 0, 0, 0, 0, 0];
    for (const n of weekNotes) {
      if (n.done) continue;
      if (typeof n.dayIdx === 'number' && n.dayIdx >= 0 && n.dayIdx <= 6) {
        counts[n.dayIdx] += 1;
      }
    }
    return counts;
  }, [weekNotes]);

  const displayedNotes = useMemo(() => {
    if (selectedDayIdx === 'all') return weekNotes;
    return weekNotes.filter((n) => n.dayIdx === selectedDayIdx);
  }, [weekNotes, selectedDayIdx]);

  const sortedDeadlines = useMemo(
    () =>
      [...notes].sort((a, b) => {
        if (a.done !== b.done) return a.done ? 1 : -1;
        return (a.dueDate || '9999').localeCompare(b.dueDate || '9999');
      }),
    [notes],
  );

  const openNewForm = () => {
    setEditingId(null);
    setSubject('');
    setText('');
    setDetails('');
    setDueDate('');
    setAdding(true);
  };

  const openEditForm = (n: DiaryNote) => {
    setEditingId(n.id);
    setSubject(n.subject);
    setText(n.text);
    setDetails(n.details ?? '');
    setDueDate(n.dueDate);
    setAdding(true);
  };

  const submitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    if (editingId) {
      onUpdateNote(editingId, {
        subject: subject.trim() || 'Общее задание',
        text: text.trim(),
        details: details.trim() || undefined,
        dueDate: dueDate.trim() || 'Без срока',
      });
    } else {
      onAddNote({
        subject: subject.trim() || 'Общее задание',
        text: text.trim(),
        details: details.trim() || undefined,
        dueDate: dueDate.trim() || 'Без срока',
        week: selectedWeek,
        dayIdx: selectedDayIdx === 'all' ? todayDayIdx : selectedDayIdx,
      });
    }
    setEditingId(null);
    setSubject('');
    setText('');
    setDetails('');
    setDueDate('');
    setAdding(false);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className={`evolved-modal-shell ${mobileAtRoot ? 'mobile-at-root' : 'mobile-in-detail'}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-handle modal-sheet-handle" />

        <aside className="modal-sidebar">
          <div className="modal-sidebar-head-row">
            <div className="modal-pane-title-wrap">
              <button
                type="button"
                className="modal-subview-back modal-mobile-only"
                onClick={onClose}
                title="Назад"
              >
                <ArrowLeft size={21} />
              </button>
              <div className="modal-sidebar-title">Дневник</div>
            </div>
            <button
              type="button"
              className="modal-sheet-close-btn modal-mobile-only"
              onClick={onClose}
              title="Закрыть"
            >
              <X size={21} />
            </button>
          </div>
          <div className="modal-sidebar-list">
            <button
              type="button"
              className={`modal-nav-btn ${section === 'tasks' ? 'active' : ''}`}
              onClick={() => {
                setSection('tasks');
                setMobileAtRoot(false);
              }}
            >
              <span className="modal-nav-icon">
                <CheckSquare size={20} weight={section === 'tasks' ? 'fill' : 'regular'} />
              </span>
              <span className="modal-nav-label">Задания</span>
              <CaretRight size={16} className="modal-nav-caret modal-mobile-only" />
            </button>
            <button
              type="button"
              className={`modal-nav-btn ${section === 'deadlines' ? 'active' : ''}`}
              onClick={() => {
                setSection('deadlines');
                setMobileAtRoot(false);
              }}
            >
              <span className="modal-nav-icon">
                <Alarm size={20} weight={section === 'deadlines' ? 'fill' : 'regular'} />
              </span>
              <span className="modal-nav-label">Дедлайны</span>
              <CaretRight size={16} className="modal-nav-caret modal-mobile-only" />
            </button>
          </div>
        </aside>

        <section className="modal-content-pane">
          <div className="modal-pane-header">
            <div className="modal-pane-title-wrap">
              <button
                type="button"
                className="modal-subview-back modal-mobile-only"
                onClick={() => setMobileAtRoot(true)}
                title="Назад к разделам"
              >
                <ArrowLeft size={21} />
              </button>
              <h3 className="modal-pane-title">
                {section === 'tasks' ? 'Задания' : 'Дедлайны'}
              </h3>
            </div>
            <button
              type="button"
              className="modal-sheet-close-btn modal-mobile-close"
              onClick={onClose}
              title="Закрыть"
            >
              <X size={21} />
            </button>
          </div>

          {section === 'tasks' && (
            <>
              {/* 1-я капсула: реальные недели + дата */}
              <div className="week-bar-unified">
                <div className="week-capsule-inner">
                  {miniWeeks.map((w, idx) => {
                    const showSep =
                      idx > 0 && w !== selectedWeek && miniWeeks[idx - 1] !== selectedWeek;
                    return (
                      <div key={w} style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
                        {showSep && <span className="week-sep" />}
                        <button
                          className={`week-btn ${w === selectedWeek ? 'active' : ''} ${w === currentWeek && w !== selectedWeek ? 'is-current-week' : ''}`}
                          onClick={() => setSelectedWeek(w)}
                        >
                          {w}
                        </button>
                      </div>
                    );
                  })}
                </div>
                {dateRange && <div className="week-date-chip">{dateRange}</div>}
              </div>

              {/* 2-я капсула: Все + Пн..Вс с реальными счётчиками + кнопка + */}
              <div className="week-bar-unified">
                <div className="week-capsule-inner" style={{ justifyContent: 'space-between' }}>
                  <button
                    className={`week-btn ${selectedDayIdx === 'all' ? 'active' : ''}`}
                    onClick={() => setSelectedDayIdx('all')}
                  >
                    Все
                  </button>
                  {SHORT_DAYS.map((dayName, idx) => {
                    const isActive = idx === selectedDayIdx;
                    const count = countByDay[idx];
                    return (
                      <button
                        key={dayName}
                        className={`week-btn ${isActive ? 'active' : ''} ${idx === todayDayIdx && !isActive ? 'is-current-week' : ''}`}
                        style={{ flex: 1, gap: 4 }}
                        onClick={() => setSelectedDayIdx(idx)}
                      >
                        <span>{dayName}</span>
                        {count > 0 && (
                          <span
                            style={{
                              fontSize: '0.68rem',
                              padding: '1px 5px',
                              borderRadius: 999,
                              background: isActive ? 'rgba(255,255,255,0.28)' : 'var(--color-accent-active)',
                              color: isActive ? '#fff' : 'var(--color-accent-primary)',
                            }}
                          >
                            {count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <button
                  className="week-more-btn"
                  style={{ background: 'var(--accent-gradient)', color: '#ffffff' }}
                  onClick={() => (adding ? setAdding(false) : openNewForm())}
                  title="Новое задание"
                >
                  <Plus size={17} weight="bold" />
                </button>
              </div>

              {adding && (
                <form className="diary-task-card" onSubmit={submitForm}>
                  <div className="modal-row-title" style={{ fontSize: '0.86rem' }}>
                    {editingId ? 'Редактирование задания' : 'Новое задание'}
                  </div>
                  <input
                    className="input"
                    style={{ background: 'var(--color-input)', boxShadow: 'none' }}
                    placeholder="Предмет"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                  />
                  <input
                    className="input"
                    style={{ background: 'var(--color-input)', boxShadow: 'none' }}
                    placeholder="Текст задания…"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    required
                    autoFocus
                  />
                  <textarea
                    className="textarea"
                    style={{ background: 'var(--color-input)', boxShadow: 'none' }}
                    rows={2}
                    placeholder="Подробности / ссылки (необязательно)…"
                    value={details}
                    onChange={(e) => setDetails(e.target.value)}
                  />
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      className="input"
                      style={{ background: 'var(--color-input)', boxShadow: 'none' }}
                      placeholder="Срок (напр. 2026-12-10 17:00)"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                    />
                    <button type="submit" className="btn btn-gradient">
                      {editingId ? 'Обновить' : 'Сохранить'}
                    </button>
                  </div>
                </form>
              )}

              {displayedNotes.length === 0 ? (
                <div className="diary-task-card muted" style={{ textAlign: 'center', padding: 24 }}>
                  {selectedDayIdx === 'all'
                    ? 'На выбранной неделе заданий нет — нажмите «+», чтобы добавить.'
                    : `На ${SHORT_DAYS[selectedDayIdx]} заданий нет — нажмите «+» или выберите «Все».`}
                </div>
              ) : (
                displayedNotes.map((n) => (
                  <article key={n.id} className="diary-task-card" style={{ opacity: n.done ? 0.55 : 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <span className="diary-subject-tag">{n.subject}</span>
                      {n.carryOver && (
                        <span className="muted" style={{ fontSize: '0.72rem' }}>↻ на след. пару</span>
                      )}
                    </div>
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: '0.94rem',
                        textDecoration: n.done ? 'line-through' : 'none',
                      }}
                    >
                      {n.text}
                    </div>
                    {n.details && (
                      <div className="muted" style={{ fontSize: '0.84rem', whiteSpace: 'pre-wrap' }}>
                        {n.details}
                      </div>
                    )}
                    <div className="diary-task-footer">
                      <span className="muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <CalendarBlank size={15} />
                        Срок: {n.dueDate}
                      </span>

                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontWeight: 600 }}>
                          <input
                            type="checkbox"
                            checked={n.done}
                            onChange={() => onToggleNote(n.id)}
                          />
                          <span>Сдано</span>
                        </label>
                        <button
                          type="button"
                          style={{ border: 'none', background: 'transparent', color: 'var(--color-text-secondary)', cursor: 'pointer', padding: 3 }}
                          onClick={() => openEditForm(n)}
                          title="Редактировать"
                        >
                          <PencilSimple size={16} />
                        </button>
                        <button
                          type="button"
                          style={{ border: 'none', background: 'transparent', color: 'var(--color-red)', cursor: 'pointer', padding: 3 }}
                          onClick={() => onDeleteNote(n.id)}
                          title="Удалить"
                        >
                          <Trash size={16} />
                        </button>
                      </div>
                    </div>
                  </article>
                ))
              )}
            </>
          )}

          {section === 'deadlines' && (
            <div className="modal-group-card">
              {sortedDeadlines.length === 0 ? (
                <div className="modal-row muted">Активных дедлайнов нет</div>
              ) : (
                sortedDeadlines.map((n) => (
                  <div key={n.id} className="modal-row">
                    <div>
                      <div className="modal-row-title" style={{ textDecoration: n.done ? 'line-through' : 'none' }}>
                        {n.text}
                      </div>
                      <div className="modal-row-sub">
                        {n.subject} · Срок: {n.dueDate}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <button className="btn" onClick={() => onToggleNote(n.id)}>
                        {n.done ? 'Вернуть' : 'Сдано'}
                      </button>
                      <button className="btn" style={{ padding: 7, color: 'var(--color-red)' }} onClick={() => onDeleteNote(n.id)}>
                        <Trash size={15} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
