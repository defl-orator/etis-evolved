import { decryptE2EE, encryptE2EE } from './crypto';
import type { RebornLocalData } from './store';

const API_BASE = import.meta.env.VITE_API_URL ?? '';
const LAST_SYNC_TS_KEY = 'etis_evolved_last_cloud_sync_ts';

async function deriveDomainBits(masterKey: string, domain: string): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const clean = masterKey.replace(/[^A-Z0-9]/gi, '').toUpperCase();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(clean), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: enc.encode(`etis_evolved_${domain}_v1`),
      iterations: 120_000,
      hash: 'SHA-256',
    },
    baseKey,
    256,
  );
  return new Uint8Array(bits);
}

export async function deriveVaultId(masterKey: string): Promise<string> {
  const bytes = await deriveDomainBits(masterKey, 'vault_id');
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

export async function deriveWriteToken(masterKey: string): Promise<string> {
  const bytes = await deriveDomainBits(masterKey, 'write_token');
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function getDeviceLabel(): string {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/i.test(ua)
    ? 'iOS'
    : /Android/i.test(ua)
      ? 'Android'
      : /Mac/i.test(ua)
        ? 'macOS'
        : /Windows/i.test(ua)
          ? 'Windows'
          : 'Web';
  const browser = /Safari/i.test(ua) && !/Chrome/i.test(ua)
    ? 'Safari'
    : /Firefox/i.test(ua)
      ? 'Firefox'
      : /Edg/i.test(ua)
        ? 'Edge'
        : 'Chrome';
  return `${os} · ${browser}`;
}

export function getLastCloudSyncTs(): number {
  const raw = localStorage.getItem(LAST_SYNC_TS_KEY);
  const parsed = raw ? Number(raw) : 0;
  return Number.isFinite(parsed) ? parsed : 0;
}

function setLastCloudSyncTs(ts: number): void {
  try {
    localStorage.setItem(LAST_SYNC_TS_KEY, String(ts));
  } catch {
    // ignore
  }
}

export interface SyncPayload {
  settings: RebornLocalData['settings'];
  notes: RebornLocalData['notes'];
  customPairs: RebornLocalData['customPairs'];
  icsEvents: RebornLocalData['icsEvents'];
  consultations: RebornLocalData['consultations'];
  pairOverrides: RebornLocalData['pairOverrides'];
  importantPairIds: RebornLocalData['importantPairIds'];
  joinedAt: string;
}

/**
 * Шифрует локальные данные (AES-GCM-256) и загружает в Cloudflare KV-сейф.
 * Сервер никогда не видит ни открытый текст, ни мастер-ключ.
 */
export async function pushCloudSync(
  data: RebornLocalData,
): Promise<{ updatedAt: number }> {
  const vaultId = await deriveVaultId(data.recoveryKey);
  const writeToken = await deriveWriteToken(data.recoveryKey);

  const payload: SyncPayload = {
    settings: data.settings,
    notes: data.notes,
    customPairs: data.customPairs,
    icsEvents: data.icsEvents,
    consultations: data.consultations,
    pairOverrides: data.pairOverrides,
    importantPairIds: data.importantPairIds,
    joinedAt: data.joinedAt,
  };

  const ciphertext = await encryptE2EE(payload, data.recoveryKey);
  const updatedAt = Date.now();

  const res = await fetch(`${API_BASE}/api/sync/${vaultId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      writeToken,
      ciphertext,
      updatedAt,
      deviceLabel: getDeviceLabel(),
    }),
  });

  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    data?: { updatedAt: number };
  };
  if (!res.ok || !json.ok) {
    throw new Error(json.error ?? `Ошибка облачной синхронизации (HTTP ${res.status})`);
  }

  const finalTs = json.data?.updatedAt ?? updatedAt;
  setLastCloudSyncTs(finalTs);
  return { updatedAt: finalTs };
}

/**
 * Загружает зашифрованный сейф из Cloudflare KV и расшифровывает локально.
 */
export async function pullCloudSync(masterKey: string): Promise<{
  exists: boolean;
  payload?: SyncPayload;
  updatedAt?: number;
  deviceLabel?: string;
}> {
  const vaultId = await deriveVaultId(masterKey);
  const res = await fetch(`${API_BASE}/api/sync/${vaultId}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    data?: { exists: boolean; ciphertext?: string; updatedAt?: number; deviceLabel?: string };
  };
  if (!res.ok || !json.ok) {
    throw new Error(json.error ?? `Ошибка загрузки облака (HTTP ${res.status})`);
  }

  if (!json.data?.exists || !json.data.ciphertext) {
    return { exists: false };
  }

  const payload = await decryptE2EE<SyncPayload>(json.data.ciphertext, masterKey);
  if (json.data.updatedAt) {
    setLastCloudSyncTs(json.data.updatedAt);
  }

  return {
    exists: true,
    payload,
    updatedAt: json.data.updatedAt,
    deviceLabel: json.data.deviceLabel,
  };
}

export async function deleteCloudSyncVault(masterKey: string): Promise<void> {
  const vaultId = await deriveVaultId(masterKey);
  const writeToken = await deriveWriteToken(masterKey);
  const res = await fetch(`${API_BASE}/api/sync/${vaultId}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ writeToken }),
  });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || !json.ok) {
    throw new Error(json.error ?? 'Не удалось удалить облачный сейф');
  }
}
