import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Alarm,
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
  DeviceMobile,
  Devices,
  DownloadSimple,
  Key,
  Laptop,
  LockOpen,
  LockSimple,
  Megaphone,
  Minus,
  PaperPlaneRight,
  PencilSimple,
  PlugsConnected,
  Plus,
  Repeat,
  Robot,
  ShieldCheck,
  ShieldPlus,
  SignOut,
  SlidersHorizontal,
  Sparkle,
  Tag,
  Trash,
  Trophy,
  UploadSimple,
  UserCircle,
  X,
} from '@phosphor-icons/react';
import type { DiaryNote, StudentInfo } from '@etis-pwa/core';
import {
  createMcpToken,
  deleteAdminCrash,
  deleteAdminUnknownTab,
  fetchAdminCloudflareLimits,
  fetchAdminCrashes,
  fetchAdminStats,
  fetchAdminUnknownTabHtml,
  fetchAdminUnknownTabs,
  fetchLiveMarks,
  fetchLiveMarksDiploma,
  fetchLiveMarksHistory,
  fetchLiveMarksRating,
  fetchLiveTimeTable,
  fetchMcpTokenStatus,
  fetchPublicAppConfig,
  revokeMcpToken,
  saveAdminAppConfig,
  syncMcpToken,
  verifyAdminAccess,
  type AdminCloudflareLimits,
  type AdminUsageStats,
  type AppPublicConfig,
  type AppVersionEntry,
  type CrashReportEntry,
  type GlobalBroadcastNotification,
  type McpTokenStatus,
  type UnknownTabEntry,
} from '../api/client';
import {
  DEFAULT_SYNC_PREFS,
  generateRecoveryKey,
  type RebornLocalData,
  type SyncPreferences,
} from '../features/store';
import { DEFAULT_ACCENT_CONFIG } from '../features/theme';
import { declineDirection, DirectionIcon } from '../features/direction';
import { decryptE2EE, encryptE2EE } from '../features/crypto';
import {
  detectDeviceInfo,
  getCurrentDeviceId,
  getLastCloudSyncTs,
  getThemeSignature,
  pullCloudSync,
  pushCloudSync,
  registerDeviceInMeta,
  removeDeviceFromMeta,
  renameCurrentDevice,
} from '../features/cloudSync';
import { clearAllOfflineCache, compactTimetableForCache, getOfflineCacheStats } from '../features/offlineCache';
import { emitPush } from '../features/push';
import { readOfflineCache, writeOfflineCache } from '../features/offlineCache';
import { useCenterActiveTab } from '../features/centerActiveTab';

