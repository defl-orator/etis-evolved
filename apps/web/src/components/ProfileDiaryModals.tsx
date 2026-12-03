import { useMemo, useState } from 'react';
import {
  Alarm,
  ArrowBendDownLeft,
  ArrowLeft,
  Bank,
  BookOpen,
  Books,
  CalendarBlank,
  CaretRight,
  Check,
  CheckCircle,
  CheckSquare,
  Clock,
  Cloud,
  CloudCheck,
  Copy,
  Database,
  Desktop,
  DeviceMobile,
  DownloadSimple,
  Key,
  LockSimple,
  PencilSimple,
  Plus,
  SignOut,
  SlidersHorizontal,
  Trash,
  Trophy,
  UploadSimple,
  UserCircle,
  X,
} from '@phosphor-icons/react';
import type { DiaryNote, StudentInfo } from '@etis-pwa/core';
import {
  DEFAULT_SYNC_PREFS,
  type RebornLocalData,
  type SyncPreferences,
} from '../features/store';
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

function IosSwitch({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="ios-switch" onClick={(e) => e.stopPropagation()}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="ios-slider" />
    </label>
  );
}

function detectCurrentDevice(): { title: string; os: string; isMobile: boolean } {
  const ua = navigator.userAgent || '';
  const isMobile = /iPhone|iPad|iPod|Android|Mobile/i.test(ua);
  const os = /iPhone|iPad|iPod/i.test(ua)
    ? 'iOS'
    : /Android/i.test(ua)
      ? 'Android'
      : /Mac OS X/i.test(ua)
        ? 'macOS'
        : /Windows/i.test(ua)
          ? 'Windows'
          : 'Linux';
  const browser = /Firefox/i.test(ua)
    ? 'Firefox'
    : /Edg/i.test(ua)
      ? 'Edge'
      : /YaBrowser/i.test(ua)
        ? 'Yandex'
        : /Chrome|CriOS/i.test(ua)
          ? 'Chrome'
          : /Safari/i.test(ua)
            ? 'Safari'
            : 'Browser';
  return {
    title: `${isMobile ? 'Смартфон' : 'ПК'} (${browser})`,
    os,
    isMobile,
  };
}

function formatShortDate(isoOrTs: string | number): string {
  try {
    const d = new Date(isoOrTs);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yy = String(d.getFullYear()).slice(-2);
    return `${dd}.${mm}.${yy}`;
  } catch {
    return '';
  }
}

/* ==================== ОКНО ПРОФИЛЯ (Reborn: Достижения + E2EE + Настройки синхронизации) ==================== */
interface ProfileModalProps {
  student: StudentInfo;
  localData: RebornLocalData;
  marksCount: number;
  overallGpa: number;
  onClearNotes: () => void;
  onClearCustomPairs: () => void;
  onToggleSync: (enabled: boolean) => void;
  onUpdateSyncPrefs: (patch: Partial<SyncPreferences>) => void;
  onRegenerateKey: () => void;
  onMarkEncrypted: () => void;
  onRestoreData: (restored: RebornLocalData) => void;
  onBackToDrawer?: () => void;
  onClose: () => void;
}

interface AchievementItem {
  id: string;
  emoji: string;
  title: string;
  desc: string;
  unlocked: boolean;
  unlockedDate?: string;
  featured?: boolean;
}

const SYNC_PREF_ROWS: { key: keyof SyncPreferences; title: string; sub: string }[] = [
  { key: 'customPairs', title: 'Свои пары', sub: 'Синхронизация созданных вручную занятий' },
  { key: 'notes', title: 'Заметки и ДЗ', sub: 'Синхронизация заметок, ДЗ и важных пар' },
  { key: 'diary', title: 'Дневник и дедлайны', sub: 'Синхронизация задач, дедлайнов и напоминаний' },
  { key: 'theme', title: 'Цветовая тема', sub: 'Синхронизация палитры, градиентов и режима темы' },
  { key: 'uiSettings', title: 'Настройки интерфейса', sub: 'Синхронизация настроек (окна, сокращения и т.д.)' },
  { key: 'marksHistory', title: 'История оценок', sub: 'Синхронизация баллов в семестрах и сессиях' },
  { key: 'consultations', title: 'Файлы консультаций', sub: 'Синхронизация загруженных DOCX-календарей' },
];