function IosSwitch({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={`ios-toggle ${checked ? 'on' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
    >
      <span className="ios-toggle-knob" />
    </button>
  );
}

function formatDeviceDate(ts: number): string {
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

/* ==================== ОКНО ПРОФИЛЯ (Reborn: Достижения + E2EE + Настройки синхронизации + Админ-панель) ==================== */
export interface ProfileModalProps {
  student: StudentInfo;
  localData: RebornLocalData;
  marksCount: number;
  overallGpa: number;
  appConfig?: AppPublicConfig | null;
  demoMode?: boolean;
  weekRange?: { first: number; last: number };
  onAppConfigUpdated?: (cfg: AppPublicConfig) => void;
  onClearNotes: () => void;
  onClearCustomPairs: () => void;
  onToggleSync: (enabled: boolean) => void;
  onUpdateSyncPrefs: (patch: Partial<SyncPreferences>) => void;
  onRegenerateKey: () => void;
  onMarkEncrypted: () => void;
  onRestoreData: (restored: RebornLocalData) => void;
  activeSubTab?: string | null;
  onSubTabChange?: (sub: string | null) => void;
  onBackToDrawer?: () => void;
  onClose: () => void;
  embedded?: boolean;
  embeddedSection?: 'profile' | 'data' | 'mcp' | 'admin';
  onEmbeddedBackToRoot?: () => void;
}

interface AchievementItem {
  id: string;
  level: number;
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
  { key: 'externalCalendars', title: 'Внешние календари', sub: 'Синхронизация импортируемых .ics-ссылок' },
  { key: 'weeklyHistory', title: 'История расписания', sub: 'Синхронизация сводки по нагрузке' },
];

export function ProfileModal({
  student,
  localData,
  marksCount,
  overallGpa,
  appConfig: initialAppConfig,
  demoMode,
  weekRange,
  onAppConfigUpdated,
  onClearNotes,
  onClearCustomPairs,
  onToggleSync,
  onUpdateSyncPrefs,
  onRegenerateKey,
  onMarkEncrypted,
  onRestoreData,
  activeSubTab,
  onSubTabChange,
  onBackToDrawer,
  onClose,
  embedded = false,
  embeddedSection,
  onEmbeddedBackToRoot,
}: ProfileModalProps) {
  const queryClient = useQueryClient();
  const prefetchAbortRef = useRef(false);
  const [prefetchRunning, setPrefetchRunning] = useState(false);
  const [prefetchProgress, setPrefetchProgress] = useState<{
    done: number;
    total: number;
    label: string;
  } | null>(null);
  const [prefetchError, setPrefetchError] = useState<string | null>(null);
  const [cacheTick, setCacheTick] = useState(0);

  const firstWeekNum = weekRange?.first ?? 1;
  const lastWeekNum = weekRange?.last ?? 47;
  const totalWeeksInSemester = Math.max(1, lastWeekNum - firstWeekNum + 1);

  const cachedStats = useMemo(() => {
    let weeksCached = 0;
    for (let w = firstWeekNum; w <= lastWeekNum; w += 1) {
      if (readOfflineCache(`week:${w}`)) weeksCached += 1;
    }
    const hasMarks = Boolean(readOfflineCache('marks:cur') || readOfflineCache('marks-history'));
    return { weeksCached, hasMarks };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstWeekNum, lastWeekNum, cacheTick]);

  useEffect(() => {
    return () => {
      prefetchAbortRef.current = true;
    };
  }, []);

  const handlePrefetchAll = async () => {
    if (demoMode) {
      emitPush('Недоступно в демо-режиме', 'Войдите в аккаунт ЕТИС для кэширования', 'info');
      return;
    }
    prefetchAbortRef.current = false;
    setPrefetchRunning(true);
    setPrefetchError(null);

    const weeks: number[] = [];
    for (let w = firstWeekNum; w <= lastWeekNum; w += 1) weeks.push(w);
    // +4 шага для оценок (текущие, история, рейтинг, диплом; доп. семестры добавим динамически)
    let totalSteps = weeks.length + 4;
    let doneSteps = 0;
    const historyPatch: Record<string, number> = { ...(localData.weeklyPairsHistory ?? {}) };
    let loadedWeeks = 0;

    const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

    try {
      for (const w of weeks) {
        if (prefetchAbortRef.current) break;
        setPrefetchProgress({
          done: doneSteps,
          total: totalSteps,
          label: `Расписание: неделя ${w} из ${lastWeekNum}…`,
        });
        const res = await fetchLiveTimeTable(w);
        const saved = writeOfflineCache(`week:${w}`, compactTimetableForCache(res));
        if (!saved) {
          throw new Error('Недостаточно места в локальном хранилище браузера для сохранения всех недель');
        }
        queryClient.setQueryData(['live-timetable', 'live', w], res);
        historyPatch[String(w)] = res.timetable.days.reduce((acc, d) => acc + d.pairs.length, 0);
        loadedWeeks += 1;
        doneSteps += 1;
        setCacheTick((t) => t + 1);
        if (!prefetchAbortRef.current) await sleep(150);
      }

      if (!prefetchAbortRef.current) {
        setPrefetchProgress({ done: doneSteps, total: totalSteps, label: 'Оценки: текущий семестр…' });
        const curMarks = await fetchLiveMarks();
        writeOfflineCache('marks:cur', curMarks);
        queryClient.setQueryData(['live-marks', 'live', undefined], curMarks);
        if (curMarks.currentSession) {
          writeOfflineCache(`marks:${curMarks.currentSession}`, curMarks);
          queryClient.setQueryData(['live-marks', 'live', curMarks.currentSession], curMarks);
        }
        doneSteps += 1;

        const maxTerm = Math.max(curMarks.latestSession || 0, curMarks.currentSession || 0);
        const extraTerms: number[] = [];
        for (let t = 1; t <= maxTerm; t += 1) {
          if (t !== curMarks.currentSession) extraTerms.push(t);
        }
        totalSteps += extraTerms.length;
        for (const term of extraTerms) {
          if (prefetchAbortRef.current) break;
          setPrefetchProgress({
            done: doneSteps,
            total: totalSteps,
            label: `Оценки: ${term} семестр…`,
          });
          try {
            const tm = await fetchLiveMarks(term);
            writeOfflineCache(`marks:${term}`, tm);
            queryClient.setQueryData(['live-marks', 'live', term], tm);
          } catch {
            // пропускаем недоступный семестр
          }
          doneSteps += 1;
          if (!prefetchAbortRef.current) await sleep(150);
        }
      }

      if (!prefetchAbortRef.current) {
        setPrefetchProgress({ done: doneSteps, total: totalSteps, label: 'Оценки: история сессий…' });
        const hist = await fetchLiveMarksHistory();
        writeOfflineCache('marks-history', hist);
        queryClient.setQueryData(['live-history', 'live'], hist);
        doneSteps += 1;
        await sleep(150);
      }

      if (!prefetchAbortRef.current) {
        setPrefetchProgress({ done: doneSteps, total: totalSteps, label: 'Оценки: итоговый рейтинг…' });
        try {
          const rating = await fetchLiveMarksRating();
          writeOfflineCache('marks-rating', rating);
          queryClient.setQueryData(['live-marks-rating', 'live', undefined], rating);
        } catch {
          // ignore optional rating error
        }
        doneSteps += 1;
        await sleep(150);
      }

      if (!prefetchAbortRef.current) {
        setPrefetchProgress({ done: doneSteps, total: totalSteps, label: 'Оценки: приложение к диплому…' });
        try {
          const dip = await fetchLiveMarksDiploma();
          writeOfflineCache('marks-diploma', dip);
          queryClient.setQueryData(['live-marks-diploma', 'live'], dip);
        } catch {
          // ignore optional diploma error
        }
        doneSteps += 1;
      }

      onRestoreData({
        ...localData,
        weeklyPairsHistory: historyPatch,
        autoPrefetchAll: !prefetchAbortRef.current ? true : localData.autoPrefetchAll,
      });
      setCacheTick((t) => t + 1);

      if (prefetchAbortRef.current) {
        emitPush(
          'Загрузка остановлена',
          `Сохранено в кэш недель: ${loadedWeeks}`,
          'info',
        );
      } else {
        setPrefetchProgress({ done: totalSteps, total: totalSteps, label: 'Готово!' });
        emitPush(
          'Всё расписание и оценки в кэше',
          `Сохранено ${loadedWeeks} недель и все разделы оценок`,
          'success',
        );
      }
    } catch (err) {
      if (loadedWeeks > 0) {
        onRestoreData({
          ...localData,
          weeklyPairsHistory: historyPatch,
        });
      }
      setPrefetchError(
        err instanceof Error
          ? err.message
          : 'Не удалось завершить загрузку (проверьте сеть или сессию ЕТИС)',
      );
    } finally {
      setPrefetchRunning(false);
    }
  };

  const validProfileSections = ['profile', 'data', 'mcp', 'admin'] as const;
  const isValidProfileSec = (v: string | null | undefined): v is 'profile' | 'data' | 'mcp' | 'admin' =>
    Boolean(v && (validProfileSections as readonly string[]).includes(v));

  const [section, setSection] = useState<'profile' | 'data' | 'mcp' | 'admin'>(() =>
    embedded && embeddedSection
      ? embeddedSection
      : isValidProfileSec(activeSubTab)
        ? activeSubTab
        : 'profile',
  );
  const [subView, setSubView] = useState<'none' | 'achievements' | 'sync' | 'enter_key'>('none');
  const [mobileAtRoot, setMobileAtRoot] = useState(() => {
    if (embedded) return false;
    if (isValidProfileSec(activeSubTab)) return false;
    return typeof window !== 'undefined' ? window.innerWidth <= 960 : false;
  });

  useEffect(() => {
    if (embedded && embeddedSection) {
      setSection(embeddedSection);
      setSubView('none');
      setMobileAtRoot(false);
    }
  }, [embedded, embeddedSection]);

  useEffect(() => {
    if (embedded || activeSubTab === undefined) return;
    if (isValidProfileSec(activeSubTab)) {
      setSection(activeSubTab);
      setSubView('none');
      setMobileAtRoot(false);
    } else if (activeSubTab === null && typeof window !== 'undefined' && window.innerWidth <= 960) {
      setSubView('none');
      setMobileAtRoot(true);
    }
  }, [embedded, activeSubTab]);
  const [copiedKey, setCopiedKey] = useState(false);
  const [revealKey, setRevealKey] = useState(false);

  // Удалённый MCP-сервер для ИИ-агентов
  const [mcpStatus, setMcpStatus] = useState<McpTokenStatus | null>(null);
  const [mcpCreatedToken, setMcpCreatedToken] = useState<string | null>(null);
  const [mcpBusy, setMcpBusy] = useState(false);
  const [mcpAutoRelogin, setMcpAutoRelogin] = useState(false);
  const [mcpLoginInput, setMcpLoginInput] = useState(() => {
    try {
      return localStorage.getItem('etis_evolved_last_login') || '';
    } catch {
      return '';
    }
  });
  const [mcpPasswordInput, setMcpPasswordInput] = useState('');
  const [mcpError, setMcpError] = useState<string | null>(null);
  const [copiedMcpPart, setCopiedMcpPart] = useState<'url' | 'token' | 'config' | 'tg' | null>(null);

  // Админ-панель (разблокируется автоматически по SHA-256 от ключа синхронизации администратора)
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminTab, setAdminTab] = useState<'versions' | 'notifications' | 'crashes' | 'tabs'>('versions');
  const [adminCfg, setAdminCfg] = useState<AppPublicConfig | null>(initialAppConfig ?? null);
  const [adminStats, setAdminStats] = useState<AdminUsageStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [cfLimits, setCfLimits] = useState<AdminCloudflareLimits | null>(null);
  const [cfLimitsLoading, setCfLimitsLoading] = useState(false);
  const [adminCrashes, setAdminCrashes] = useState<CrashReportEntry[]>([]);
  const [crashesLoading, setCrashesLoading] = useState(false);
  const [expandedCrashId, setExpandedCrashId] = useState<string | null>(null);
  const [copiedCrashId, setCopiedCrashId] = useState<string | null>(null);
  const [adminUnknownTabs, setAdminUnknownTabs] = useState<UnknownTabEntry[]>([]);
  const [unknownTabsLoading, setUnknownTabsLoading] = useState(false);
  const [expandedTabId, setExpandedTabId] = useState<string | null>(null);
  const [tabHtmlCache, setTabHtmlCache] = useState<Record<string, string>>({});
  const [tabHtmlLoadingId, setTabHtmlLoadingId] = useState<string | null>(null);
  const [copiedTabId, setCopiedTabId] = useState<string | null>(null);
  const [adminBusy, setAdminBusy] = useState(false);
  const [adminStatus, setAdminStatus] = useState<string | null>(null);
  const [adminError, setAdminError] = useState<string | null>(null);

  const [newVerNum, setNewVerNum] = useState('');
  const [newVerDate, setNewVerDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [newVerTitle, setNewVerTitle] = useState('');
  const [newVerNotes, setNewVerNotes] = useState('');

  const [notifCategory, setNotifCategory] = useState('ОБНОВЛЕНИЕ');
  const [notifSubject, setNotifSubject] = useState('');
  const [notifBody, setNotifBody] = useState('');
  const [notifType, setNotifType] = useState<'info' | 'success' | 'warning' | 'error'>('info');
  const [notifIcon, setNotifIcon] = useState('campaign');
  const [notifTargetUrl, setNotifTargetUrl] = useState('');

  useEffect(() => {
    let active = true;
    const normKey = (localData.recoveryKey || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
    if (!normKey || demoMode) {
      setIsAdmin(false);
      return;
    }
    verifyAdminAccess(normKey)
      .then((ok) => {
        if (active) setIsAdmin(ok);
      })
      .catch(() => {
        if (active) setIsAdmin(false);
      });
    return () => {
      active = false;
    };
  }, [localData.recoveryKey, demoMode]);

  useEffect(() => {
    if (!isAdmin || section !== 'admin') return;
    if (!adminCfg) {
      fetchPublicAppConfig()
        .then((cfg) => setAdminCfg(cfg))
        .catch(() => {});
    }
    if (localData.recoveryKey) {
      setCrashesLoading(true);
      fetchAdminCrashes(localData.recoveryKey)
        .then((list) => setAdminCrashes(list))
        .catch(() => {})
        .finally(() => setCrashesLoading(false));
      setStatsLoading(true);
      fetchAdminStats(localData.recoveryKey)
        .then((st) => setAdminStats(st))
        .catch(() => {})
        .finally(() => setStatsLoading(false));
      setCfLimitsLoading(true);
      fetchAdminCloudflareLimits(localData.recoveryKey)
        .then((lim) => setCfLimits(lim))
        .catch(() => {})
        .finally(() => setCfLimitsLoading(false));
      setUnknownTabsLoading(true);
      fetchAdminUnknownTabs(localData.recoveryKey)
        .then((list) => setAdminUnknownTabs(list))
        .catch(() => {})
        .finally(() => setUnknownTabsLoading(false));
    }
  }, [isAdmin, section, adminCfg, localData.recoveryKey]);

  useEffect(() => {
    if (section !== 'mcp' || demoMode) return;
    setMcpError(null);
    fetchMcpTokenStatus()
      .then((st) => setMcpStatus(st))
      .catch((err) => {
        setMcpError(err instanceof Error ? err.message : 'Не удалось загрузить статус MCP');
      });
  }, [section, demoMode]);

  const mcpEndpointUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/mcp` : 'https://etisevolved.ru/mcp';

  const copyMcpText = async (part: 'url' | 'token' | 'config' | 'tg', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMcpPart(part);
      window.setTimeout(() => setCopiedMcpPart(null), 1600);
    } catch {
      // silent
    }
  };

  const handleCreateMcpToken = async () => {
    if (demoMode) {
      emitPush('Недоступно в демо-режиме', 'Войдите в аккаунт ЕТИС для настройки MCP', 'info');
      return;
    }
    if (mcpAutoRelogin && (!mcpLoginInput.trim() || !mcpPasswordInput)) {
      setMcpError('Для автопродления укажите Email и пароль ЕТИС');
      return;
    }
    setMcpBusy(true);
    setMcpError(null);
    try {
      const res = await createMcpToken(
        mcpAutoRelogin
          ? {
              autoRelogin: true,
              login: mcpLoginInput.trim(),
              password: mcpPasswordInput,
            }
          : { autoRelogin: false },
      );
      setMcpCreatedToken(res.token);
      setMcpPasswordInput('');
      setMcpStatus({
        exists: true,
        maskedToken: res.maskedToken,
        studentName: res.studentName,
        createdAt: res.createdAt,
        lastUsedAt: null,
        autoRelogin: res.autoRelogin,
      });
      emitPush(
        'Токен доступа создан',
        res.autoRelogin
          ? 'Автопродление 24/7 активно — можно подключить Telegram-бота и ИИ-агента'
          : 'Скопируйте токен для Telegram-бота или ИИ-агента',
        'success',
      );
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'Не удалось создать MCP-токен');
    } finally {
      setMcpBusy(false);
    }
  };

  const handleSyncMcpToken = async () => {
    if (demoMode) return;
    setMcpBusy(true);
    setMcpError(null);
    try {
      await syncMcpToken();
      emitPush('Сессия MCP обновлена', 'ИИ-агент использует вашу текущую сессию ЕТИС', 'success');
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'Не удалось обновить сессию MCP');
    } finally {
      setMcpBusy(false);
    }
  };

  const handleRevokeMcpToken = async () => {
    if (demoMode) return;
    setMcpBusy(true);
    setMcpError(null);
    try {
      await revokeMcpToken();
      setMcpCreatedToken(null);
      setMcpStatus({ exists: false });
      emitPush('MCP-токен отозван', 'Доступ ИИ-агентов отключён', 'info');
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'Не удалось отозвать токен');
    } finally {
      setMcpBusy(false);
    }
  };

  const persistAdminConfig = async (next: AppPublicConfig, okMsg: string) => {
    setAdminBusy(true);
    setAdminError(null);
    setAdminStatus(null);
    try {
      const saved = await saveAdminAppConfig(localData.recoveryKey, next);
      setAdminCfg(saved);
      onAppConfigUpdated?.(saved);
      setAdminStatus(okMsg);
      emitPush('Админ-панель', okMsg, 'success', { eyebrow: 'CLOUDFLARE KV' });
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Ошибка сохранения в Cloudflare');
    } finally {
      setAdminBusy(false);
    }
  };

  const handlePublishVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    const ver = newVerNum.trim();
    if (!ver) return;
    const base: AppPublicConfig = adminCfg ?? {
      currentVersion: ver,
      updatedAt: Date.now(),
      versions: [],
      notifications: [],
    };
    const entry: AppVersionEntry = {
      id: `ver-${Date.now()}`,
      version: ver,
      date: newVerDate || new Date().toISOString().slice(0, 10),
      title: newVerTitle.trim() || undefined,
      notes: newVerNotes.trim() || 'Обновление ЕТИС EVOLVED',
    };
    const next: AppPublicConfig = {
      ...base,
      currentVersion: ver,
      updatedAt: Date.now(),
      versions: [entry, ...base.versions.filter((v) => v.version !== ver)],
    };
    await persistAdminConfig(next, `Версия ${ver} опубликована для всех`);
    setNewVerNum('');
    setNewVerTitle('');
    setNewVerNotes('');
  };

  const handleSetCurrentVersion = async (ver: string) => {
    if (!adminCfg) return;
    await persistAdminConfig(
      { ...adminCfg, currentVersion: ver, updatedAt: Date.now() },
      `Активной версией выбрана ${ver}`,
    );
  };

  const handleDeleteVersion = async (id: string) => {
    if (!adminCfg) return;
    const versions = adminCfg.versions.filter((v) => v.id !== id);
    await persistAdminConfig(
      {
        ...adminCfg,
        versions,
        currentVersion: versions[0]?.version || adminCfg.currentVersion,
        updatedAt: Date.now(),
      },
      'Запись версии удалена',
    );
  };

  const handlePublishNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!notifCategory.trim() || !notifBody.trim()) return;
    const base: AppPublicConfig = adminCfg ?? {
      currentVersion: '1.0.3',
      updatedAt: Date.now(),
      versions: [],
      notifications: [],
    };
    const item: GlobalBroadcastNotification = {
      id: `broadcast-${Date.now()}`,
      title: notifCategory.trim(),
      subject: notifSubject.trim() || undefined,
      body: notifBody.trim(),
      type: notifType,
      icon: notifIcon,
      targetUrl: notifTargetUrl || undefined,
      createdAt: Date.now(),
      active: true,
    };
    await persistAdminConfig(
      {
        ...base,
        updatedAt: Date.now(),
        notifications: [item, ...base.notifications],
      },
      'Уведомление опубликовано для всех пользователей',
    );
    setNotifSubject('');
    setNotifBody('');
  };

  const handleToggleBroadcast = async (id: string, active: boolean) => {
    if (!adminCfg) return;
    const notifications = adminCfg.notifications.map((n) =>
      n.id === id ? { ...n, active } : n,
    );
    await persistAdminConfig(
      { ...adminCfg, notifications, updatedAt: Date.now() },
      active ? 'Уведомление включено' : 'Уведомление скрыто',
    );
  };

  const handleDeleteBroadcast = async (id: string) => {
    if (!adminCfg) return;
    const notifications = adminCfg.notifications.filter((n) => n.id !== id);
    await persistAdminConfig(
      { ...adminCfg, notifications, updatedAt: Date.now() },
      'Уведомление удалено',
    );
  };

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

  const currentDeviceId = useMemo(() => getCurrentDeviceId(), []);
  const currentDeviceInfo = useMemo(() => detectDeviceInfo(), []);
  const [deviceNameDraft, setDeviceNameDraft] = useState(currentDeviceInfo.name);

  const isSyncActive = Boolean(localData.syncEnabled && localData.recoveryKey.trim());

  const devicesList = useMemo(() => {
    const meta = registerDeviceInMeta(localData.syncMeta);
    return Object.entries(meta.devices ?? {}).sort((a, b) => {
      if (a[0] === currentDeviceId) return 1;
      if (b[0] === currentDeviceId) return -1;
      return (b[1].lastActive || 0) - (a[1].lastActive || 0);
    });
  }, [localData.syncMeta, currentDeviceId]);

  const handleCreateNewSyncKey = async () => {
    if (demoMode) {
      emitPush('Недоступно в демо-режиме', 'Войдите в аккаунт ЕТИС для синхронизации данных', 'info');
      return;
    }
    const newKey = generateRecoveryKey();
    const nextMeta = registerDeviceInMeta(localData.syncMeta);
    const nextData: RebornLocalData = {
      ...localData,
      recoveryKey: newKey,
      syncEnabled: true,
      usedEncryption: true,
      syncMeta: nextMeta,
    };
    onRestoreData(nextData);
    setCloudBusy(true);
    setE2eeError(null);
    setE2eeStatus(null);
    try {
      const res = await pushCloudSync(nextData);
      setLastCloudTs(res.updatedAt);
      onRestoreData({
        ...nextData,
        syncMeta: res.syncMeta,
        cloudCounts: res.cloudCounts,
      });
      emitPush('Синхронизация включена', 'Создан 25-значный мастер-ключ E2EE', 'success');
    } catch (err) {
      setE2eeError(err instanceof Error ? err.message : 'Ошибка первичной синхронизации');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleCloudPush = async () => {
    if (demoMode) {
      emitPush('Недоступно в демо-режиме', 'Войдите в аккаунт ЕТИС для синхронизации данных', 'info');
      return;
    }
    if (!isSyncActive) return;
    setCloudBusy(true);
    setE2eeError(null);
    setE2eeStatus(null);
    try {
      const res = await pushCloudSync(localData);
      onMarkEncrypted();
      setLastCloudTs(res.updatedAt);
      onRestoreData({
        ...localData,
        syncMeta: res.syncMeta,
        cloudCounts: res.cloudCounts,
        usedEncryption: true,
      });
      setE2eeStatus(
        res.provider === 'reborn'
          ? 'Синхронизировано с облаком ЕТИС REBORN (AES-GCM 256)!'
          : 'Зашифрованный снимок отправлен в облако!',
      );
      emitPush('Облачная синхронизация', 'Данные зашифрованы и сохранены в облаке', 'success');
    } catch (err) {
      setE2eeError(err instanceof Error ? err.message : 'Ошибка отправки в облако');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleCloudPull = async (customKey?: string) => {
    if (demoMode) {
      emitPush('Недоступно в демо-режиме', 'Войдите в аккаунт ЕТИС для синхронизации данных', 'info');
      return;
    }
    const keyToUse = (customKey ?? localData.recoveryKey).trim().toUpperCase();
    if (!keyToUse) {
      setE2eeError('Введите мастер-ключ восстановления');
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
      const restored: RebornLocalData = {
        ...localData,
        ...res.payload,
        recoveryKey: keyToUse,
        syncEnabled: true,
        usedEncryption: true,
      };
      onRestoreData(restored);
      // Регистрируем текущее устройство в облачном сейфе
      void pushCloudSync(restored)
        .then((pushed) => {
          setLastCloudTs(pushed.updatedAt);
          onRestoreData({
            ...restored,
            syncMeta: pushed.syncMeta,
            cloudCounts: pushed.cloudCounts,
          });
        })
        .catch(() => {});
      if (res.updatedAt) setLastCloudTs(res.updatedAt);
      setConnectKeyInput('');
      setSubView('none');
      setE2eeStatus('Сейф подключён — все данные синхронизированы!');
      emitPush('Синхронизация подключена', 'Темы, заметки, пары и история загружены', 'success');
    } catch (err) {
      setE2eeError(err instanceof Error ? err.message : 'Не удалось расшифровать облачный сейф');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleRemoveDevice = async (devId: string) => {
    const updatedMeta = removeDeviceFromMeta(localData.syncMeta, devId);
    const updated: RebornLocalData = { ...localData, syncMeta: updatedMeta };
    onRestoreData(updated);
    if (isSyncActive && !demoMode) {
      try {
        const res = await pushCloudSync(updated);
        onRestoreData({ ...updated, syncMeta: res.syncMeta, cloudCounts: res.cloudCounts });
        emitPush('Устройство удалено', 'Список устройств обновлён в облаке', 'info');
      } catch {
        // silent
      }
    }
  };

  const handleRenameCurrentDevice = () => {
    const trimmed = deviceNameDraft.trim();
    if (!trimmed) return;
    renameCurrentDevice(trimmed);
    const updatedMeta = registerDeviceInMeta(localData.syncMeta);
    onRestoreData({ ...localData, syncMeta: updatedMeta });
  };

  const handleDisableSync = () => {
    onToggleSync(false);
    setSubView('none');
    setE2eeStatus(null);
    setE2eeError(null);
    emitPush('Синхронизация отключена', 'Мастер-ключ удалён с этого браузера', 'info');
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
    const daysPassed = Math.max(
      1,
      Math.floor((Date.now() - new Date(localData.joinedAt).getTime()) / (1000 * 60 * 60 * 24)) + 1,
    );
    const totalSeconds = localData.timeSpentSec ?? 0;
    const notesCount = localData.notes.length;
    const cpCount = localData.customPairs.length;
    const gradesCount = Math.max(marksCount, Object.keys(localData.gradesSnapshot ?? {}).length);
    const consCount = localData.consultations.length;
    const parsedDiplomaGpa =
      localData.diplomaGpa && !Number.isNaN(Number.parseFloat(localData.diplomaGpa))
        ? Number.parseFloat(localData.diplomaGpa)
        : 0;
    const gpa = parsedDiplomaGpa > 0 ? parsedDiplomaGpa : overallGpa;
    const customAccent =
      JSON.stringify(localData.settings.accent.lightColors) !==
        JSON.stringify(DEFAULT_ACCENT_CONFIG.lightColors) ||
      JSON.stringify(localData.settings.accent.darkColors) !==
        JSON.stringify(DEFAULT_ACCENT_CONFIG.darkColors) ||
      localData.settings.accent.threeColors ||
      localData.settings.accent.separateThemeColors ||
      !localData.settings.accent.useGradient;
    const easterEggFound =
      typeof localStorage !== 'undefined' &&
      localStorage.getItem('etis_easter_egg_found') === 'true';

    // Сохраняем реальные даты открытия достижений (совместимо с ключом Reborn)
    let savedDates: Record<string, string> = {};
    try {
      savedDates = JSON.parse(
        localStorage.getItem('etis_statuses_unlocked_dates_v1') || '{}',
      ) as Record<string, string>;
    } catch {
      savedDates = {};
    }
    let datesChanged = false;

    const baseDefs: Array<{
      id: string;
      level: number;
      emoji: string;
      title: string;
      desc: string;
      unlocked: boolean;
      defaultDate?: string;
    }> = [
      {
        id: 'novice',
        level: 1,
        emoji: '🌱',
        title: 'Новичок',
        desc: 'Первый вход в личный кабинет ЕТИС',
        unlocked: true,
        defaultDate: joinedShort,
      },
      {
        id: 'observer',
        level: 2,
        emoji: '🕵️',
        title: 'Наблюдатель',
        desc: 'Посещать ЕТИС более 3 дней',
        unlocked: daysPassed >= 3,
      },
      {
        id: 'notes_1',
        level: 3,
        emoji: '📝',
        title: 'Заметочник',
        desc: 'Создать хотя бы одну заметку или домашнее задание',
        unlocked: notesCount >= 1,
        defaultDate: localData.notes[0]?.createdAt
          ? formatShortDate(localData.notes[0].createdAt)
          : undefined,
      },
      {
        id: 'constructor',
        level: 4,
        emoji: '✏️',
        title: 'Конструктор',
        desc: 'Добавить собственное занятие в расписание',
        unlocked: cpCount >= 1,
      },
      {
        id: 'otlichnik',
        level: 5,
        emoji: '📚',
        title: 'Отличник',
        desc: 'Достичь среднего балла в дипломе 4.5 или выше',
        unlocked: gpa >= 4.5,
      },
      {
        id: 'guest',
        level: 6,
        emoji: '🚀',
        title: 'Постоянный гость',
        desc: 'Провести более 1 часа на сайте',
        unlocked: totalSeconds >= 3600,
      },
      {
        id: 'writer',
        level: 7,
        emoji: '✍️',
        title: 'Писатель',
        desc: 'Написать 5 или более заметок или ДЗ для предметов',
        unlocked: notesCount >= 5,
      },
      {
        id: 'schedule',
        level: 8,
        emoji: '📅',
        title: 'Свой график',
        desc: 'Создать в расписании не менее 5 собственных занятий',
        unlocked: cpCount >= 5,
      },
      {
        id: 'explorer',
        level: 9,
        emoji: '🤓',
        title: 'Исследователь',
        desc: 'Накопить историю из 50 или более оценок в архиве',
        unlocked: gradesCount >= 50,
      },
      {
        id: 'organizer',
        level: 10,
        emoji: '🧩',
        title: 'Организатор',
        desc: 'Добавить расписание консультаций преподавателей',
        unlocked: consCount >= 1,
      },
      {
        id: 'pfg',
        level: 11,
        emoji: '🧘',
        title: 'Пофигист',
        desc: 'Иметь средний балл диплома ниже 3.5',
        unlocked: gpa > 0 && gpa < 3.5,
      },
      {
        id: 'hor',
        level: 12,
        emoji: '😎',
        title: 'Хорошист',
        desc: 'Иметь средний балл диплома от 4.0 до 4.5',
        unlocked: gpa >= 4.0 && gpa < 4.5,
      },
      {
        id: 'veteran_time',
        level: 13,
        emoji: '⏰',
        title: 'Старожил',
        desc: 'Посещать личный кабинет более 14 дней',
        unlocked: daysPassed >= 14,
      },
      {
        id: 'addicted',
        level: 14,
        emoji: '🔥',
        title: 'Зависимый',
        desc: 'Провести более 5 часов на сайте',
        unlocked: totalSeconds >= 18000,
      },
      {
        id: 'easter_egg',
        level: 15,
        emoji: '🐻',
        title: 'Искатель тайн',
        desc: 'Найти скрытую пасхалку',
        unlocked: easterEggFound,
      },
      {
        id: 'esthete',
        level: 16,
        emoji: '🎨',
        title: 'Эстет',
        desc: 'Настроить собственную цветовую тему',
        unlocked: customAccent,
      },
      {
        id: 'analyst',
        level: 17,
        emoji: '📈',
        title: 'Аналитик',
        desc: 'Накопить 100+ оценок в архиве',
        unlocked: gradesCount >= 100,
      },
      {
        id: 'perfectionist',
        level: 18,
        emoji: '🎓',
        title: 'Перфекционист',
        desc: 'Достичь отличного среднего балла диплома (4.75 или выше)',
        unlocked: gpa >= 4.75,
      },
      {
        id: 'veteran',
        level: 19,
        emoji: '🛡️',
        title: 'Ветеран',
        desc: 'Посещать сайт более 30 дней и провести на нем 5+ часов',
        unlocked: daysPassed >= 30 && totalSeconds >= 18000,
      },
    ];

    // Как в Reborn: скрываем неактуальные низшие статусы по среднему баллу
    const visible = baseDefs.filter((a) => {
      if (a.id === 'pfg' && gpa >= 3.5) return false;
      if (a.id === 'hor' && gpa >= 4.5) return false;
      return true;
    });

    const allOtherUnlocked = visible.every((a) => a.unlocked);
    visible.push({
      id: 'legend',
      level: 20,
      emoji: '👑',
      title: 'Легенда ЕТИСа',
      desc: 'Открыть все остальные доступные достижения',
      unlocked: allOtherUnlocked,
    });

    const normalizeSavedDate = (raw?: string): string | undefined => {
      if (!raw) return undefined;
      // Приводим DD.MM.YYYY → DD.MM.YY для компактного вида
      const m = raw.match(/^(\d{2})\.(\d{2})\.(\d{2,4})$/);
      if (m) return `${m[1]}.${m[2]}.${m[3].slice(-2)}`;
      return raw;
    };

    const items: AchievementItem[] = visible.map((a) => {
      let unlockedDate: string | undefined;
      if (a.unlocked) {
        const key = String(a.level);
        if (!savedDates[key]) {
          savedDates[key] = a.defaultDate || todayShort;
          datesChanged = true;
        }
        unlockedDate = normalizeSavedDate(savedDates[key]);
      }
      return {
        id: a.id,
        level: a.level,
        emoji: a.emoji,
        title: a.title,
        desc: a.desc,
        unlocked: a.unlocked,
        unlockedDate,
      };
    });

    if (datesChanged) {
      try {
        localStorage.setItem('etis_statuses_unlocked_dates_v1', JSON.stringify(savedDates));
      } catch {
        // ignore
      }
    }

    // Отмечаем самое высокое открытое достижение как featured для бенто-сетки профиля
    const highestUnlocked = [...items].reverse().find((a) => a.unlocked);
    if (highestUnlocked) highestUnlocked.featured = true;

    return items;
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
        : subView === 'enter_key'
          ? 'Вход по мастер-ключу'
          : section === 'profile'
            ? 'Мой профиль'
            : section === 'mcp'
              ? 'Внешние сервисы'
              : section === 'admin'
                ? 'Админ-панель'
                : 'Мои данные';

  // Подсчёты для списка «Мои данные» 1-в-1 с ЕТИС REBORN
  const localGradesCount = Math.max(marksCount, Object.keys(localData.gradesSnapshot ?? {}).length);
  const localConsFilesCount = useMemo(() => {
    if (localData.consultations.length === 0) return 0;
    const tabs = new Set(localData.consultations.map((c) => c.tabName?.trim() || 'Консультации'));
    return tabs.size;
  }, [localData.consultations]);
  const localWeeklyCount = Object.keys(localData.weeklyPairsHistory ?? {}).length;
  const localNotifsCount = (localData.notificationsHistory ?? []).length;
  const localTimeSpentMin = Math.round((localData.timeSpentSec ?? 0) / 60);
  const localExtCalsCount = (localData.externalCalendars ?? []).length;
  const localDiplomaVal = (() => {
    const raw = localData.diplomaGpa;
    if (!raw) return overallGpa > 0 ? overallGpa.toFixed(2) : 'Нет';
    if (raw === 'none' || raw === '0') return 'Нет';
    if (raw === 'debts') return 'Долги';
    const n = Number.parseFloat(raw);
    return Number.isNaN(n) || n === 0 ? 'Нет' : n.toFixed(2);
  })();
  const localThemeSig = getThemeSignature(localData.settings);
  const cloudCounts = localData.cloudCounts ?? {};

  const renderSyncIndicator = (
    localVal: string | number,
    cloudVal: string | number | undefined,
    syncable: boolean,
    customSynced?: boolean,
  ) => {
    const hasCloud = syncable && isSyncActive && cloudVal !== undefined;
    const isSynced =
      customSynced !== undefined
        ? hasCloud && customSynced
        : hasCloud && String(localVal).trim() === String(cloudVal).trim();

    if (isSynced) {
      return (
        <div
          className="stats-cloud-meta is-synced"
          title="Синхронизировано: локально и в облаке одинаковые данные"
        >
          <DownloadSimple size={15} />
          <span className="stats-plus">+</span>
          <Cloud size={15} color="var(--color-accent-primary)" />
          <strong>{localVal}</strong>
        </div>
      );
    }

    return (
      <div className="stats-cloud-meta">
        <span className="stats-meta-part" title="Сохранено на этом устройстве">
          <DownloadSimple size={15} />
          <span>{localVal}</span>
        </span>
        {syncable && isSyncActive && (
          <span className="stats-meta-part" title="Сохранено в облаке">
            <Cloud size={15} color="var(--color-accent-primary)" />
            <strong>{cloudVal !== undefined ? cloudVal : '—'}</strong>
          </span>
        )}
      </div>
    );
  };

  const renderThemeDots = () => {
    const acc = localData.settings.accent;
    const cols = acc.useGradient
      ? acc.threeColors
        ? acc.lightColors.slice(0, 3)
        : acc.lightColors.slice(0, 2)
      : [acc.lightColors[0]];
    const themeBg =
      localData.settings.theme === 'night'
        ? '#000000'
        : localData.settings.theme === 'dark'
          ? '#212325'
          : localData.settings.theme === 'light'
            ? '#EAECEE'
            : 'linear-gradient(90deg, #EAECEE 50%, #212325 50%)';
    return (
      <span className="theme-indicator-dots">
        {cols.map((hex, i) => (
          <span key={i} className="theme-ind-dot" style={{ background: hex }} />
        ))}
        <span className="theme-ind-dot" style={{ background: themeBg }} title="Тема" />
        {localData.settings.glassmorphism && (
          <span className="theme-ind-dot is-glass" title="Стекло" />
        )}
      </span>
    );
  };

  const sidebarEl = (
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
                onSubTabChange?.('profile');
              }}
            >
              <span className="modal-nav-icon">
                <UserCircle size={20} weight={section === 'profile' && !mobileAtRoot ? 'fill' : 'regular'} />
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
                onSubTabChange?.('data');
              }}
            >
              <span className="modal-nav-icon">
                <Database size={20} weight={section === 'data' && !mobileAtRoot ? 'fill' : 'regular'} />
              </span>
              <span className="modal-nav-label">Мои данные</span>
              <CaretRight size={16} className="modal-nav-caret modal-mobile-only" />
            </button>
            <button
              type="button"
              className={`modal-nav-btn ${section === 'mcp' ? 'active' : ''}`}
              onClick={() => {
                setSection('mcp');
                setSubView('none');
                setMobileAtRoot(false);
                onSubTabChange?.('mcp');
              }}
            >
              <span className="modal-nav-icon">
                <PlugsConnected size={20} weight={section === 'mcp' && !mobileAtRoot ? 'fill' : 'regular'} />
              </span>
              <span className="modal-nav-label">Внешние сервисы</span>
              <CaretRight size={16} className="modal-nav-caret modal-mobile-only" />
            </button>
            {isAdmin && (
              <button
                type="button"
                className={`modal-nav-btn ${section === 'admin' ? 'active' : ''}`}
                onClick={() => {
                  setSection('admin');
                  setSubView('none');
                  setMobileAtRoot(false);
                  onSubTabChange?.('admin');
                }}
              >
                <span className="modal-nav-icon">
                  <ShieldCheck size={20} weight={section === 'admin' && !mobileAtRoot ? 'fill' : 'regular'} />
                </span>
                <span className="modal-nav-label">Админ-панель</span>
                <CaretRight size={16} className="modal-nav-caret modal-mobile-only" />
              </button>
            )}
          </div>
        </aside>
  );

  const contentPane = (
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
                  onClick={() => {
                    if (embedded && onEmbeddedBackToRoot) {
                      onEmbeddedBackToRoot();
                    } else {
                      setMobileAtRoot(true);
                      onSubTabChange?.(null);
                    }
                  }}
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
                    {(() => {
                      const rawDip = localData.diplomaGpa;
                      const parsedDip =
                        rawDip && rawDip !== 'none' && rawDip !== 'debts'
                          ? Number.parseFloat(rawDip)
                          : NaN;
                      if (Number.isFinite(parsedDip) && parsedDip > 0) {
                        return (
                          <>
                            <div
                              style={{
                                fontSize: '1.65rem',
                                fontWeight: 800,
                                color: 'var(--color-accent-primary)',
                                lineHeight: 1.1,
                              }}
                            >
                              {parsedDip.toFixed(2)}
                            </div>
                            <div
                              style={{
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                color: 'var(--color-text-secondary)',
                                letterSpacing: '0.04em',
                              }}
                            >
                              СРЕДНИЙ БАЛЛ ДИПЛОМА
                            </div>
                          </>
                        );
                      }
                      return (
                        <>
                          <Books size={24} color="var(--color-accent-primary)" />
                          <div
                            style={{
                              fontSize: '0.73rem',
                              fontWeight: 700,
                              color: 'var(--color-text-secondary)',
                              letterSpacing: '0.04em',
                            }}
                          >
                            ЛИШЬ НАЧИНАЮ УЧИТЬСЯ
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>

                <div className="profile-major-pill">
                  <DirectionIcon direction={student.faculty} size={18} color="var(--color-accent-primary)" />
                  <span className="muted">изучаю</span>
                  <strong style={{ color: 'var(--color-accent-primary)' }}>
                    {declineDirection(student.faculty)}
                  </strong>
                </div>

                {(() => {
                  const topUnlocked = achievements
                    .filter((a) => a.unlocked)
                    .sort((a, b) => b.level - a.level)
                    .slice(0, 3);
                  if (topUnlocked.length === 0) return null;
                  return (
                    <div
                      className="profile-badges-grid"
                      style={{
                        gridTemplateColumns: `repeat(${topUnlocked.length}, minmax(0, 1fr))`,
                      }}
                    >
                      {topUnlocked.map((a, idx) => {
                        const label =
                          idx === 0
                            ? `Я ${a.title}`
                            : idx === topUnlocked.length - 1 && topUnlocked.length > 1
                              ? `и ${a.title}`
                              : a.title;
                        return (
                          <div
                            key={a.id}
                            className={`profile-badge-tile ${idx === 0 || a.featured ? 'featured' : ''}`}
                          >
                            <span style={{ fontSize: '1.35rem' }}>{a.emoji}</span>
                            <span>{label}</span>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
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
                {demoMode ? (
                  <div className="modal-row">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                      <span className="data-icon-box" style={{ background: 'var(--color-highlight)', color: 'var(--color-text-secondary)' }}>
                        <LockSimple size={21} />
                      </span>
                      <div>
                        <div className="modal-row-title">Синхронизация данных недоступна</div>
                        <div className="modal-row-sub">
                          В демо-режиме облачная синхронизация E2EE отключена. Войдите в аккаунт ЕТИС, чтобы переносить данные между устройствами.
                        </div>
                      </div>
                    </div>
                  </div>
                ) : !isSyncActive ? (
                  <>
                    <div className="modal-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                        <span className="data-icon-box" style={{ background: 'var(--color-highlight)', color: 'var(--color-text-secondary)' }}>
                          <LockOpen size={21} />
                        </span>
                        <div>
                          <div className="modal-row-title">Сквозное шифрование (E2EE)</div>
                          <div className="modal-row-sub">
                            Синхронизация не настроена. Создайте ключ или войдите по имеющемуся.
                          </div>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="modal-row modal-row-clickable"
                      disabled={cloudBusy}
                      onClick={() => void handleCreateNewSyncKey()}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                        <span className="data-icon-box" style={{ background: 'var(--color-accent-active)', color: 'var(--color-accent-primary)' }}>
                          <ShieldPlus size={21} />
                        </span>
                        <div>
                          <div className="modal-row-title">Создать новый ключ</div>
                          <div className="modal-row-sub">Сгенерировать мастер-ключ</div>
                        </div>
                      </div>
                      <CaretRight size={16} color="var(--color-text-secondary)" />
                    </button>

                    <button
                      type="button"
                      className="modal-row modal-row-clickable"
                      onClick={() => {
                        setE2eeError(null);
                        setE2eeStatus(null);
                        setSubView('enter_key');
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                        <span className="data-icon-box" style={{ background: 'rgba(0, 122, 255, 0.14)', color: 'var(--color-blue)' }}>
                          <Devices size={21} />
                        </span>
                        <div>
                          <div className="modal-row-title">Войти по ключу с другого устройства</div>
                          <div className="modal-row-sub">Ввести 25-значный мастер-ключ</div>
                        </div>
                      </div>
                      <CaretRight size={16} color="var(--color-text-secondary)" />
                    </button>
                  </>
                ) : (
                  <>
                    <div className="modal-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                        <span className="data-icon-box" style={{ background: 'var(--color-green-soft)', color: 'var(--color-green)' }}>
                          <CloudCheck size={21} />
                        </span>
                        <div>
                          <div className="modal-row-title">Сквозное шифрование (E2EE)</div>
                          <div className="modal-row-sub">Данные зашифрованы ключом AES-GCM 256</div>
                        </div>
                      </div>
                    </div>

                    <div className="modal-row">
                      <div
                        style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0, cursor: 'pointer', flex: 1 }}
                        onClick={() => setRevealKey((v) => !v)}
                        title={revealKey ? 'Нажмите, чтобы скрыть' : 'Нажмите, чтобы показать ключ'}
                      >
                        <span className="data-icon-box" style={{ background: 'var(--color-accent-active)', color: 'var(--color-accent-primary)' }}>
                          <Key size={20} />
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
                        title="Скопировать ключ"
                      >
                        {copiedKey ? <Check size={17} color="var(--color-green)" /> : <Copy size={17} />}
                      </button>
                    </div>

                    <button
                      type="button"
                      className="modal-row modal-row-clickable"
                      onClick={() => setSubView('sync')}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                        <span className="data-icon-box" style={{ background: 'var(--color-highlight)', color: 'var(--color-accent-primary)' }}>
                          <SlidersHorizontal size={20} />
                        </span>
                        <div>
                          <div className="modal-row-title">Настройки синхронизации</div>
                          <div className="modal-row-sub">
                            Управление устройствами ({devicesList.length}) и типами данных
                          </div>
                        </div>
                      </div>
                      <CaretRight size={16} color="var(--color-text-secondary)" />
                    </button>

                    <button
                      type="button"
                      className="modal-row modal-row-clickable"
                      onClick={handleDisableSync}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                        <span className="data-icon-box" style={{ background: 'var(--color-red-soft)', color: 'var(--color-red)' }}>
                          <SignOut size={20} />
                        </span>
                        <div>
                          <div className="modal-row-title" style={{ color: 'var(--color-red)' }}>
                            Отключить синхронизацию
                          </div>
                          <div className="modal-row-sub">Удалить мастер-ключ с этого браузера</div>
                        </div>
                      </div>
                    </button>
                  </>
                )}
              </div>

              <div className="muted" style={{ padding: '0 6px', fontSize: '0.8rem', lineHeight: 1.45 }}>
                Синхронизация позволяет переносить ваши пары, заметки и цветовые темы между устройствами в зашифрованном виде. Логин и пароли в облако не отправляются.
              </div>

              {e2eeStatus && <div style={{ color: 'var(--color-green)', fontSize: '0.84rem', fontWeight: 600, padding: '0 6px' }}>{e2eeStatus}</div>}
              {e2eeError && <div style={{ color: 'var(--color-red)', fontSize: '0.84rem', padding: '0 6px' }}>{e2eeError}</div>}

              {/* Оффлайн-кэш расписания и оценок */}
              <div className="modal-group-card">
                <div className="modal-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    <span
                      className="data-icon-box"
                      style={{
                        background: cachedStats.weeksCached >= totalWeeksInSemester ? 'var(--color-green-soft)' : 'var(--color-highlight)',
                        color: cachedStats.weeksCached >= totalWeeksInSemester ? 'var(--color-green)' : 'var(--color-accent-primary)',
                      }}
                    >
                      <Database size={20} />
                    </span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="modal-row-title">Оффлайн-кэш расписания и оценок</div>
                      <div className="modal-row-sub">
                        В кэше: {cachedStats.weeksCached} из {totalWeeksInSemester} недель
                        {cachedStats.hasMarks ? ' · оценки сохранены' : ' · оценки ещё не загружены'}
                      </div>
                    </div>
                  </div>

                  {prefetchProgress && (prefetchRunning || prefetchProgress.done === prefetchProgress.total) && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
                        <span>{prefetchProgress.label}</span>
                        <span>
                          {Math.min(100, Math.round((prefetchProgress.done / Math.max(1, prefetchProgress.total)) * 100))}%
                        </span>
                      </div>
                      <div
                        style={{
                          height: 6,
                          borderRadius: 999,
                          background: 'var(--color-highlight)',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            height: '100%',
                            width: `${Math.min(100, Math.round((prefetchProgress.done / Math.max(1, prefetchProgress.total)) * 100))}%`,
                            background: 'var(--gradient-main)',
                            borderRadius: 999,
                            transition: 'width 0.2s ease',
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {prefetchError && (
                    <div style={{ color: 'var(--color-red)', fontSize: '0.82rem' }}>{prefetchError}</div>
                  )}

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {prefetchRunning ? (
                      <button
                        type="button"
                        className="btn"
                        style={{ color: 'var(--color-red)' }}
                        onClick={() => {
                          prefetchAbortRef.current = true;
                        }}
                      >
                        <X size={15} />
                        <span>Остановить</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-gradient"
                        disabled={demoMode}
                        onClick={() => void handlePrefetchAll()}
                      >
                        <DownloadSimple size={16} />
                        <span>Загрузить всё расписание и оценки</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Полный список «Мои данные» 1-в-1 с ЕТИС REBORN */}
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
                    {renderSyncIndicator(localData.customPairs.length, cloudCounts.cp, true)}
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
                    {renderSyncIndicator(localData.notes.length, cloudCounts.notes, true)}
                  </div>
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

                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">История оценок</div>
                    {renderSyncIndicator(localGradesCount, cloudCounts.grades, true)}
                  </div>
                  {Object.keys(localData.gradesSnapshot ?? {}).length > 0 && (
                    <button
                      type="button"
                      className="round-icon-btn danger"
                      onClick={() => onRestoreData({ ...localData, gradesSnapshot: {} })}
                      title="Очистить историю оценок"
                    >
                      <Trash size={16} />
                    </button>
                  )}
                </div>

                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Оффлайн-кэш</div>
                    {renderSyncIndicator(cacheStats.entries > 0 ? 'Сохранён' : 'Пусто', undefined, false)}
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

                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Средний балл диплома</div>
                    {renderSyncIndicator(localDiplomaVal, cloudCounts.gpa, true)}
                  </div>
                  {localData.diplomaGpa && (
                    <button
                      type="button"
                      className="round-icon-btn danger"
                      onClick={() => onRestoreData({ ...localData, diplomaGpa: null })}
                      title="Сбросить сохранённый средний балл"
                    >
                      <Trash size={16} />
                    </button>
                  )}
                </div>

                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Центр уведомлений</div>
                    {renderSyncIndicator(localNotifsCount, cloudCounts.notifs, true)}
                  </div>
                  {localNotifsCount > 0 && (
                    <button
                      type="button"
                      className="round-icon-btn danger"
                      onClick={() => onRestoreData({ ...localData, notificationsHistory: [] })}
                      title="Очистить историю уведомлений"
                    >
                      <Trash size={16} />
                    </button>
                  )}
                </div>

                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Файлы консультаций</div>
                    {renderSyncIndicator(localConsFilesCount, cloudCounts.cons, true)}
                  </div>
                  {localConsFilesCount > 0 && (
                    <button
                      type="button"
                      className="round-icon-btn danger"
                      onClick={() => onRestoreData({ ...localData, consultations: [], consultationTabsHidden: [] })}
                      title="Удалить файлы консультаций"
                    >
                      <Trash size={16} />
                    </button>
                  )}
                </div>

                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">История расписания</div>
                    {renderSyncIndicator(localWeeklyCount, cloudCounts.weekly, true)}
                  </div>
                  {localWeeklyCount > 0 && (
                    <button
                      type="button"
                      className="round-icon-btn danger"
                      onClick={() => onRestoreData({ ...localData, weeklyPairsHistory: {} })}
                      title="Очистить историю расписания"
                    >
                      <Trash size={16} />
                    </button>
                  )}
                </div>

                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Тема и цвета</div>
                    <div className="stats-cloud-meta">
                      {isSyncActive && cloudCounts.themeSig === localThemeSig ? (
                        <span className="stats-meta-part" title="Синхронизировано">
                          <DownloadSimple size={15} />
                          <span className="stats-plus">+</span>
                          <Cloud size={15} color="var(--color-accent-primary)" />
                          {renderThemeDots()}
                        </span>
                      ) : (
                        <>
                          <span className="stats-meta-part">
                            <DownloadSimple size={15} />
                            {renderThemeDots()}
                          </span>
                          {isSyncActive && (
                            <span className="stats-meta-part">
                              <Cloud size={15} color="var(--color-accent-primary)" />
                              <span>{cloudCounts.themeSig ? 'В облаке' : '—'}</span>
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Время использования</div>
                    {renderSyncIndicator(
                      `${localTimeSpentMin} мин`,
                      cloudCounts.timeSpentMin !== undefined ? `${cloudCounts.timeSpentMin} мин` : undefined,
                      true,
                    )}
                  </div>
                  {localTimeSpentMin > 0 && (
                    <button
                      type="button"
                      className="round-icon-btn danger"
                      onClick={() => onRestoreData({ ...localData, timeSpentSec: 0 })}
                      title="Сбросить счётчик времени"
                    >
                      <Trash size={16} />
                    </button>
                  )}
                </div>

                <div className="modal-row">
                  <div>
                    <div className="modal-row-title">Внешние календари</div>
                    {renderSyncIndicator(localExtCalsCount, cloudCounts.cals, true)}
                  </div>
                  {localExtCalsCount > 0 && (
                    <button
                      type="button"
                      className="round-icon-btn danger"
                      onClick={() => onRestoreData({ ...localData, externalCalendars: [], icsEvents: [] })}
                      title="Удалить внешние календари"
                    >
                      <Trash size={16} />
                    </button>
                  )}
                </div>
              </div>
            </>
          )}

          {section === 'data' && subView === 'enter_key' && (
            <>
              <div className="modal-group-card">
                <div className="modal-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 12 }}>
                  <div>
                    <div className="modal-row-title">Введите 25-значный мастер-ключ</div>
                    <div className="modal-row-sub" style={{ marginTop: 4 }}>
                      Поддерживаются ключи из ЕТИС REBORN (XXXXX-XXXXX-XXXXX-XXXXX-XXXXX) и ЕТИС EVOLVED.
                    </div>
                  </div>
                  <input
                    className="input"
                    style={{
                      background: 'var(--color-input)',
                      boxShadow: 'none',
                      fontFamily: 'monospace',
                      letterSpacing: '0.06em',
                      textTransform: 'uppercase',
                    }}
                    placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
                    value={connectKeyInput}
                    onChange={(e) => setConnectKeyInput(e.target.value)}
                    autoFocus
                  />
                  {e2eeError && (
                    <div style={{ color: 'var(--color-red)', fontSize: '0.84rem' }}>{e2eeError}</div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => setSubView('none')}
                    >
                      Отмена
                    </button>
                    <button
                      type="button"
                      className="btn btn-gradient"
                      disabled={cloudBusy || !connectKeyInput.trim()}
                      onClick={() => void handleCloudPull(connectKeyInput)}
                    >
                      {cloudBusy ? 'Подключаем…' : 'Войти по ключу'}
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}

          {section === 'data' && subView === 'sync' && isSyncActive && (
            <>
              {/* Список подключённых устройств 1-в-1 с Reborn (Скриншот 8) */}
              <div className="modal-group-card">
                {devicesList.map(([devId, dev]) => {
                  const isCurrent = devId === currentDeviceId;
                  const isMob = /ios|android/i.test(dev.os);
                  const isRebornDevice = !isCurrent && dev.client !== 'evolved';
                  return (
                    <div key={devId} className="modal-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
                        <span className="sync-device-icon">
                          {isMob ? <DeviceMobile size={22} /> : <Laptop size={22} />}
                        </span>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          {isCurrent ? (
                            <input
                              type="text"
                              className="sync-device-name-input"
                              value={deviceNameDraft}
                              onChange={(e) => setDeviceNameDraft(e.target.value)}
                              onBlur={handleRenameCurrentDevice}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                              }}
                              title="Нажмите, чтобы переименовать это устройство"
                            />
                          ) : (
                            <div className="sync-device-title-row">
                              <span className="modal-row-title">{dev.name}</span>
                              {isRebornDevice && (
                                <span
                                  className="sync-client-badge reborn"
                                  title="Устройство добавлено в ЕТИС REBORN"
                                >
                                  Reborn
                                </span>
                              )}
                            </div>
                          )}
                          <div className="modal-row-sub">
                            {dev.os} • В сети: {formatDeviceDate(dev.lastActive || dev.added || lastCloudTs || Date.now())}
                          </div>
                        </div>
                      </div>
                      {isCurrent ? (
                        <div className="sync-online-dot-wrap" title="Текущее устройство">
                          <span className="sync-online-dot" />
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="round-icon-btn danger"
                          onClick={() => void handleRemoveDevice(devId)}
                          title="Удалить устройство из списка"
                        >
                          <Minus size={16} weight="bold" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* 9 категорий синхронизации с iOS-переключателями (Скриншот 8) */}
              <div className="modal-group-card">
                {SYNC_PREF_ROWS.map((row) => (
                  <div key={row.key} className="modal-row">
                    <div style={{ paddingRight: 12 }}>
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

              {e2eeStatus && <div style={{ color: 'var(--color-green)', fontSize: '0.85rem', fontWeight: 600, padding: '0 4px' }}>{e2eeStatus}</div>}
              {e2eeError && <div style={{ color: 'var(--color-red)', fontSize: '0.85rem', padding: '0 4px' }}>{e2eeError}</div>}
            </>
          )}

          {section === 'admin' && isAdmin && (
            <>
              <div className="modal-group-card" style={{ padding: 12 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 10,
                    padding: '0 4px',
                  }}
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: '0.82rem', fontWeight: 700 }}>
                    <span className="bell-live-green-dot" />
                    <span>Активность сайта</span>
                  </div>
                  <button
                    type="button"
                    className="btn-soft-accent"
                    style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                    disabled={statsLoading}
                    onClick={() => {
                      setStatsLoading(true);
                      fetchAdminStats(localData.recoveryKey)
                        .then((st) => setAdminStats(st))
                        .catch(() => {})
                        .finally(() => setStatsLoading(false));
                    }}
                  >
                    {statsLoading ? '…' : 'Обновить'}
                  </button>
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                    gap: 8,
                  }}
                >
                  <div
                    style={{
                      background: 'var(--color-highlight)',
                      borderRadius: 14,
                      padding: '10px 12px',
                    }}
                  >
                    <div className="muted" style={{ fontSize: '0.73rem', fontWeight: 600 }}>
                      Онлайн сейчас
                    </div>
                    <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--color-green)', marginTop: 2 }}>
                      {adminStats ? adminStats.onlineNow : '—'}
                    </div>
                  </div>
                  <div
                    style={{
                      background: 'var(--color-highlight)',
                      borderRadius: 14,
                      padding: '10px 12px',
                    }}
                  >
                    <div className="muted" style={{ fontSize: '0.73rem', fontWeight: 600 }}>
                      Открыли с лендинга
                    </div>
                    <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--color-accent-primary)', marginTop: 2 }}>
                      {adminStats ? adminStats.landingOpensUnique : '—'}
                      {adminStats && adminStats.landingOpensTotal > adminStats.landingOpensUnique && (
                        <span className="muted" style={{ fontSize: '0.74rem', fontWeight: 600, marginLeft: 5 }}>
                          ({adminStats.landingOpensTotal})
                        </span>
                      )}
                    </div>
                  </div>
                  <div
                    style={{
                      background: 'var(--color-highlight)',
                      borderRadius: 14,
                      padding: '10px 12px',
                    }}
                  >
                    <div className="muted" style={{ fontSize: '0.73rem', fontWeight: 600 }}>
                      Установок PWA
                    </div>
                    <div style={{ fontSize: '1.35rem', fontWeight: 800, marginTop: 2 }}>
                      {adminStats ? adminStats.pwaInstalls : '—'}
                    </div>
                  </div>
                  <div
                    style={{
                      background: 'var(--color-highlight)',
                      borderRadius: 14,
                      padding: '10px 12px',
                    }}
                  >
                    <div className="muted" style={{ fontSize: '0.73rem', fontWeight: 600 }}>
                      Уникальных в /app
                    </div>
                    <div style={{ fontSize: '1.35rem', fontWeight: 800, marginTop: 2 }}>
                      {adminStats ? adminStats.uniqueUsers : '—'}
                    </div>
                  </div>
                </div>
              </div>

              <div className="modal-group-card" style={{ padding: 12 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 10,
                    padding: '0 4px',
                  }}
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: '0.82rem', fontWeight: 700 }}>
                    <Cloud size={15} weight="duotone" />
                    <span>Лимиты Cloudflare (Free Plan)</span>
                  </div>
                  <button
                    type="button"
                    className="btn-soft-accent"
                    style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                    disabled={cfLimitsLoading}
                    onClick={() => {
                      setCfLimitsLoading(true);
                      fetchAdminCloudflareLimits(localData.recoveryKey, true)
                        .then((lim) => setCfLimits(lim))
                        .catch(() => {})
                        .finally(() => setCfLimitsLoading(false));
                    }}
                  >
                    {cfLimitsLoading ? '…' : 'Обновить'}
                  </button>
                </div>

                {cfLimits && !cfLimits.configured ? (
                  <div
                    style={{
                      background: 'var(--color-highlight)',
                      borderRadius: 12,
                      padding: '10px 12px',
                      fontSize: '0.78rem',
                      lineHeight: 1.45,
                    }}
                  >
                    <div style={{ fontWeight: 700, marginBottom: 4 }}>
                      Подключите Cloudflare Analytics API для живых счётчиков
                    </div>
                    <div className="muted" style={{ marginBottom: 6 }}>
                      Создайте Read-Only токен (право <code>Account Analytics: Read</code>) и задайте два секрета Worker:
                    </div>
                    <code
                      style={{
                        display: 'block',
                        fontSize: '0.72rem',
                        padding: '6px 8px',
                        borderRadius: 8,
                        background: 'var(--color-surface)',
                        wordBreak: 'break-all',
                      }}
                    >
                      wrangler secret put CF_ACCOUNT_ID{'\n'}
                      wrangler secret put CF_API_TOKEN
                    </code>
                    <div className="muted" style={{ fontSize: '0.72rem', marginTop: 6 }}>
                      Дневные лимиты Free Plan (сброс в 05:00 по Перми / 00:00 UTC): Workers 100k req · CPU 10 мс · KV 100k чтений / 1k записей / 1k удалений / 1k list · 1 ГБ.
                    </div>
                  </div>
                ) : (
                  <>
                    {cfLimits?.error && (
                      <div
                        style={{
                          fontSize: '0.76rem',
                          color: 'var(--color-orange)',
                          background: 'var(--color-highlight)',
                          borderRadius: 10,
                          padding: '7px 10px',
                          marginBottom: 8,
                        }}
                      >
                        ⚠️ {cfLimits.error}
                      </div>
                    )}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {(
                        [
                          {
                            label: 'Workers запросы',
                            used: cfLimits?.workers.requests ?? 0,
                            limit: cfLimits?.workers.requestsLimit ?? 100_000,
                            format: (n: number) => n.toLocaleString('ru-RU'),
                          },
                          {
                            label: 'KV чтения',
                            used: cfLimits?.kv.reads ?? 0,
                            limit: cfLimits?.kv.readsLimit ?? 100_000,
                            format: (n: number) => n.toLocaleString('ru-RU'),
                          },
                          {
                            label: 'KV записи',
                            used: cfLimits?.kv.writes ?? 0,
                            limit: cfLimits?.kv.writesLimit ?? 1_000,
                            format: (n: number) => n.toLocaleString('ru-RU'),
                          },
                          {
                            label: 'KV удаления',
                            used: cfLimits?.kv.deletes ?? 0,
                            limit: cfLimits?.kv.deletesLimit ?? 1_000,
                            format: (n: number) => n.toLocaleString('ru-RU'),
                          },
                          {
                            label: 'KV list',
                            used: cfLimits?.kv.lists ?? 0,
                            limit: cfLimits?.kv.listsLimit ?? 1_000,
                            format: (n: number) => n.toLocaleString('ru-RU'),
                          },
                          {
                            label: `KV хранилище${cfLimits?.kv.keyCount ? ` (${cfLimits.kv.keyCount.toLocaleString('ru-RU')} кл.)` : ''}`,
                            used: cfLimits?.kv.storageBytes ?? 0,
                            limit: cfLimits?.kv.storageLimitBytes ?? 1024 * 1024 * 1024,
                            format: (n: number) => `${(n / (1024 * 1024)).toFixed(2)} МБ`,
                          },
                        ] as const
                      ).map((row) => {
                        const pct = row.limit > 0 ? Math.min(100, (row.used / row.limit) * 100) : 0;
                        const barColor =
                          pct >= 85
                            ? 'var(--color-red)'
                            : pct >= 60
                              ? 'var(--color-orange)'
                              : 'var(--color-green)';
                        return (
                          <div
                            key={row.label}
                            style={{
                              background: 'var(--color-highlight)',
                              borderRadius: 12,
                              padding: '8px 10px',
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'baseline',
                                fontSize: '0.76rem',
                                marginBottom: 5,
                                gap: 8,
                              }}
                            >
                              <span style={{ fontWeight: 600 }}>{row.label}</span>
                              <span style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                                {cfLimits ? row.format(row.used) : '—'}{' '}
                                <span className="muted" style={{ fontWeight: 500 }}>
                                  / {row.format(row.limit)} ({pct.toFixed(1)}%)
                                </span>
                              </span>
                            </div>
                            <div
                              style={{
                                height: 6,
                                borderRadius: 999,
                                background: 'var(--color-surface)',
                                overflow: 'hidden',
                              }}
                            >
                              <div
                                style={{
                                  width: `${pct}%`,
                                  height: '100%',
                                  borderRadius: 999,
                                  background: barColor,
                                  transition: 'width 0.25s ease',
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div
                      className="muted"
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        justifyContent: 'space-between',
                        gap: 6,
                        fontSize: '0.72rem',
                        marginTop: 8,
                        padding: '0 4px',
                      }}
                    >
                      <span>
                        CPU: P50 {cfLimits?.workers.cpuP50Ms != null ? `${cfLimits.workers.cpuP50Ms} мс` : '—'} · P99{' '}
                        {cfLimits?.workers.cpuP99Ms != null ? `${cfLimits.workers.cpuP99Ms} мс` : '—'} / 10 мс
                        {cfLimits && cfLimits.workers.errors > 0 ? ` · Ошибок: ${cfLimits.workers.errors}` : ''}
                      </span>
                      <span>Сброс в 05:00 по Перми (00:00 UTC)</span>
                    </div>
                  </>
                )}
              </div>

              <div className="segmented-capsule" style={{ marginBottom: 4 }}>
                <button
                  type="button"
                  className={`segment-btn ${adminTab === 'versions' ? 'active' : ''}`}
                  onClick={() => setAdminTab('versions')}
                >
                  Версии
                </button>
                {adminTab !== 'versions' && adminTab !== 'notifications' && (
                  <span className="tab-sep" />
                )}
                <button
                  type="button"
                  className={`segment-btn ${adminTab === 'notifications' ? 'active' : ''}`}
                  onClick={() => setAdminTab('notifications')}
                >
                  Рассылка
                </button>
                {adminTab !== 'notifications' && adminTab !== 'crashes' && (
                  <span className="tab-sep" />
                )}
                <button
                  type="button"
                  className={`segment-btn ${adminTab === 'crashes' ? 'active' : ''}`}
                  onClick={() => setAdminTab('crashes')}
                >
                  Краши{adminCrashes.length > 0 ? ` (${adminCrashes.length})` : ''}
                </button>
                {adminTab !== 'crashes' && adminTab !== 'tabs' && (
                  <span className="tab-sep" />
                )}
                <button
                  type="button"
                  className={`segment-btn ${adminTab === 'tabs' ? 'active' : ''}`}
                  onClick={() => setAdminTab('tabs')}
                >
                  Вкладки{adminUnknownTabs.length > 0 ? ` (${adminUnknownTabs.length})` : ''}
                </button>
              </div>

              {adminStatus && (
                <div style={{ color: 'var(--color-green)', fontSize: '0.84rem', fontWeight: 700, padding: '0 4px' }}>
                  {adminStatus}
                </div>
              )}
              {adminError && (
                <div style={{ color: 'var(--color-red)', fontSize: '0.84rem', fontWeight: 600, padding: '0 4px' }}>
                  {adminError}
                </div>
              )}

              {adminTab === 'versions' && (
                <>
                  <div className="modal-group-card">
                    <div className="modal-row">
                      <div className="modal-row-leading">
                        <span className="data-icon-box" style={{ background: 'var(--color-accent-active)', color: 'var(--color-accent-primary)' }}>
                          <Tag size={20} weight="duotone" />
                        </span>
                        <div>
                          <div className="modal-row-title">Текущая версия сайта</div>
                          <div className="modal-row-sub">
                            Хранится в Cloudflare KV и отображается у всех пользователей в разделе «Версия»
                          </div>
                        </div>
                      </div>
                      <span className="sync-device-badge" style={{ fontSize: '0.82rem' }}>
                        v{adminCfg?.currentVersion || '1.0.3'}
                      </span>
                    </div>
                  </div>

                  <form className="reborn-diary-editor" onSubmit={(e) => void handlePublishVersion(e)}>
                    <div className="reborn-cp-row-2">
                      <div className="reborn-pill-field">
                        <Tag size={17} className="reborn-pill-icon" />
                        <input
                          placeholder="Версия (напр. 1.1.0) *"
                          value={newVerNum}
                          onChange={(e) => setNewVerNum(e.target.value)}
                          required
                        />
                      </div>
                      <div className="reborn-pill-field">
                        <CalendarBlank size={17} className="reborn-pill-icon" />
                        <input
                          type="date"
                          value={newVerDate}
                          onChange={(e) => setNewVerDate(e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="reborn-pill-field">
                      <Sparkle size={17} className="reborn-pill-icon" />
                      <input
                        placeholder="Короткий заголовок релиза (опционально)"
                        value={newVerTitle}
                        onChange={(e) => setNewVerTitle(e.target.value)}
                      />
                    </div>
                    <textarea
                      className="reborn-diary-textarea"
                      rows={3}
                      placeholder="Список изменений в этой версии..."
                      value={newVerNotes}
                      onChange={(e) => setNewVerNotes(e.target.value)}
                    />
                    <div className="reborn-cp-actions">
                      <button
                        type="submit"
                        className="btn btn-gradient reborn-cp-submit"
                        disabled={adminBusy || !newVerNum.trim()}
                      >
                        {adminBusy ? 'Сохраняем…' : 'Опубликовать версию'}
                      </button>
                    </div>
                  </form>

                  <div className="modal-group-card">
                    <div className="modal-row">
                      <div className="modal-row-title">История версий ({adminCfg?.versions.length ?? 0})</div>
                    </div>
                    {(adminCfg?.versions ?? []).length === 0 ? (
                      <div className="modal-row muted">Пока нет опубликованных версий</div>
                    ) : (
                      (adminCfg?.versions ?? []).map((v) => {
                        const isCur = v.version === adminCfg?.currentVersion;
                        return (
                          <div key={v.id} className="modal-row" style={{ alignItems: 'flex-start' }}>
                            <div style={{ minWidth: 0, flex: 1, paddingRight: 10 }}>
                              <div className="modal-row-title" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <span>v{v.version}</span>
                                {v.title && <span className="muted">· {v.title}</span>}
                                {isCur && <span className="sync-device-badge">ТЕКУЩАЯ</span>}
                              </div>
                              <div className="modal-row-sub" style={{ marginTop: 2 }}>{v.date}</div>
                              {v.notes && (
                                <div style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)', marginTop: 4, whiteSpace: 'pre-wrap' }}>
                                  {v.notes}
                                </div>
                              )}
                            </div>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                              {!isCur && (
                                <button
                                  type="button"
                                  className="btn"
                                  style={{ padding: '5px 10px', fontSize: '0.76rem' }}
                                  disabled={adminBusy}
                                  onClick={() => void handleSetCurrentVersion(v.version)}
                                >
                                  Активная
                                </button>
                              )}
                              <button
                                type="button"
                                className="diary-icon-btn danger"
                                disabled={adminBusy}
                                onClick={() => void handleDeleteVersion(v.id)}
                                title="Удалить версию"
                              >
                                <Trash size={16} />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              )}

              {adminTab === 'notifications' && (
                <>
                  <form className="reborn-diary-editor" onSubmit={(e) => void handlePublishNotification(e)}>
                    <div className="reborn-cp-row-2">
                      <div className="reborn-pill-field">
                        <Megaphone size={17} className="reborn-pill-icon" />
                        <input
                          placeholder="Категория (напр. ОБНОВЛЕНИЕ) *"
                          value={notifCategory}
                          onChange={(e) => setNotifCategory(e.target.value)}
                          required
                        />
                      </div>
                      <div className="reborn-pill-field">
                        <Sparkle size={17} className="reborn-pill-icon" />
                        <select
                          value={notifType}
                          onChange={(e) =>
                            setNotifType(e.target.value as 'info' | 'success' | 'warning' | 'error')
                          }
                        >
                          <option value="info">Информация (синий)</option>
                          <option value="success">Успех / Релиз (зелёный)</option>
                          <option value="warning">Внимание (оранжевый)</option>
                          <option value="error">Важно / Сбой (красный)</option>
                        </select>
                      </div>
                    </div>

                    <div className="reborn-pill-field">
                      <BookOpen size={17} className="reborn-pill-icon" />
                      <input
                        placeholder="Заголовок уведомления (напр. Вышла версия 1.1.0)"
                        value={notifSubject}
                        onChange={(e) => setNotifSubject(e.target.value)}
                      />
                    </div>

                    <textarea
                      className="reborn-diary-textarea"
                      rows={3}
                      placeholder="Текст уведомления для всех пользователей *"
                      value={notifBody}
                      onChange={(e) => setNotifBody(e.target.value)}
                      required
                    />

                    <div className="reborn-cp-row-2">
                      <div className="reborn-pill-field">
                        <Alarm size={17} className="reborn-pill-icon" />
                        <select value={notifIcon} onChange={(e) => setNotifIcon(e.target.value)}>
                          <option value="campaign">Иконка: Рупор / Объявление</option>
                          <option value="auto_awesome">Иконка: Обновление / Искра</option>
                          <option value="school">Иконка: Учёба / Оценки</option>
                          <option value="alarm">Иконка: Будильник / Важно</option>
                          <option value="sync">Иконка: Синхронизация</option>
                        </select>
                      </div>
                      <div className="reborn-pill-field">
                        <SlidersHorizontal size={17} className="reborn-pill-icon" />
                        <select
                          value={notifTargetUrl}
                          onChange={(e) => setNotifTargetUrl(e.target.value)}
                        >
                          <option value="">Без перехода при клике</option>
                          <option value="#settings">Открыть Настройки / Версию</option>
                          <option value="#diary">Открыть Дневник</option>
                          <option value="#announces">Открыть Объявления</option>
                          <option value="stu.signs">Открыть Оценки</option>
                        </select>
                      </div>
                    </div>

                    <div className="reborn-cp-actions">
                      <button
                        type="button"
                        className="btn"
                        onClick={() =>
                          emitPush(
                            notifSubject.trim() || notifCategory.trim() || 'Уведомление',
                            notifBody.trim() || 'Пример всплывающей карточки уведомления',
                            notifType,
                            {
                              eyebrow: notifCategory.trim() || 'ОБЪЯВЛЕНИЕ',
                              icon: notifIcon,
                            },
                          )
                        }
                      >
                        Превью сверху
                      </button>
                      <button
                        type="submit"
                        className="btn btn-gradient reborn-cp-submit"
                        disabled={adminBusy || !notifCategory.trim() || !notifBody.trim()}
                      >
                        <PaperPlaneRight size={16} weight="bold" />
                        {adminBusy ? 'Отправка…' : 'Отправить всем'}
                      </button>
                    </div>
                  </form>

                  <div className="modal-group-card">
                    <div className="modal-row">
                      <div className="modal-row-title">
                        Опубликованные рассылки ({adminCfg?.notifications.length ?? 0})
                      </div>
                    </div>
                    {(adminCfg?.notifications ?? []).length === 0 ? (
                      <div className="modal-row muted">Рассылок пока нет</div>
                    ) : (
                      (adminCfg?.notifications ?? []).map((n) => (
                        <div key={n.id} className="modal-row" style={{ alignItems: 'flex-start' }}>
                          <div style={{ minWidth: 0, flex: 1, paddingRight: 10 }}>
                            <div className="modal-row-title">
                              {n.subject || n.title}
                              {!n.active && (
                                <span className="muted" style={{ marginLeft: 8, fontSize: '0.75rem' }}>
                                  (скрыто)
                                </span>
                              )}
                            </div>
                            <div className="modal-row-sub">
                              {n.title.toUpperCase()} · {formatDeviceDate(n.createdAt)}
                            </div>
                            <div style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)', marginTop: 4 }}>
                              {n.body}
                            </div>
                          </div>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                            <IosSwitch
                              checked={n.active !== false}
                              onChange={(v) => void handleToggleBroadcast(n.id, v)}
                            />
                            <button
                              type="button"
                              className="diary-icon-btn danger"
                              disabled={adminBusy}
                              onClick={() => void handleDeleteBroadcast(n.id)}
                              title="Удалить уведомление"
                            >
                              <Trash size={16} />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}

              {adminTab === 'crashes' && (
                <>
                  <div className="modal-group-card">
                    <div className="modal-row">
                      <div>
                        <div className="modal-row-title">Отчёты о сбоях ({adminCrashes.length})</div>
                        <div className="modal-row-sub">
                          Обезличенные ошибки JS/React, сгруппированные по стектрейсу
                        </div>
                      </div>
                      <div style={{ display: 'inline-flex', gap: 8, flexShrink: 0 }}>
                        <button
                          type="button"
                          className="btn"
                          disabled={crashesLoading}
                          onClick={() => {
                            setCrashesLoading(true);
                            fetchAdminCrashes(localData.recoveryKey)
                              .then((list) => setAdminCrashes(list))
                              .catch(() => setAdminError('Не удалось обновить список крашей'))
                              .finally(() => setCrashesLoading(false));
                          }}
                        >
                          {crashesLoading ? '…' : 'Обновить'}
                        </button>
                        {adminCrashes.length > 0 && (
                          <button
                            type="button"
                            className="btn"
                            style={{ color: 'var(--color-red)' }}
                            disabled={adminBusy}
                            onClick={async () => {
                              if (!window.confirm('Очистить все отчёты о сбоях?')) return;
                              setAdminBusy(true);
                              try {
                                const next = await deleteAdminCrash(localData.recoveryKey);
                                setAdminCrashes(next);
                                setAdminStatus('Все отчёты очищены');
                              } catch {
                                setAdminError('Не удалось очистить отчёты');
                              } finally {
                                setAdminBusy(false);
                              }
                            }}
                          >
                            Очистить
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {adminCrashes.length === 0 ? (
                    <div className="modal-group-card">
                      <div className="modal-row">
                        <span className="muted" style={{ fontSize: '0.88rem' }}>
                          {crashesLoading ? 'Загружаем отчёты…' : 'Крашей пока нет — всё работает стабильно.'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="modal-group-card">
                      {adminCrashes.map((cr) => {
                        const expanded = expandedCrashId === cr.id;
                        const debugDump = [
                          `[${cr.kind.toUpperCase()} ×${cr.count}] ${cr.message}`,
                          `Routes: ${cr.routes.join(', ') || '-'}`,
                          `Platforms: ${cr.platforms.join(', ') || '-'}`,
                          cr.buildTime ? `Build: ${cr.buildTime}` : '',
                          cr.stack ? `\nStack:\n${cr.stack}` : '',
                          cr.componentStack ? `\nComponentStack:\n${cr.componentStack}` : '',
                        ]
                          .filter(Boolean)
                          .join('\n');
                        return (
                          <div
                            key={cr.id}
                            className="modal-row"
                            style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'flex-start',
                                justifyContent: 'space-between',
                                gap: 10,
                              }}
                            >
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
                                  <span
                                    className="sync-device-badge"
                                    style={{
                                      background:
                                        cr.kind === 'nav'
                                          ? 'var(--color-accent-active)'
                                          : 'rgba(255, 59, 48, 0.14)',
                                      color:
                                        cr.kind === 'nav'
                                          ? 'var(--color-accent-primary)'
                                          : 'var(--color-red)',
                                      fontSize: '0.72rem',
                                    }}
                                  >
                                    {cr.kind === 'nav' ? 'НОВАЯ ВКЛАДКА' : cr.kind.toUpperCase()} ×{cr.count}
                                  </span>
                                  <span className="muted" style={{ fontSize: '0.76rem' }}>
                                    {formatDeviceDate(cr.lastSeen)}
                                  </span>
                                </div>
                                <div
                                  className="modal-row-title"
                                  style={{ wordBreak: 'break-word', fontSize: '0.88rem' }}
                                >
                                  {cr.message}
                                </div>
                                <div className="modal-row-sub" style={{ marginTop: 3 }}>
                                  {cr.routes.join(', ')}
                                  {cr.platforms.length > 0 ? ` · ${cr.platforms[0]}` : ''}
                                </div>
                              </div>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                                <button
                                  type="button"
                                  className="diary-icon-btn"
                                  title="Скопировать отчёт"
                                  onClick={() => {
                                    void navigator.clipboard?.writeText(debugDump).catch(() => {});
                                    setCopiedCrashId(cr.id);
                                    window.setTimeout(() => setCopiedCrashId(null), 1500);
                                  }}
                                >
                                  {copiedCrashId === cr.id ? <Check size={15} /> : <Copy size={15} />}
                                </button>
                                <button
                                  type="button"
                                  className="diary-icon-btn danger"
                                  title="Отметить решённым и удалить"
                                  disabled={adminBusy}
                                  onClick={async () => {
                                    setAdminBusy(true);
                                    try {
                                      const next = await deleteAdminCrash(localData.recoveryKey, cr.id);
                                      setAdminCrashes(next);
                                    } catch {
                                      setAdminError('Не удалось удалить отчёт');
                                    } finally {
                                      setAdminBusy(false);
                                    }
                                  }}
                                >
                                  <Trash size={15} />
                                </button>
                              </div>
                            </div>

                            {(cr.stack || cr.componentStack) && (
                              <div>
                                <button
                                  type="button"
                                  className="btn-soft-accent"
                                  style={{ padding: '4px 10px', fontSize: '0.76rem' }}
                                  onClick={() => setExpandedCrashId(expanded ? null : cr.id)}
                                >
                                  {expanded ? 'Скрыть стек' : 'Показать стектрейс'}
                                </button>
                                {expanded && (
                                  <pre
                                    style={{
                                      marginTop: 8,
                                      padding: 10,
                                      borderRadius: 12,
                                      background: 'var(--color-highlight)',
                                      fontSize: '0.72rem',
                                      lineHeight: 1.45,
                                      overflowX: 'auto',
                                      whiteSpace: 'pre-wrap',
                                      wordBreak: 'break-word',
                                      color: 'var(--color-text-secondary)',
                                    }}
                                  >
                                    {[cr.stack, cr.componentStack].filter(Boolean).join('\n\n')}
                                  </pre>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {adminTab === 'tabs' && (
                <>
                  <div className="modal-group-card">
                    <div className="modal-row">
                      <div>
                        <div className="modal-row-title">
                          Неизвестные вкладки ЕТИС ({adminUnknownTabs.length})
                        </div>
                        <div className="modal-row-sub">
                          Обезличенные HTML-снимки и структура вкладок, которых ещё нет в клиенте
                        </div>
                      </div>
                      <div style={{ display: 'inline-flex', gap: 8, flexShrink: 0 }}>
                        <button
                          type="button"
                          className="btn"
                          disabled={unknownTabsLoading}
                          onClick={() => {
                            setUnknownTabsLoading(true);
                            fetchAdminUnknownTabs(localData.recoveryKey)
                              .then((list) => setAdminUnknownTabs(list))
                              .catch(() => setAdminError('Не удалось обновить список вкладок'))
                              .finally(() => setUnknownTabsLoading(false));
                          }}
                        >
                          {unknownTabsLoading ? '…' : 'Обновить'}
                        </button>
                        {adminUnknownTabs.length > 0 && (
                          <button
                            type="button"
                            className="btn"
                            style={{ color: 'var(--color-red)' }}
                            disabled={adminBusy}
                            onClick={async () => {
                              if (!window.confirm('Удалить все сохранённые неизвестные вкладки и их HTML?')) return;
                              setAdminBusy(true);
                              try {
                                const next = await deleteAdminUnknownTab(localData.recoveryKey);
                                setAdminUnknownTabs(next);
                                setTabHtmlCache({});
                                setExpandedTabId(null);
                                setAdminStatus('Список вкладок очищен');
                              } catch {
                                setAdminError('Не удалось очистить список вкладок');
                              } finally {
                                setAdminBusy(false);
                              }
                            }}
                          >
                            Очистить
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {adminUnknownTabs.length === 0 ? (
                    <div className="modal-group-card">
                      <div className="modal-row">
                        <span className="muted" style={{ fontSize: '0.88rem' }}>
                          {unknownTabsLoading
                            ? 'Загружаем список вкладок…'
                            : 'Неизвестных вкладок ЕТИС пока не обнаружено.'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="modal-group-card">
                      {adminUnknownTabs.map((tab) => {
                        const expanded = expandedTabId === tab.id;
                        const cachedHtml = tabHtmlCache[tab.id];
                        const isLoadingHtml = tabHtmlLoadingId === tab.id;

                        const ensureHtml = async (): Promise<string | null> => {
                          if (!tab.hasHtml) return null;
                          if (tabHtmlCache[tab.id]) return tabHtmlCache[tab.id];
                          setTabHtmlLoadingId(tab.id);
                          try {
                            const res = await fetchAdminUnknownTabHtml(localData.recoveryKey, tab.id);
                            setTabHtmlCache((prev) => ({ ...prev, [tab.id]: res.html }));
                            return res.html;
                          } catch {
                            setAdminError('Не удалось загрузить HTML-снимок вкладки');
                            return null;
                          } finally {
                            setTabHtmlLoadingId(null);
                          }
                        };

                        const formatDump = (html: string | null) =>
                          [
                            `=== Неизвестная вкладка ЕТИС ===`,
                            `Title: ${tab.title}`,
                            `Href: ${tab.href}`,
                            tab.sampleRawHrefs?.length ? `RawHrefs: ${tab.sampleRawHrefs.join(', ')}` : '',
                            `Count: ${tab.count}`,
                            tab.pageTitle ? `PageTitle: ${tab.pageTitle}` : '',
                            typeof tab.tablesCount === 'number' || typeof tab.formsCount === 'number'
                              ? `Tables: ${tab.tablesCount ?? 0}, Forms: ${tab.formsCount ?? 0}`
                              : '',
                            tab.headings?.length ? `Headings: ${tab.headings.join(' | ')}` : '',
                            tab.subTabs?.length
                              ? `SubTabs:\n${tab.subTabs.map((s) => `  - ${s.title} (${s.href})`).join('\n')}`
                              : '',
                            html ? `\n--- HTML (${tab.htmlSize ?? html.length} chars) ---\n${html}` : '',
                          ]
                            .filter(Boolean)
                            .join('\n');

                        return (
                          <div
                            key={tab.id}
                            className="modal-row"
                            style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'flex-start',
                                justifyContent: 'space-between',
                                gap: 10,
                              }}
                            >
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
                                  <span
                                    className="sync-device-badge"
                                    style={{
                                      background: tab.hasHtml
                                        ? 'rgba(52, 199, 89, 0.14)'
                                        : 'rgba(255, 149, 0, 0.14)',
                                      color: tab.hasHtml ? 'var(--color-green)' : '#f59e0b',
                                      fontSize: '0.72rem',
                                    }}
                                  >
                                    {tab.hasHtml
                                      ? `HTML · ${((tab.htmlSize ?? 0) / 1024).toFixed(1)} КБ${tab.truncated ? '+' : ''}`
                                      : 'БЕЗ HTML'}
                                  </span>
                                  <span
                                    className="sync-device-badge"
                                    style={{
                                      background: 'var(--color-accent-active)',
                                      color: 'var(--color-accent-primary)',
                                      fontSize: '0.72rem',
                                    }}
                                  >
                                    ×{tab.count}
                                  </span>
                                  <span className="muted" style={{ fontSize: '0.76rem' }}>
                                    {formatDeviceDate(tab.lastSeen)}
                                  </span>
                                </div>

                                <div
                                  className="modal-row-title"
                                  style={{ wordBreak: 'break-word', fontSize: '0.9rem' }}
                                >
                                  {tab.title}
                                </div>
                                <div
                                  className="modal-row-sub"
                                  style={{
                                    marginTop: 2,
                                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                                    fontSize: '0.76rem',
                                    wordBreak: 'break-all',
                                  }}
                                >
                                  {tab.sampleRawHrefs?.[0] || tab.href}
                                </div>

                                {(typeof tab.tablesCount === 'number' ||
                                  typeof tab.formsCount === 'number' ||
                                  (tab.subTabs && tab.subTabs.length > 0)) && (
                                  <div className="modal-row-sub" style={{ marginTop: 4 }}>
                                    {[
                                      typeof tab.tablesCount === 'number' ? `Таблиц: ${tab.tablesCount}` : '',
                                      typeof tab.formsCount === 'number' ? `Форм: ${tab.formsCount}` : '',
                                      tab.subTabs && tab.subTabs.length > 0
                                        ? `Подвкладок: ${tab.subTabs.length}`
                                        : '',
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </div>
                                )}

                                {tab.subTabs && tab.subTabs.length > 0 && (
                                  <div
                                    style={{
                                      marginTop: 6,
                                      display: 'flex',
                                      flexWrap: 'wrap',
                                      gap: 4,
                                    }}
                                  >
                                    {tab.subTabs.slice(0, 8).map((st, stIdx) => (
                                      <span
                                        key={`${st.href}-${stIdx}`}
                                        style={{
                                          fontSize: '0.72rem',
                                          padding: '2px 7px',
                                          borderRadius: 8,
                                          background: 'var(--color-highlight)',
                                          color: 'var(--color-text-secondary)',
                                        }}
                                        title={st.href}
                                      >
                                        {st.title}
                                      </span>
                                    ))}
                                  </div>
                                )}

                                {!tab.hasHtml && tab.captureError && (
                                  <div
                                    className="modal-row-sub"
                                    style={{ marginTop: 4, color: 'var(--color-red)' }}
                                  >
                                    {tab.captureError}
                                  </div>
                                )}
                              </div>

                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                                <button
                                  type="button"
                                  className="diary-icon-btn"
                                  title="Скопировать полный отчёт (метаданные + HTML)"
                                  disabled={isLoadingHtml}
                                  onClick={async () => {
                                    const html = await ensureHtml();
                                    void navigator.clipboard?.writeText(formatDump(html)).catch(() => {});
                                    setCopiedTabId(tab.id);
                                    window.setTimeout(() => setCopiedTabId(null), 1500);
                                  }}
                                >
                                  {copiedTabId === tab.id ? <Check size={15} /> : <Copy size={15} />}
                                </button>
                                {tab.hasHtml && (
                                  <button
                                    type="button"
                                    className="diary-icon-btn"
                                    title="Скачать .html слепок"
                                    disabled={isLoadingHtml}
                                    onClick={async () => {
                                      const html = await ensureHtml();
                                      if (!html) return;
                                      const safeName = tab.href.replace(/[^a-z0-9._-]+/gi, '_') || tab.id;
                                      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
                                      const url = URL.createObjectURL(blob);
                                      const a = document.createElement('a');
                                      a.href = url;
                                      a.download = `etis-${safeName}.html`;
                                      document.body.appendChild(a);
                                      a.click();
                                      a.remove();
                                      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                                    }}
                                  >
                                    <DownloadSimple size={15} />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="diary-icon-btn danger"
                                  title="Отметить поддержанной и удалить"
                                  disabled={adminBusy}
                                  onClick={async () => {
                                    setAdminBusy(true);
                                    try {
                                      const next = await deleteAdminUnknownTab(localData.recoveryKey, tab.id);
                                      setAdminUnknownTabs(next);
                                      if (expandedTabId === tab.id) setExpandedTabId(null);
                                    } catch {
                                      setAdminError('Не удалось удалить вкладку');
                                    } finally {
                                      setAdminBusy(false);
                                    }
                                  }}
                                >
                                  <Trash size={15} />
                                </button>
                              </div>
                            </div>

                            {tab.hasHtml && (
                              <div>
                                <button
                                  type="button"
                                  className="btn-soft-accent"
                                  style={{ padding: '4px 10px', fontSize: '0.76rem' }}
                                  disabled={isLoadingHtml}
                                  onClick={async () => {
                                    if (expanded) {
                                      setExpandedTabId(null);
                                      return;
                                    }
                                    await ensureHtml();
                                    setExpandedTabId(tab.id);
                                  }}
                                >
                                  {isLoadingHtml
                                    ? 'Загрузка HTML…'
                                    : expanded
                                      ? 'Скрыть HTML'
                                      : 'Показать HTML-снимок'}
                                </button>
                                {expanded && cachedHtml && (
                                  <pre
                                    style={{
                                      marginTop: 8,
                                      padding: 10,
                                      borderRadius: 12,
                                      background: 'var(--color-highlight)',
                                      fontSize: '0.7rem',
                                      lineHeight: 1.45,
                                      maxHeight: 360,
                                      overflow: 'auto',
                                      whiteSpace: 'pre-wrap',
                                      wordBreak: 'break-word',
                                      color: 'var(--color-text-secondary)',
                                    }}
                                  >
                                    {cachedHtml}
                                  </pre>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {section === 'mcp' && (
            <>
              {demoMode ? (
                <div className="modal-group-card">
                  <div className="modal-row">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                      <span
                        className="data-icon-box"
                        style={{
                          background: 'var(--color-highlight)',
                          color: 'var(--color-text-secondary)',
                        }}
                      >
                        <LockSimple size={21} />
                      </span>
                      <div>
                        <div className="modal-row-title">Внешние сервисы недоступны в демо-режиме</div>
                        <div className="modal-row-sub">
                          Войдите в аккаунт ЕТИС, чтобы создать токен доступа и подключить Telegram-бота или ИИ-агентов (MCP).
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <>
              <div className="modal-group-card">
                <div className="modal-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    <span
                      className="data-icon-box"
                      style={{
                        background: mcpStatus?.exists ? 'var(--color-green-soft)' : 'var(--color-highlight)',
                        color: mcpStatus?.exists ? 'var(--color-green)' : 'var(--color-accent-primary)',
                      }}
                    >
                      <Robot size={21} />
                    </span>
                    <div>
                      <div className="modal-row-title" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span>{mcpStatus?.exists ? 'Токен доступа активен' : 'Подключение внешних сервисов'}</span>
                        {mcpStatus?.exists && mcpStatus.autoRelogin && (
                          <span
                            className="sync-device-badge"
                            style={{
                              background: 'var(--color-green-soft)',
                              color: 'var(--color-green)',
                              fontSize: '0.72rem',
                            }}
                          >
                            Автопродление 24/7
                          </span>
                        )}
                      </div>
                      <div className="modal-row-sub">
                        {mcpStatus?.exists
                          ? `Токен: ${mcpStatus.maskedToken}${mcpStatus.lastUsedAt ? ` · использован ${formatDeviceDate(mcpStatus.lastUsedAt)}` : ''}`
                          : 'Единый токен для Telegram-бота @etisevolved_app и ИИ-агентов (Claude, Cursor и др. по MCP).'}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="modal-row" style={{ gap: 10 }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="modal-row-title">Telegram-бот (@etisevolved_app)</div>
                    <div className="modal-row-sub">
                      Расписание, оценки КТ, объявления и изменения ЕТИС прямо в Telegram по команде{' '}
                      <code>/connect &lt;токен&gt;</code>.
                    </div>
                  </div>
                  <a
                    href="https://t.me/etisevolved_app"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn"
                    style={{ padding: '7px 12px', fontSize: '0.8rem', flexShrink: 0, textDecoration: 'none' }}
                  >
                    <span>Открыть бота</span>
                  </a>
                </div>

                <div className="modal-row" style={{ gap: 10 }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="modal-row-title">URL MCP-сервера</div>
                    <div
                      className="modal-row-sub"
                      style={{ fontFamily: 'monospace', wordBreak: 'break-all' }}
                    >
                      {mcpEndpointUrl}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn"
                    style={{ padding: '7px 12px', fontSize: '0.8rem', flexShrink: 0 }}
                    onClick={() => void copyMcpText('url', mcpEndpointUrl)}
                  >
                    {copiedMcpPart === 'url' ? <Check size={14} /> : <Copy size={14} />}
                    <span>{copiedMcpPart === 'url' ? 'Скопировано' : 'Копировать'}</span>
                  </button>
                </div>

                <div className="modal-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <div>
                      <div className="modal-row-title">Автопродление сессии (24/7)</div>
                      <div className="modal-row-sub">
                        Автоматически перевходит в ЕТИС при истечении сессии. Логин и пароль шифруются самим токеном (AES-256) — сервер не может их расшифровать без запроса от бота или ИИ-агента.
                      </div>
                    </div>
                    <IosSwitch checked={mcpAutoRelogin} onChange={setMcpAutoRelogin} />
                  </div>
                  {mcpAutoRelogin && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <input
                        className="input"
                        type="text"
                        autoComplete="username"
                        placeholder="Email"
                        value={mcpLoginInput}
                        onChange={(e) => setMcpLoginInput(e.target.value)}
                      />
                      <input
                        className="input"
                        type="password"
                        autoComplete="current-password"
                        placeholder="Пароль"
                        value={mcpPasswordInput}
                        onChange={(e) => setMcpPasswordInput(e.target.value)}
                      />
                    </div>
                  )}
                </div>

                <div className="modal-row">
                  <div className="mcp-actions-row">
                    <button
                      type="button"
                      className="btn btn-gradient mcp-action-btn"
                      disabled={mcpBusy}
                      onClick={() => void handleCreateMcpToken()}
                    >
                      <Key size={15} />
                      <span>{mcpStatus?.exists ? 'Перевыпустить токен' : 'Создать токен'}</span>
                    </button>

                    {mcpStatus?.exists && (
                      <>
                        <button
                          type="button"
                          className="btn mcp-action-btn"
                          disabled={mcpBusy}
                          onClick={() => void handleSyncMcpToken()}
                        >
                          <Repeat size={15} />
                          <span>Обновить сессию ЕТИС</span>
                        </button>

                        <button
                          type="button"
                          className="btn mcp-action-btn mcp-action-revoke"
                          disabled={mcpBusy}
                          onClick={() => void handleRevokeMcpToken()}
                        >
                          <Trash size={15} />
                          <span>Отозвать</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {mcpError && (
                <div style={{ color: 'var(--color-red)', fontSize: '0.84rem', padding: '0 6px' }}>
                  {mcpError}
                </div>
              )}

              {mcpCreatedToken && (
                <div className="modal-group-card">
                  <div className="modal-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <div className="modal-row-title">Новый токен доступа (показывается один раз)</div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn"
                          style={{ padding: '5px 10px', fontSize: '0.78rem' }}
                          onClick={() => void copyMcpText('tg', `/connect ${mcpCreatedToken}`)}
                        >
                          {copiedMcpPart === 'tg' ? <Check size={14} /> : <Copy size={14} />}
                          <span>{copiedMcpPart === 'tg' ? 'Скопировано' : 'Команда для Telegram'}</span>
                        </button>
                        <button
                          type="button"
                          className="btn"
                          style={{ padding: '5px 10px', fontSize: '0.78rem' }}
                          onClick={() => void copyMcpText('token', mcpCreatedToken)}
                        >
                          {copiedMcpPart === 'token' ? <Check size={14} /> : <Copy size={14} />}
                          <span>{copiedMcpPart === 'token' ? 'Скопировано' : 'Копировать токен'}</span>
                        </button>
                      </div>
                    </div>
                    <div
                      style={{
                        padding: '10px 12px',
                        borderRadius: 12,
                        background: 'var(--color-highlight)',
                        fontFamily: 'monospace',
                        fontSize: '0.8rem',
                        wordBreak: 'break-all',
                        color: 'var(--color-text-primary)',
                      }}
                    >
                      {mcpCreatedToken}
                    </div>
                  </div>

                  <div className="modal-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div className="modal-row-title">Конфиг для Cursor / Claude / MCP-клиента</div>
                      <button
                        type="button"
                        className="btn"
                        style={{ padding: '5px 10px', fontSize: '0.78rem' }}
                        onClick={() =>
                          void copyMcpText(
                            'config',
                            JSON.stringify(
                              {
                                mcpServers: {
                                  'etis-evolved': {
                                    url: mcpEndpointUrl,
                                    headers: {
                                      Authorization: `Bearer ${mcpCreatedToken}`,
                                    },
                                  },
                                },
                              },
                              null,
                              2,
                            ),
                          )
                        }
                      >
                        {copiedMcpPart === 'config' ? <Check size={14} /> : <Copy size={14} />}
                        <span>{copiedMcpPart === 'config' ? 'Скопировано' : 'Копировать JSON'}</span>
                      </button>
                    </div>
                    <pre
                      style={{
                        margin: 0,
                        padding: '10px 12px',
                        borderRadius: 12,
                        background: 'var(--color-highlight)',
                        fontFamily: 'monospace',
                        fontSize: '0.76rem',
                        overflowX: 'auto',
                        color: 'var(--color-text-secondary)',
                      }}
                    >
                      {JSON.stringify(
                        {
                          mcpServers: {
                            'etis-evolved': {
                              url: mcpEndpointUrl,
                              headers: {
                                Authorization: `Bearer ${mcpCreatedToken}`,
                              },
                            },
                          },
                        },
                        null,
                        2,
                      )}
                    </pre>
                  </div>
                </div>
              )}
                </>
              )}

              <div className="modal-group-card">
                <div className="modal-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                  <div className="modal-row-title">Доступные инструменты агента</div>
                  <div className="modal-row-sub">
                    • <code>get_today_schedule</code> / <code>get_schedule</code> — расписание на сегодня, завтра или неделю
                  </div>
                  <div className="modal-row-sub">
                    • <code>check_updates</code> — изменились ли баллы КТ, расписание, объявления или сообщения с прошлой проверки
                  </div>
                  <div className="modal-row-sub">
                    • <code>get_marks</code> — оценки за семестр, история сессий, рейтинг и средний балл диплома
                  </div>
                  <div className="modal-row-sub">
                    • <code>get_announces</code> / <code>get_messages</code> / <code>get_absences</code> / <code>get_teach_plan</code>
                  </div>
                  <div className="modal-row-sub">
                    • <code>list_certificates</code> / <code>order_certificate</code> — просмотр и заказ справок в ЕТИС
                  </div>
                </div>
              </div>
            </>
          )}
        </section>
  );

  if (embedded) {
    return contentPane;
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className={`evolved-modal-shell mobile-fullpage-modal ${mobileAtRoot ? 'mobile-at-root' : 'mobile-in-detail'}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-handle modal-sheet-handle" />
        {sidebarEl}
        {contentPane}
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
  activeSubTab?: string | null;
  onSubTabChange?: (sub: string | null) => void;
  onBackToDrawer?: () => void;
  onClose: () => void;
}

const SHORT_DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const MONTHS_GEN = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
];

function extractIsoDate(note: DiaryNote): string | null {
  if (note.isoDate && /^\d{4}-\d{2}-\d{2}/.test(note.isoDate)) {
    return note.isoDate.slice(0, 10);
  }
  const m = (note.dueDate || '').match(/(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

function extractDueTime(note: DiaryNote): string {
  const m = (note.dueDate || '').match(/\d{4}-\d{2}-\d{2}[\sT]+(\d{2}:\d{2})/);
  return m ? m[1] : '';
}

function parseLocalYmd(ymd: string): Date | null {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getWeekMonday(weekNum: number, actualWeekNum: number): Date {
  const now = new Date();
  const currentDay = now.getDay();
  const diffToMonday = currentDay === 0 ? -6 : 1 - currentDay;
  const curMon = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday);
  return new Date(curMon.getFullYear(), curMon.getMonth(), curMon.getDate() + (weekNum - actualWeekNum) * 7);
}

function getWeekDateRangeStr(weekNum: number, actualWeekNum: number): string {
  const mon = getWeekMonday(weekNum, actualWeekNum);
  const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(mon.getDate())}.${pad(mon.getMonth() + 1)} - ${pad(sun.getDate())}.${pad(sun.getMonth() + 1)}`;
}

function getDateForWeekAndDayIdx(weekNum: number, actualWeekNum: number, dayIdx: number): string {
  const mon = getWeekMonday(weekNum, actualWeekNum);
  const target = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + dayIdx);
  return formatYmd(target);
}

function getNoteDayIdx(note: DiaryNote): number | undefined {
  const iso = extractIsoDate(note);
  if (iso) {
    const d = parseLocalYmd(iso);
    if (d) return (d.getDay() + 6) % 7;
  }
  if (typeof note.dayIdx === 'number' && note.dayIdx >= 0 && note.dayIdx <= 6) {
    return note.dayIdx;
  }
  return undefined;
}

function getDeadlineCountdown(iso: string, timeStr: string): { text: string; isOverdue: boolean } {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return { text: 'Без срока', isOverdue: false };
  const [hh, mm] = (timeStr || '23:59').split(':').map(Number);
  const target = new Date(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number.isFinite(hh) ? hh : 23,
    Number.isFinite(mm) ? mm : 59,
    0,
  );
  const diffMs = target.getTime() - Date.now();
  const isOverdue = diffMs < 0;
  const absDiff = Math.abs(diffMs);
  const days = Math.floor(absDiff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((absDiff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));

  if (days > 0) return { text: `${isOverdue ? 'Просрочено на ' : ''}${days} дн.`, isOverdue };
  if (hours > 0) return { text: `${isOverdue ? 'Просрочено на ' : ''}${hours} ч.`, isOverdue };
  return { text: isOverdue ? 'Срок истек' : 'Меньше часа', isOverdue };
}

function parseDueDateAndTime(raw: string): { date: string; time: string } {
  if (!raw || raw === 'Без срока' || raw === 'На следующую пару') {
    return { date: formatYmd(new Date()), time: '11:30' };
  }
  const isoMatch = raw.match(/(\d{4}-\d{2}-\d{2})(?:[\sT]+(\d{2}:\d{2}))?/);
  if (isoMatch) {
    return { date: isoMatch[1], time: isoMatch[2] || '11:30' };
  }
  return { date: formatYmd(new Date()), time: '11:30' };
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
  activeSubTab,
  onSubTabChange,
  onBackToDrawer,
  onClose,
}: DiaryModalProps) {
  const todayDayIdx = (new Date().getDay() + 6) % 7; // 0 = Пн ... 6 = Вс
  const isValidDiarySec = (v: string | null | undefined): v is 'tasks' | 'deadlines' =>
    v === 'tasks' || v === 'deadlines';

  const [section, setSection] = useState<'tasks' | 'deadlines'>(() =>
    isValidDiarySec(activeSubTab) ? activeSubTab : 'tasks',
  );
  const [mobileAtRoot, setMobileAtRoot] = useState(() => {
    if (isValidDiarySec(activeSubTab)) return false;
    return typeof window !== 'undefined' ? window.innerWidth <= 960 : false;
  });

  useEffect(() => {
    if (activeSubTab === undefined) return;
    if (isValidDiarySec(activeSubTab)) {
      setSection(activeSubTab);
      setEditorOpen(false);
      setMobileAtRoot(false);
    } else if (activeSubTab === null && typeof window !== 'undefined' && window.innerWidth <= 960) {
      setEditorOpen(false);
      setMobileAtRoot(true);
    }
  }, [activeSubTab]);
  const [selectedWeek, setSelectedWeek] = useState(currentWeek);
  const [selectedDayIdx, setSelectedDayIdx] = useState<number>(todayDayIdx);
  const diaryWeeksRef = useCenterActiveTab([selectedWeek, section]);

  // Выделенный subview редактора задания (как в Reborn task_editor!)
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [subject, setSubject] = useState('');
  const [subjectFocused, setSubjectFocused] = useState(false);
  const [text, setText] = useState('');
  const [details, setDetails] = useState('');
  const [deadlineDate, setDeadlineDate] = useState(() =>
    getDateForWeekAndDayIdx(currentWeek, currentWeek, todayDayIdx),
  );
  const [deadlineTime, setDeadlineTime] = useState('11:30');
  const [reminder, setReminder] = useState('none');

  const miniWeeks = useMemo(() => {
    const start = Math.max(1, firstWeek);
    const end = Math.max(start, lastWeek);
    return Array.from({ length: end - start + 1 }, (_, i) => start + i);
  }, [firstWeek, lastWeek]);

  // Только реальные задания дневника (исключаем старые парные заметки без даты из subject_notes.specific)
  const diaryTasks = useMemo(
    () =>
      notes.filter((n) => {
        if (n.id.startsWith('sn-spec-') && !extractIsoDate(n) && n.week === undefined) {
          return false;
        }
        return true;
      }),
    [notes],
  );

  const filteredSubjects = useMemo(() => {
    const q = subject.trim().toLowerCase();
    const list = availableSubjects.filter((s) => !q || s.toLowerCase().includes(q));
    return list.slice(0, 8);
  }, [availableSubjects, subject]);

  const weekRangeLabel = useMemo(() => {
    if (selectedWeek === currentWeek && dateRange) return dateRange;
    return getWeekDateRangeStr(selectedWeek, currentWeek);
  }, [selectedWeek, currentWeek, dateRange]);

  const weekNotes = useMemo(() => {
    const mon = getWeekMonday(selectedWeek, currentWeek);
    const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6, 23, 59, 59, 999);
    const monMs = mon.getTime();
    const sunMs = sun.getTime();

    return diaryTasks.filter((n) => {
      if (typeof n.week === 'number') {
        return n.week === selectedWeek;
      }
      const iso = extractIsoDate(n);
      if (iso) {
        const d = parseLocalYmd(iso);
        if (d) {
          const ms = d.getTime();
          return ms >= monMs && ms <= sunMs;
        }
      }
      return false;
    });
  }, [diaryTasks, selectedWeek, currentWeek]);

  const countByDay = useMemo(() => {
    const counts = [0, 0, 0, 0, 0, 0, 0];
    for (const n of weekNotes) {
      if (n.done) continue;
      const idx = getNoteDayIdx(n);
      if (idx !== undefined) counts[idx] += 1;
    }
    return counts;
  }, [weekNotes]);

  const displayedNotes = useMemo(
    () => weekNotes.filter((n) => getNoteDayIdx(n) === selectedDayIdx),
    [weekNotes, selectedDayIdx],
  );

  // Во вкладке «Дедлайны» показываются ТОЛЬКО невыполненные задания (как в Reborn!)
  const sortedDeadlines = useMemo(
    () =>
      diaryTasks
        .filter((n) => !n.done)
        .sort((a, b) => {
          const aFloat = Boolean(a.carryOver) || !extractIsoDate(a);
          const bFloat = Boolean(b.carryOver) || !extractIsoDate(b);
          if (aFloat && !bFloat) return 1;
          if (!aFloat && bFloat) return -1;
          if (aFloat && bFloat) return 0;
          const aKey = `${extractIsoDate(a)}T${extractDueTime(a) || '23:59'}`;
          const bKey = `${extractIsoDate(b)}T${extractDueTime(b) || '23:59'}`;
          return aKey.localeCompare(bKey);
        }),
    [diaryTasks],
  );

  const openNewForm = () => {
    setEditingId(null);
    setSubject('');
    setText('');
    setDetails('');
    setDeadlineDate(getDateForWeekAndDayIdx(selectedWeek, currentWeek, selectedDayIdx));
    setDeadlineTime('11:30');
    setReminder('none');
    setEditorOpen(true);
  };

  const openEditForm = (n: DiaryNote) => {
    const parsed = parseDueDateAndTime(n.isoDate ? `${n.isoDate} ${extractDueTime(n)}`.trim() : n.dueDate);
    setEditingId(n.id);
    setSubject(n.subject);
    setText(n.text);
    setDetails(n.details ?? '');
    setDeadlineDate(parsed.date);
    setDeadlineTime(parsed.time);
    setReminder(n.reminder ?? 'none');
    setEditorOpen(true);
  };

  const submitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    const combinedDue = deadlineDate
      ? `${deadlineDate}${deadlineTime ? ` ${deadlineTime}` : ''}`
      : 'Без срока';
    const parsedDate = deadlineDate ? parseLocalYmd(deadlineDate) : null;
    const computedDayIdx = parsedDate ? (parsedDate.getDay() + 6) % 7 : selectedDayIdx;
    // Вычисляем номер недели от выбранной даты (если введена вручную)
    let computedWeek = selectedWeek;
    if (parsedDate) {
      const curMon = getWeekMonday(currentWeek, currentWeek);
      const diffDays = Math.floor((parsedDate.getTime() - curMon.getTime()) / (1000 * 60 * 60 * 24));
      const weekOffset = Math.floor(diffDays / 7);
      const candidate = currentWeek + weekOffset;
      if (candidate >= firstWeek && candidate <= lastWeek) {
        computedWeek = candidate;
      }
    }

    if (editingId) {
      onUpdateNote(editingId, {
        subject: subject.trim() || 'Общее задание',
        text: text.trim(),
        details: details.trim() || undefined,
        dueDate: combinedDue,
        isoDate: deadlineDate || undefined,
        week: computedWeek,
        dayIdx: computedDayIdx,
        reminder: reminder !== 'none' ? reminder : undefined,
      });
    } else {
      onAddNote({
        subject: subject.trim() || 'Общее задание',
        text: text.trim(),
        details: details.trim() || undefined,
        dueDate: combinedDue,
        isoDate: deadlineDate || undefined,
        week: computedWeek,
        dayIdx: computedDayIdx,
        reminder: reminder !== 'none' ? reminder : undefined,
      });
    }
    setEditingId(null);
    setEditorOpen(false);
  };

  const renderTaskCard = (n: DiaryNote, mode: 'tasks' | 'deadlines') => {
    const iso = extractIsoDate(n);
    const timeStr = extractDueTime(n);
    const isFloating = Boolean(n.carryOver) || !iso;
    const dObj = iso ? parseLocalYmd(iso) : null;
    const formattedDate = dObj ? `${dObj.getDate()} ${MONTHS_GEN[dObj.getMonth()]}` : n.dueDate;
    const countdown = iso ? getDeadlineCountdown(iso, timeStr) : null;

    return (
      <article key={n.id} className={`diary-task-card ${n.done ? 'is-completed' : ''}`}>
        <div>
          <span className="diary-subject-tag">{n.subject}</span>
          <div className="diary-task-title">{n.text}</div>
        </div>

        {n.details && <div className="diary-task-details">{n.details}</div>}

        <div className="diary-task-footer">
          <div className="diary-task-deadline-info">
            {isFloating ? (
              <>
                <Repeat size={16} color="var(--color-accent-primary)" />
                <span style={{ color: 'var(--color-accent-primary)', fontWeight: 700 }}>
                  К следующей паре
                </span>
              </>
            ) : mode === 'tasks' ? (
              <>
                <CalendarBlank size={16} color="var(--color-text-secondary)" />
                <span>
                  Срок: {formattedDate}
                  {timeStr ? ` в ${timeStr}` : ''}
                </span>
              </>
            ) : (
              <>
                <Alarm
                  size={17}
                  color={
                    countdown?.isOverdue
                      ? 'var(--color-red)'
                      : 'var(--color-text-primary)'
                  }
                />
                <span
                  style={{
                    color: countdown?.isOverdue
                      ? 'var(--color-red)'
                      : 'var(--color-text-primary)',
                    fontWeight: 700,
                  }}
                >
                  {countdown?.isOverdue
                    ? countdown.text
                    : `Осталось: ${countdown?.text ?? ''}`}
                </span>
              </>
            )}
          </div>

          <div className="diary-task-actions">
            <label className="diary-done-label">
              <input
                type="checkbox"
                className="diary-checkbox"
                checked={n.done}
                onChange={() => onToggleNote(n.id)}
              />
              <span>Сдано</span>
            </label>
            <button
              type="button"
              className="diary-icon-btn"
              onClick={() => openEditForm(n)}
              title="Редактировать"
            >
              <PencilSimple size={17} />
            </button>
            <button
              type="button"
              className="diary-icon-btn danger"
              onClick={() => onDeleteNote(n.id)}
              title="Удалить"
            >
              <Trash size={17} />
            </button>
          </div>
        </div>
      </article>
    );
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
        className={`evolved-modal-shell mobile-fullpage-modal ${mobileAtRoot ? 'mobile-at-root' : 'mobile-in-detail'}`}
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
                onSubTabChange?.('tasks');
              }}
            >
              <span className="modal-nav-icon">
                <CheckSquare size={20} weight={section === 'tasks' && !mobileAtRoot ? 'fill' : 'regular'} />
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
                onSubTabChange?.('deadlines');
              }}
            >
              <span className="modal-nav-icon">
                <Alarm size={20} weight={section === 'deadlines' && !mobileAtRoot ? 'fill' : 'regular'} />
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
                  onClick={() => {
                    setMobileAtRoot(true);
                    onSubTabChange?.(null);
                  }}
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
              <div className="week-bar-unified diary-week-bar">
                <div className="week-capsule-inner" ref={diaryWeeksRef}>
                  {miniWeeks.map((w, idx) => {
                    const isActive = w === selectedWeek;
                    const showSep =
                      idx > 0 && w !== selectedWeek && miniWeeks[idx - 1] !== selectedWeek;
                    return (
                      <div key={w} style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
                        {showSep && <span className="week-sep" />}
                        <button
                          type="button"
                          className={`week-btn ${isActive ? 'active' : ''} ${w === currentWeek && !isActive ? 'is-current-week' : ''}`}
                          onClick={() => setSelectedWeek(w)}
                        >
                          {isActive ? `${w} Неделя` : w}
                        </button>
                      </div>
                    );
                  })}
                </div>
                {weekRangeLabel && <div className="week-date-chip">{weekRangeLabel}</div>}
              </div>

              <div className="week-bar-unified diary-day-bar">
                <div className="week-capsule-inner diary-days-inner">
                  {SHORT_DAYS.map((dayName, idx) => {
                    const isActive = idx === selectedDayIdx;
                    const isToday = idx === todayDayIdx;
                    const count = countByDay[idx];
                    const showSep =
                      idx > 0 && idx !== selectedDayIdx && idx - 1 !== selectedDayIdx;
                    return (
                      <div key={dayName} className="diary-day-slot">
                        {showSep && <span className="week-sep" />}
                        <button
                          type="button"
                          className={`week-btn diary-day-btn ${isActive ? 'active' : ''} ${isToday && !isActive ? 'is-current-week' : ''}`}
                          onClick={() => setSelectedDayIdx(idx)}
                        >
                          <span>{dayName}</span>
                          {count > 0 && (
                            <span className={`diary-day-badge ${isActive ? 'is-active' : ''}`}>
                              {count}
                            </span>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
                <button
                  type="button"
                  className="week-more-btn diary-plus-btn"
                  onClick={openNewForm}
                  title="Новое задание"
                >
                  <Plus size={18} weight="bold" />
                </button>
              </div>

              {displayedNotes.length === 0 ? (
                <div className="diary-empty-state">
                  <CheckSquare size={42} weight="regular" style={{ opacity: 0.3 }} />
                  <div className="diary-empty-title">Нет заданий на {SHORT_DAYS[selectedDayIdx]}</div>
                  <div className="diary-empty-sub">
                    Нажмите «+» справа, чтобы добавить задание на этот день.
                  </div>
                </div>
              ) : (
                <div className="diary-cards-stack">
                  {displayedNotes.map((n) => renderTaskCard(n, 'tasks'))}
                </div>
              )}
            </>
          ) : sortedDeadlines.length === 0 ? (
            <div className="diary-empty-state">
              <Alarm size={46} weight="regular" style={{ opacity: 0.32 }} />
              <div className="diary-empty-title">Нет активных дедлайнов</div>
              <div className="diary-empty-sub">
                Все текущие задачи выполнены. Вы можете спать спокойно.
              </div>
            </div>
          ) : (
            <div className="diary-cards-stack">
              {sortedDeadlines.map((n) => renderTaskCard(n, 'deadlines'))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