export function ProfileModal({
  student,
  localData,
  marksCount,
  overallGpa,
  onClearNotes,
  onClearCustomPairs,
  onToggleSync,
  onUpdateSyncPrefs,
  onRegenerateKey,
  onMarkEncrypted,
  onRestoreData,
  onBackToDrawer,
  onClose,
}: ProfileModalProps) {
  const [section, setSection] = useState<'profile' | 'data'>('profile');
  const [subView, setSubView] = useState<'none' | 'achievements' | 'sync'>('none');
  const [mobileAtRoot, setMobileAtRoot] = useState(true);
  const [copiedKey, setCopiedKey] = useState(false);
  const [revealKey, setRevealKey] = useState(false);

  // Облачная синхронизация и оффлайн-бэкап
  const [backupOpen, setBackupOpen] = useState(false);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [connectKeyInput, setConnectKeyInput] = useState('');
  const [lastCloudTs, setLastCloudTs] = useState(() => getLastCloudSyncTs());
  const [restoreToken, setRestoreToken] = useState('');
  const [restorePassphrase, setRestorePassphrase] = useState(localData.recoveryKey);
  const [e2eeStatus, setE2eeStatus] = useState<string | null>(null);
  const [e2eeError, setE2eeError] = useState<string | null>(null);
  const [cacheStats, setCacheStats] = useState(() => getOfflineCacheStats());

  const currentDevice = useMemo(() => detectCurrentDevice(), []);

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
          : 'Зашифрованный снимок отправлен в облако (Cloudflare KV)!',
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

  const joinedShort = useMemo(() => formatShortDate(localData.joinedAt), [localData.joinedAt]);
  const todayShort = useMemo(() => formatShortDate(Date.now()), []);

  const achievements = useMemo<AchievementItem[]>(() => {
    const daysSinceJoin = Math.max(
      1,
      Math.floor((Date.now() - new Date(localData.joinedAt).getTime()) / (1000 * 60 * 60 * 24)) + 1,
    );
    const customAccent =
      JSON.stringify(localData.settings.accent.lightColors) !==
        JSON.stringify(DEFAULT_ACCENT_CONFIG.lightColors) ||
      JSON.stringify(localData.settings.accent.darkColors) !==
        JSON.stringify(DEFAULT_ACCENT_CONFIG.darkColors);

    return [
      {
        id: 'novice',
        emoji: '🌱',
        title: 'Новичок',
        desc: 'Первый вход в личный кабинет ЕТИС',
        unlocked: true,
        unlockedDate: joinedShort,
        featured: true,
      },
      {
        id: 'observer',
        emoji: '🕵️',
        title: 'Наблюдатель',
        desc: 'Посещать ЕТИС более 3 дней',
        unlocked: daysSinceJoin >= 3,
        unlockedDate: daysSinceJoin >= 3 ? todayShort : undefined,
      },
      {
        id: 'notetaker',
        emoji: '📝',
        title: 'Заметочник',
        desc: 'Создать хотя бы одну заметку или домашнее задание',
        unlocked: localData.notes.length >= 1,
        unlockedDate: localData.notes[0]?.createdAt
          ? formatShortDate(localData.notes[0].createdAt)
          : undefined,
      },
      {
        id: 'builder',
        emoji: '✏️',
        title: 'Конструктор',
        desc: 'Добавить собственное занятие в расписание',
        unlocked: localData.customPairs.length >= 1,
        unlockedDate: localData.customPairs.length >= 1 ? todayShort : undefined,
      },
      {
        id: 'excellent',
        emoji: '📚',
        title: 'Отличник',
        desc: 'Достичь среднего балла в дипломе 4.5 или выше',
        unlocked: overallGpa >= 4.5,
        unlockedDate: overallGpa >= 4.5 ? todayShort : undefined,
      },
      {
        id: 'aesthete',
        emoji: '🎨',
        title: 'Эстет',
        desc: 'Настроить собственные цвета акцента или градиент',
        unlocked: customAccent,
        unlockedDate: customAccent ? todayShort : undefined,
      },
      {
        id: 'writer',
        emoji: '✍️',
        title: 'Писатель',
        desc: 'Написать 5 или более заметок или ДЗ для предметов',
        unlocked: localData.notes.length >= 5,
        unlockedDate: localData.notes.length >= 5 ? todayShort : undefined,
      },
      {
        id: 'schedule-master',
        emoji: '📅',
        title: 'Свой график',
        desc: 'Создать в расписании не менее 5 собственных занятий',
        unlocked: localData.customPairs.length >= 5,
        unlockedDate: localData.customPairs.length >= 5 ? todayShort : undefined,
      },
      {
        id: 'researcher',
        emoji: '🧐',
        title: 'Исследователь',
        desc: 'Накопить историю из 50 или более оценок в архиве',
        unlocked: marksCount >= 50,
        unlockedDate: marksCount >= 50 ? todayShort : undefined,
      },
      {
        id: 'crypto',
        emoji: '🔐',
        title: 'Криптограф',
        desc: 'Выполнить E2EE-синхронизацию (AES-GCM-256)',
        unlocked: Boolean(localData.usedEncryption),
        unlockedDate: localData.usedEncryption ? todayShort : undefined,
      },
    ];
  }, [localData, overallGpa, marksCount, joinedShort, todayShort]);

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

  const paneTitle =
    subView === 'achievements'
      ? 'Мои достижения'
      : subView === 'sync'
        ? 'Настройки синхронизации'
        : section === 'profile'
          ? 'Мой профиль'
          : 'Мои данные';

  const lastOnlineLabel = useMemo(() => {
    const ts = lastCloudTs > 0 ? lastCloudTs : Date.now();
    try {
      return new Intl.DateTimeFormat('ru-RU', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(ts));
    } catch {
      return 'сейчас';
    }
  }, [lastCloudTs]);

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
                onClick={onBackToDrawer ?? onClose}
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
                setSubView('none');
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
                setSubView('none');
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
              {subView !== 'none' ? (
                <button
                  type="button"
                  className="modal-subview-back"
                  onClick={() => setSubView('none')}
                  title="Назад"
                >
                  <ArrowLeft size={21} />
                </button>
              ) : (
                <button
                  type="button"
                  className="modal-subview-back modal-mobile-only"
                  onClick={() => setMobileAtRoot(true)}
                  title="Назад к разделам"
                >
                  <ArrowLeft size={21} />
                </button>
              )}
              <h3 className="modal-pane-title">{paneTitle}</h3>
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

          {section === 'profile' && subView === 'none' && (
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
                  className="modal-row modal-row-clickable"
                  onClick={() => setSubView('achievements')}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Trophy size={19} color="var(--color-accent-primary)" />
                    <span className="modal-row-title">
                      Все достижения ({unlockedCount} / {achievements.length})
                    </span>
                  </div>
                  <CaretRight size={16} color="var(--color-text-secondary)" />
                </button>
              </div>
            </>
          )}

          {section === 'profile' && subView === 'achievements' && (
            <div className="achievements-cards-list">
              {achievements.map((a) => (
                <div
                  key={a.id}
                  className={`achievement-card-item ${a.unlocked ? 'unlocked' : 'locked'}`}
                >
                  <div className="achievement-emoji-circle">{a.emoji}</div>
                  <div className="achievement-info">
                    <div className="achievement-title">{a.title}</div>
                    <div className="achievement-desc">{a.desc}</div>
                  </div>
                  <div className="achievement-status">
                    {a.unlocked ? (
                      <>
                        {a.unlockedDate && <span className="achievement-date">{a.unlockedDate}</span>}
                        <CheckCircle size={22} color="var(--color-green)" />
                      </>
                    ) : (
                      <LockSimple size={20} color="var(--color-text-secondary)" />
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {section === 'data' && subView === 'none' && (
            <>
              <div className="modal-group-card">
                <div className="modal-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span className="data-icon-box" style={{ background: 'var(--color-green-soft)', color: 'var(--color-green)' }}>
                      <CloudCheck size={20} />
                    </span>
                    <div>
                      <div className="modal-row-title">Сквозное шифрование (E2EE)</div>
                      <div className="modal-row-sub">
                        {localData.syncEnabled
                          ? isRebornMasterKey(localData.recoveryKey)
                            ? 'Совместим с ЕТИС REBORN · AES-GCM 256'
                            : 'Данные зашифрованы ключом AES-GCM 256'
                          : 'Синхронизация отключена (только на этом устройстве)'}
                      </div>
                    </div>
                  </div>
                </div>

                {localData.syncEnabled && (
                  <div className="modal-row">
                    <div
                      style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, cursor: 'pointer' }}
                      onClick={() => setRevealKey((v) => !v)}
                      title={revealKey ? 'Нажмите, чтобы скрыть' : 'Нажмите, чтобы показать ключ'}
                    >
                      <span className="data-icon-box" style={{ background: 'var(--color-blue-soft)', color: 'var(--color-accent-primary)' }}>
                        <Key size={19} />
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div className="muted" style={{ fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.04em' }}>
                          КЛЮЧ ВОССТАНОВЛЕНИЯ
                        </div>
                        <div className={`key-blur-text ${revealKey ? 'revealed' : ''}`}>
                          {localData.recoveryKey}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="round-icon-btn"
                      onClick={copyRecoveryKey}
                      title="Копировать ключ"
                    >
                      {copiedKey ? <Check size={17} color="var(--color-green)" /> : <Copy size={17} />}
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  className="modal-row modal-row-clickable"
                  onClick={() => setSubView('sync')}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span className="data-icon-box" style={{ background: 'var(--color-blue-soft)', color: 'var(--color-accent-primary)' }}>
                      <SlidersHorizontal size={19} />
                    </span>
                    <div>
                      <div className="modal-row-title">Настройки синхронизации</div>
                      <div className="modal-row-sub">Управление устройствами и типами данных</div>
                    </div>
                  </div>
                  <CaretRight size={16} color="var(--color-text-secondary)" />
                </button>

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
                        {localData.syncEnabled ? 'Отключить синхронизацию' : 'Включить синхронизацию'}
                      </div>
                      <div className="modal-row-sub">
                        {localData.syncEnabled
                          ? 'Удалить мастер-ключ с этого браузера'
                          : 'Активировать облачное шифрование AES-GCM 256'}
                      </div>
                    </div>
                  </div>
                </button>
              </div>

              <div className="muted" style={{ padding: '0 6px', fontSize: '0.8rem', lineHeight: 1.45 }}>
                Синхронизация позволяет переносить ваши пары, заметки и цветовые темы между устройствами в зашифрованном виде. Логин и пароли в облако не отправляются.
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
                    <div className="stats-cloud-meta">
                      <DownloadSimple size={15} />
                      <span>+</span>
                      <Cloud size={15} color="var(--color-accent-primary)" />
                      <strong>{localData.customPairs.length}</strong>
                    </div>
                  </div>
                  {localData.customPairs.length > 0 && (
                    <button
                      type="button"
                      className="round-icon-btn danger"
                      onClick={onClearCustomPairs}
                      title="Очистить свои пары"
                    >
                      <Trash size={16} />
                    </button>
                  )}
                </div>

                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Заметки и ДЗ</div>
                    <div className="stats-cloud-meta">
                      <DownloadSimple size={15} />
                      <span>{localData.notes.length}</span>
                      <Cloud size={15} color="var(--color-accent-primary)" style={{ marginLeft: 8 }} />
                      <strong>{localData.syncEnabled ? localData.notes.length : 0}</strong>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {localData.syncEnabled && (
                      <button
                        type="button"
                        className="round-icon-btn accent"
                        disabled={cloudBusy}
                        onClick={handleCloudPush}
                        title="Отправить заметки в облако"
                      >
                        <ArrowBendDownLeft size={16} />
                      </button>
                    )}
                    {localData.notes.length > 0 && (
                      <button
                        type="button"
                        className="round-icon-btn danger"
                        onClick={onClearNotes}
                        title="Очистить заметки"
                      >
                        <Trash size={16} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">История оценок</div>
                    <div className="stats-cloud-meta">
                      <DownloadSimple size={15} />
                      <span>+</span>
                      <Cloud size={15} color="var(--color-accent-primary)" />
                      <strong>{marksCount}</strong>
                    </div>
                  </div>
                </div>

                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Оффлайн-кэш</div>
                    <div className="stats-cloud-meta">
                      <DownloadSimple size={15} />
                      <span>
                        {cacheStats.entries > 0
                          ? `Сохранён (${cacheStats.entries} · ${cacheStats.sizeKb} КБ)`
                          : 'Пусто'}
                      </span>
                    </div>
                  </div>
                  {cacheStats.entries > 0 && (
                    <button
                      type="button"
                      className="round-icon-btn danger"
                      onClick={() => {
                        clearAllOfflineCache();
                        setCacheStats(getOfflineCacheStats());
                      }}
                      title="Очистить оффлайн-кэш"
                    >
                      <Trash size={16} />
                    </button>
                  )}
                </div>
              </div>
            </>
          )}

          {section === 'data' && subView === 'sync' && (
            <>
              <div className="modal-group-card">
                <div className="modal-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span className="sync-device-icon">
                      {currentDevice.isMobile ? <DeviceMobile size={22} /> : <Desktop size={22} />}
                    </span>
                    <div>
                      <div className="modal-row-title">{currentDevice.title}</div>
                      <div className="modal-row-sub">
                        {currentDevice.os} • В сети: {lastOnlineLabel}
                      </div>
                    </div>
                  </div>
                  <span className="sync-online-dot" title="Текущее устройство" />
                </div>

                <div className="modal-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-gradient"
                    disabled={cloudBusy || !localData.syncEnabled}
                    onClick={handleCloudPush}
                  >
                    <UploadSimple size={15} /> {cloudBusy ? 'Синхронизация…' : 'Сохранить в облако'}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={cloudBusy}
                    onClick={() => handleCloudPull()}
                  >
                    <DownloadSimple size={15} /> Загрузить из облака
                  </button>
                </div>
              </div>

              <div className="modal-group-card">
                {SYNC_PREF_ROWS.map((row) => (
                  <div key={row.key} className="modal-row">
                    <div>
                      <div className="modal-row-title">{row.title}</div>
                      <div className="modal-row-sub">{row.sub}</div>
                    </div>
                    <IosSwitch
                      checked={(localData.syncPreferences ?? DEFAULT_SYNC_PREFS)[row.key]}
                      onChange={(v) => onUpdateSyncPrefs({ [row.key]: v })}
                    />
                  </div>
                ))}
              </div>

              <div className="modal-group-card">
                <div className="modal-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                  <div className="modal-row-title">Подключить существующий ключ (REBORN / EVOLVED)</div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      className="input"
                      style={{ background: 'var(--color-input)', boxShadow: 'none' }}
                      placeholder="XXXXX-XXXXX-XXXXX-XXXXX или EVLD-..."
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
                </div>

                <button
                  type="button"
                  className="modal-row modal-row-clickable"
                  onClick={() => setBackupOpen((v) => !v)}
                >
                  <div>
                    <div className="modal-row-title">Оффлайн-бэкап (файл / токен)</div>
                    <div className="modal-row-sub">Ручной экспорт и восстановление AES-GCM-256</div>
                  </div>
                  <CaretRight
                    size={16}
                    color="var(--color-text-secondary)"
                    style={{ transform: backupOpen ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }}
                  />
                </button>

                {backupOpen && (
                  <div style={{ padding: '12px 18px 16px', display: 'flex', flexDirection: 'column', gap: 10, borderTop: '1px solid var(--color-divider)' }}>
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
                    <input
                      className="input"
                      style={{ background: 'var(--color-input)', boxShadow: 'none' }}
                      placeholder="Ключ восстановления"
                      value={restorePassphrase}
                      onChange={(e) => setRestorePassphrase(e.target.value)}
                    />
                    <textarea
                      className="textarea"
                      style={{ background: 'var(--color-input)', boxShadow: 'none' }}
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
                        Восстановить
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {e2eeStatus && <div style={{ color: 'var(--color-green)', fontSize: '0.85rem', fontWeight: 600, padding: '0 4px' }}>{e2eeStatus}</div>}
              {e2eeError && <div style={{ color: 'var(--color-red)', fontSize: '0.85rem', padding: '0 4px' }}>{e2eeError}</div>}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

/* ==================== ОКНО ДНЕВНИКА (Reborn: отдельный subview "← Новое задание" с пилюлями и автокомплитом) ==================== */
interface DiaryModalProps {
  notes: DiaryNote[];
  currentWeek: number;
  firstWeek?: number;
  lastWeek?: number;
  dateRange: string;
  availableSubjects?: string[];
  onAddNote: (note: Omit<DiaryNote, 'id' | 'done' | 'createdAt'>) => void;
  onUpdateNote: (id: string, patch: Partial<Omit<DiaryNote, 'id' | 'createdAt'>>) => void;
  onToggleNote: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onBackToDrawer?: () => void;
  onClose: () => void;
}

const SHORT_DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

function parseDueDateAndTime(raw: string): { date: string; time: string } {
  if (!raw || raw === 'Без срока') {
    return { date: new Date().toISOString().slice(0, 10), time: '11:30' };
  }
  const isoMatch = raw.match(/(\d{4}-\d{2}-\d{2})(?:[\sT]+(\d{2}:\d{2}))?/);
  if (isoMatch) {
    return { date: isoMatch[1], time: isoMatch[2] || '11:30' };
  }
  return { date: new Date().toISOString().slice(0, 10), time: '11:30' };
}

export function DiaryModal({
  notes,
  currentWeek,
  firstWeek = 1,
  lastWeek = 18,
  dateRange,
  availableSubjects = [],
  onAddNote,
  onUpdateNote,
  onToggleNote,
  onDeleteNote,
  onBackToDrawer,
  onClose,
}: DiaryModalProps) {
  const todayDayIdx = (new Date().getDay() + 6) % 7; // 0 = Пн ... 6 = Вс
  const [section, setSection] = useState<'tasks' | 'deadlines'>('tasks');
  const [mobileAtRoot, setMobileAtRoot] = useState(true);
  const [selectedWeek, setSelectedWeek] = useState(currentWeek);
  const [selectedDayIdx, setSelectedDayIdx] = useState<number | 'all'>('all');

  // Выделенный subview редактора задания (как в Reborn task_editor!)
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [subject, setSubject] = useState('');
  const [subjectFocused, setSubjectFocused] = useState(false);
  const [text, setText] = useState('');
  const [details, setDetails] = useState('');
  const [deadlineDate, setDeadlineDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [deadlineTime, setDeadlineTime] = useState('11:30');
  const [reminder, setReminder] = useState('none');

  const miniWeeks = useMemo(() => {
    const start = Math.max(1, firstWeek);
    const end = Math.max(start, lastWeek);
    return Array.from({ length: end - start + 1 }, (_, i) => start + i);
  }, [firstWeek, lastWeek]);

  const filteredSubjects = useMemo(() => {
    const q = subject.trim().toLowerCase();
    const list = availableSubjects.filter((s) => !q || s.toLowerCase().includes(q));
    return list.slice(0, 8);
  }, [availableSubjects, subject]);

  const weekNotes = useMemo(
    () => notes.filter((n) => n.week === undefined || n.week === selectedWeek),
    [notes, selectedWeek],
  );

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
    setDeadlineDate(new Date().toISOString().slice(0, 10));
    setDeadlineTime('11:30');
    setReminder('none');
    setEditorOpen(true);
  };

  const openEditForm = (n: DiaryNote) => {
    const parsed = parseDueDateAndTime(n.dueDate);
    setEditingId(n.id);
    setSubject(n.subject);
    setText(n.text);
    setDetails(n.details ?? '');
    setDeadlineDate(parsed.date);
    setDeadlineTime(parsed.time);
    setReminder('none');
    setEditorOpen(true);
  };

  const submitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    const combinedDue = deadlineDate
      ? `${deadlineDate}${deadlineTime ? ` ${deadlineTime}` : ''}`
      : 'Без срока';

    if (editingId) {
      onUpdateNote(editingId, {
        subject: subject.trim() || 'Общее задание',
        text: text.trim(),
        details: details.trim() || undefined,
        dueDate: combinedDue,
      });
    } else {
      onAddNote({
        subject: subject.trim() || 'Общее задание',
        text: text.trim(),
        details: details.trim() || undefined,
        dueDate: combinedDue,
        week: selectedWeek,
        dayIdx: selectedDayIdx === 'all' ? todayDayIdx : selectedDayIdx,
      });
    }
    setEditingId(null);
    setEditorOpen(false);
  };

  const paneTitle = editorOpen
    ? editingId
      ? 'Редактировать задание'
      : 'Новое задание'
    : section === 'tasks'
      ? 'Задания'
      : 'Дедлайны';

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
                onClick={onBackToDrawer ?? onClose}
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
                setEditorOpen(false);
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
                setEditorOpen(false);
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
              {editorOpen ? (
                <button
                  type="button"
                  className="modal-subview-back"
                  onClick={() => setEditorOpen(false)}
                  title="Назад"
                >
                  <ArrowLeft size={21} />
                </button>
              ) : (
                <button
                  type="button"
                  className="modal-subview-back modal-mobile-only"
                  onClick={() => setMobileAtRoot(true)}
                  title="Назад к разделам"
                >
                  <ArrowLeft size={21} />
                </button>
              )}
              <h3 className="modal-pane-title">{paneTitle}</h3>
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

          {editorOpen ? (
            <form className="reborn-diary-editor" onSubmit={submitForm}>
              <div className="reborn-autocomplete-wrap">
                <div className="reborn-pill-field">
                  <BookOpen size={18} className="reborn-pill-icon" />
                  <input
                    placeholder="Предмет *"
                    value={subject}
                    onFocus={() => setSubjectFocused(true)}
                    onBlur={() => setTimeout(() => setSubjectFocused(false), 150)}
                    onChange={(e) => setSubject(e.target.value)}
                    autoComplete="off"
                  />
                </div>
                {subjectFocused && filteredSubjects.length > 0 && (
                  <div className="reborn-autocomplete-list">
                    {filteredSubjects.map((s) => (
                      <button
                        key={s}
                        type="button"
                        className="reborn-autocomplete-item"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setSubject(s);
                          setSubjectFocused(false);
                        }}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="reborn-pill-field">
                <CheckCircle size={18} className="reborn-pill-icon" />
                <input
                  placeholder="Что нужно сделать *"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  required
                  autoFocus
                />
              </div>

              <textarea
                className="reborn-diary-textarea"
                rows={4}
                placeholder="Задание подробно, условия, ссылки (опционально)..."
                value={details}
                onChange={(e) => setDetails(e.target.value)}
              />

              <div className="reborn-cp-row-2">
                <div className="reborn-pill-field">
                  <CalendarBlank size={18} className="reborn-pill-icon" />
                  <input
                    type="date"
                    value={deadlineDate}
                    onChange={(e) => setDeadlineDate(e.target.value)}
                  />
                </div>
                <div className="reborn-pill-field">
                  <Clock size={18} className="reborn-pill-icon" />
                  <input
                    type="time"
                    value={deadlineTime}
                    onChange={(e) => setDeadlineTime(e.target.value)}
                  />
                </div>
              </div>

              <div className="reborn-pill-field">
                <Alarm size={18} className="reborn-pill-icon" />
                <select value={reminder} onChange={(e) => setReminder(e.target.value)}>
                  <option value="none">Без напоминания</option>
                  <option value="1h">Напомнить за 1 час</option>
                  <option value="3h">Напомнить за 3 часа</option>
                  <option value="1d">Напомнить за 1 день</option>
                  <option value="2d">Напомнить за 2 дня</option>
                </select>
              </div>

              <div className="reborn-cp-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={() => setEditorOpen(false)}
                >
                  Отмена
                </button>
                <button type="submit" className="btn btn-gradient reborn-cp-submit">
                  {editingId ? 'Сохранить' : 'Добавить'}
                </button>
              </div>
            </form>
          ) : section === 'tasks' ? (
            <>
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
                  onClick={openNewForm}
                  title="Новое задание"
                >
                  <Plus size={17} weight="bold" />
                </button>
              </div>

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
          ) : (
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
                      <button className="btn" style={{ padding: 7 }} onClick={() => openEditForm(n)} title="Редактировать">
                        <PencilSimple size={15} />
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
