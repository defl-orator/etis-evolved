import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowSquareOut,
  DownloadSimple,
  FileDoc,
  FileImage,
  FilePdf,
  FileText,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  ShareNetwork,
  SpinnerGap,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import {
  decodeTextSmart,
  formatFileSize,
  getFileExtension,
  openDocumentReader,
  parseContentDispositionFilename,
  parseCsvToRows,
  parseDocxToBlocks,
  subscribeDocumentReader,
  type DocxBlock,
  type DocumentReaderRequest,
} from '../features/documentReader';
import { emitPush } from '../features/push';

type LoadedKind = 'pdf' | 'docx' | 'image' | 'csv' | 'text' | 'unsupported';

interface LoadedDocument {
  kind: LoadedKind;
  blob: Blob;
  blobUrl: string;
  fileName: string;
  mimeType: string;
  size: number;
  ext: string;
  docxBlocks?: DocxBlock[];
  csvRows?: string[][];
  textContent?: string;
}

const isIOSDevice = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
};

function appendInlineParam(rawUrl: string): string {
  try {
    const u = new URL(rawUrl, window.location.origin);
    if (u.pathname.endsWith('/api/file')) {
      u.searchParams.set('inline', '1');
      return u.toString();
    }
  } catch {
    // ignore
  }
  return rawUrl;
}

function classifyDocument(mimeType: string, ext: string): LoadedKind {
  const m = mimeType.toLowerCase();
  if (m.includes('pdf') || ext === 'pdf') return 'pdf';
  if (
    m.includes('wordprocessingml') ||
    m.includes('vnd.openxmlformats-officedocument.wordprocessingml') ||
    ext === 'docx'
  ) {
    return 'docx';
  }
  if (m.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'].includes(ext)) {
    return 'image';
  }
  if (m.includes('csv') || ext === 'csv') return 'csv';
  if (
    m.startsWith('text/plain') ||
    m.includes('json') ||
    m.includes('xml') ||
    ['txt', 'md', 'json', 'xml', 'log', 'rtf'].includes(ext)
  ) {
    return 'text';
  }
  return 'unsupported';
}

export function DocumentReaderModal() {
  const [request, setRequest] = useState<DocumentReaderRequest | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doc, setDoc] = useState<LoadedDocument | null>(null);
  const [imageZoomed, setImageZoomed] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Свайп вниз по шапке на мобильных для закрытия шторки
  const [sheetDragY, setSheetDragY] = useState(0);
  const dragStartYRef = useRef<number | null>(null);

  const close = useCallback(() => {
    setRequest(null);
    setError(null);
    setLoading(false);
    setImageZoomed(false);
    setSheetDragY(0);
  }, []);

  // Подписка на программный вызов openDocumentReader(...)
  useEffect(() => {
    return subscribeDocumentReader((req) => {
      setRequest(req);
      setImageZoomed(false);
      setSheetDragY(0);
    });
  }, []);

  // Глобальный перехват кликов по ссылкам документов (/api/file?...)
  useEffect(() => {
    const handleGlobalClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.hasAttribute('download') || anchor.dataset.noReader === 'true') return;

      const hrefAttr = anchor.getAttribute('href') || '';
      const resolvedHref = anchor.href || hrefAttr;
      const isEtisFile =
        resolvedHref.includes('/api/file?') || anchor.dataset.docReader === 'true';
      if (!isEtisFile) return;

      e.preventDefault();
      const rawTitle =
        anchor.dataset.docTitle ||
        anchor.getAttribute('title') ||
        anchor.textContent?.replace(/\s+/g, ' ').trim() ||
        undefined;
      openDocumentReader({
        url: resolvedHref,
        title: rawTitle,
      });
    };

    document.addEventListener('click', handleGlobalClick);
    return () => document.removeEventListener('click', handleGlobalClick);
  }, []);

  // Закрытие по Escape + блокировка скролла фона
  useEffect(() => {
    if (!request) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [request, close]);

  // Загрузка и разбор файла при открытии
  useEffect(() => {
    if (!request) {
      setDoc((prev) => {
        if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl);
        return null;
      });
      return;
    }

    let cancelled = false;
    let createdBlobUrl: string | null = null;
    const controller = new AbortController();

    setLoading(true);
    setError(null);
    setDoc((prev) => {
      if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl);
      return null;
    });

    (async () => {
      try {
        const fetchUrl = appendInlineParam(request.url);
        const res = await fetch(fetchUrl, {
          credentials: 'include',
          signal: controller.signal,
        });

        if (!res.ok) {
          throw new Error(
            res.status === 401
              ? 'Сессия ЕТИС истекла — обновите страницу и войдите снова'
              : `Не удалось загрузить документ (HTTP ${res.status})`,
          );
        }

        const mimeRaw = (res.headers.get('content-type') || 'application/octet-stream')
          .split(';')[0]
          .trim()
          .toLowerCase();
        const cdFilename = parseContentDispositionFilename(res.headers.get('content-disposition'));
        const rawBuf = await res.arrayBuffer();
        if (cancelled) return;

        // Если ЕТИС вернул HTML-страницу вместо файла (например, ошибку доступа)
        if (mimeRaw.includes('text/html')) {
          const htmlText = decodeTextSmart(rawBuf);
          const cleanMsg = htmlText
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          throw new Error(
            cleanMsg && cleanMsg.length < 240
              ? cleanMsg
              : 'ЕТИС вернул HTML-страницу вместо файла. Попробуйте открыть ссылку в новой вкладке.',
          );
        }

        const guessedName =
          cdFilename ||
          request.fileName ||
          (request.title && /\.[a-z0-9]{2,6}$/i.test(request.title) ? request.title : '') ||
          'document';
        let ext = getFileExtension(guessedName) || getFileExtension(request.url);
        if (!ext) {
          if (mimeRaw.includes('pdf')) ext = 'pdf';
          else if (mimeRaw.includes('wordprocessingml')) ext = 'docx';
          else if (mimeRaw.includes('msword')) ext = 'doc';
          else if (mimeRaw.includes('png')) ext = 'png';
          else if (mimeRaw.includes('jpeg') || mimeRaw.includes('jpg')) ext = 'jpg';
          else if (mimeRaw.includes('webp')) ext = 'webp';
          else if (mimeRaw.includes('csv')) ext = 'csv';
          else if (mimeRaw.startsWith('text/plain')) ext = 'txt';
        }

        const finalFileName =
          ext && !guessedName.toLowerCase().endsWith(`.${ext}`)
            ? `${guessedName}.${ext}`
            : guessedName;

        const effectiveMime =
          mimeRaw === 'application/octet-stream' && ext === 'pdf'
            ? 'application/pdf'
            : mimeRaw === 'application/octet-stream' && ext === 'docx'
              ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
              : mimeRaw;

        const blob = new Blob([rawBuf], { type: effectiveMime });
        createdBlobUrl = URL.createObjectURL(blob);

        let kind = classifyDocument(effectiveMime, ext);
        let docxBlocks: DocxBlock[] | undefined;
        let csvRows: string[][] | undefined;
        let textContent: string | undefined;

        if (kind === 'docx') {
          try {
            docxBlocks = await parseDocxToBlocks(rawBuf);
            if (docxBlocks.length === 0) kind = 'unsupported';
          } catch {
            kind = 'unsupported';
          }
        } else if (kind === 'csv') {
          csvRows = parseCsvToRows(decodeTextSmart(rawBuf));
        } else if (kind === 'text') {
          textContent = decodeTextSmart(rawBuf);
        }

        if (cancelled) {
          URL.revokeObjectURL(createdBlobUrl);
          return;
        }

        setDoc({
          kind,
          blob,
          blobUrl: createdBlobUrl,
          fileName: finalFileName,
          mimeType: effectiveMime,
          size: rawBuf.byteLength,
          ext: ext.toUpperCase(),
          docxBlocks,
          csvRows,
          textContent,
        });
      } catch (err) {
        if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
        setError(err instanceof Error ? err.message : 'Ошибка загрузки документа');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
      if (createdBlobUrl) URL.revokeObjectURL(createdBlobUrl);
    };
  }, [request, reloadNonce]);

  const handleDownload = () => {
    if (!doc && request) {
      window.open(request.url, '_blank', 'noopener,noreferrer');
      return;
    }
    if (!doc) return;
    const a = document.createElement('a');
    a.href = doc.blobUrl;
    a.download = doc.fileName;
    a.dataset.noReader = 'true';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleShare = async () => {
    if (!doc || sharing) return;
    setSharing(true);
    try {
      const file = new File([doc.blob], doc.fileName, {
        type: doc.mimeType || 'application/octet-stream',
      });
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({
          files: [file],
          title: request?.title || doc.fileName,
        });
        return;
      }

      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && request) {
        await navigator.share({
          title: request.title || doc.fileName,
          url: request.url,
        });
        return;
      }

      handleDownload();
      emitPush('Файл сохранён', doc.fileName, 'success');
    } catch (err) {
      // Пользователь отменил нативную шторку Share — не показываем ошибку
      if (err instanceof DOMException && err.name === 'AbortError') return;
      handleDownload();
    } finally {
      setSharing(false);
    }
  };

  const handleOpenExternal = () => {
    if (doc?.blobUrl) {
      window.open(doc.blobUrl, '_blank', 'noopener,noreferrer');
    } else if (request) {
      window.open(appendInlineParam(request.url), '_blank', 'noopener,noreferrer');
    }
  };

  if (!request) return null;

  const displayTitle = request.title || doc?.fileName || 'Документ';
  const metaLabel = doc
    ? [doc.ext || 'ФАЙЛ', formatFileSize(doc.size)].filter(Boolean).join(' · ')
    : loading
      ? 'Загрузка…'
      : '';

  const renderDocIcon = () => {
    const kind = doc?.kind;
    if (kind === 'pdf') return <FilePdf size={22} weight="fill" color="#ef4444" />;
    if (kind === 'docx') return <FileDoc size={22} weight="fill" color="#3b82f6" />;
    if (kind === 'image') return <FileImage size={22} weight="fill" color="#a855f7" />;
    return <FileText size={22} weight="fill" color="var(--color-accent-primary)" />;
  };

  const handleHeaderTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    dragStartYRef.current = e.touches[0].clientY;
  };

  const handleHeaderTouchMove = (e: React.TouchEvent) => {
    if (dragStartYRef.current === null || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - dragStartYRef.current;
    if (dy > 0) setSheetDragY(dy);
  };

  const handleHeaderTouchEnd = () => {
    if (dragStartYRef.current === null) return;
    dragStartYRef.current = null;
    if (sheetDragY > 95) {
      close();
    } else {
      setSheetDragY(0);
    }
  };

  return (
    <div
      className="doc-reader-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={displayTitle}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        className="doc-reader-sheet"
        style={
          sheetDragY > 0
            ? { transform: `translateY(${sheetDragY}px)`, transition: 'none' }
            : undefined
        }
      >
        <div
          className="doc-reader-header"
          onTouchStart={handleHeaderTouchStart}
          onTouchMove={handleHeaderTouchMove}
          onTouchEnd={handleHeaderTouchEnd}
        >
          <div className="doc-reader-grabber" aria-hidden="true" />
          <div className="doc-reader-header-row">
            <div className="doc-reader-title-wrap">
              <span className="doc-reader-icon-box">{renderDocIcon()}</span>
              <div className="doc-reader-title-text">
                <div className="doc-reader-title" title={displayTitle}>
                  {displayTitle}
                </div>
                {metaLabel && <div className="doc-reader-meta">{metaLabel}</div>}
              </div>
            </div>

            <div className="doc-reader-actions">
              {doc?.kind === 'image' && (
                <button
                  type="button"
                  className="doc-reader-action-btn"
                  onClick={() => setImageZoomed((z) => !z)}
                  title={imageZoomed ? 'Уменьшить' : 'Увеличить'}
                >
                  {imageZoomed ? <MagnifyingGlassMinus size={18} /> : <MagnifyingGlassPlus size={18} />}
                </button>
              )}
              <button
                type="button"
                className="doc-reader-action-btn"
                onClick={handleShare}
                disabled={!doc || sharing}
                title="Поделиться"
              >
                <ShareNetwork size={18} />
                <span className="doc-reader-action-label">Поделиться</span>
              </button>
              <button
                type="button"
                className="doc-reader-action-btn primary"
                onClick={handleDownload}
                disabled={loading}
                title="Скачать"
              >
                <DownloadSimple size={18} weight="bold" />
                <span className="doc-reader-action-label">Скачать</span>
              </button>
              <button
                type="button"
                className="doc-reader-action-btn icon-only"
                onClick={handleOpenExternal}
                disabled={loading}
                title="Открыть в новой вкладке"
              >
                <ArrowSquareOut size={18} />
              </button>
              <button
                type="button"
                className="doc-reader-close-btn"
                onClick={close}
                aria-label="Закрыть"
              >
                <X size={18} weight="bold" />
              </button>
            </div>
          </div>
        </div>

        <div className="doc-reader-body">
          {loading && (
            <div className="doc-reader-state">
              <SpinnerGap size={34} className="doc-reader-spinner" color="var(--color-accent-primary)" />
              <div className="doc-reader-state-title">Загружаем документ…</div>
              <div className="doc-reader-state-sub">{displayTitle}</div>
            </div>
          )}

          {!loading && error && (
            <div className="doc-reader-state">
              <WarningCircle size={40} weight="fill" color="var(--color-red)" />
              <div className="doc-reader-state-title">Не удалось открыть документ</div>
              <div className="doc-reader-state-sub">{error}</div>
              <div className="doc-reader-state-actions">
                <button
                  type="button"
                  className="btn btn-gradient"
                  onClick={() => setReloadNonce((n) => n + 1)}
                >
                  Повторить
                </button>
                <button type="button" className="btn" onClick={handleOpenExternal}>
                  <ArrowSquareOut size={16} />
                  Открыть в браузере
                </button>
              </div>
            </div>
          )}

          {!loading && !error && doc && doc.kind === 'pdf' && (
            <div className="doc-reader-pdf-wrap">
              {isIOSDevice() && (
                <div className="doc-reader-ios-bar">
                  <span>Для пролистывания всех страниц на iOS откройте PDF целиком</span>
                  <button type="button" onClick={handleOpenExternal}>
                    Открыть
                  </button>
                </div>
              )}
              <iframe
                src={doc.blobUrl}
                title={displayTitle}
                className="doc-reader-iframe"
              />
            </div>
          )}

          {!loading && !error && doc && doc.kind === 'docx' && doc.docxBlocks && (
            <div className="doc-reader-prose">
              {doc.docxBlocks.map((block, idx) => {
                if (block.kind === 'heading') {
                  if (block.level === 1) return <h1 key={idx}>{block.text}</h1>;
                  if (block.level === 2) return <h2 key={idx}>{block.text}</h2>;
                  return <h3 key={idx}>{block.text}</h3>;
                }
                if (block.kind === 'table') {
                  const [head, ...rest] = block.rows;
                  return (
                    <div key={idx} className="doc-reader-table-wrap">
                      <table className="evolved-table">
                        {head && (
                          <thead>
                            <tr>
                              {head.map((c, ci) => (
                                <th key={ci}>{c}</th>
                              ))}
                            </tr>
                          </thead>
                        )}
                        <tbody>
                          {rest.map((row, ri) => (
                            <tr key={ri}>
                              {row.map((c, ci) => (
                                <td key={ci} style={{ whiteSpace: 'pre-line' }}>
                                  {c}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                }
                return (
                  <p key={idx} className={block.bold ? 'is-bold' : undefined}>
                    {block.text}
                  </p>
                );
              })}
            </div>
          )}

          {!loading && !error && doc && doc.kind === 'image' && (
            <div className={`doc-reader-image-wrap ${imageZoomed ? 'zoomed' : ''}`}>
              <img
                src={doc.blobUrl}
                alt={displayTitle}
                onClick={() => setImageZoomed((z) => !z)}
              />
            </div>
          )}

          {!loading && !error && doc && doc.kind === 'csv' && doc.csvRows && (
            <div className="doc-reader-prose">
              <div className="doc-reader-table-wrap">
                <table className="evolved-table">
                  {doc.csvRows[0] && (
                    <thead>
                      <tr>
                        {doc.csvRows[0].map((c, ci) => (
                          <th key={ci}>{c}</th>
                        ))}
                      </tr>
                    </thead>
                  )}
                  <tbody>
                    {doc.csvRows.slice(1).map((row, ri) => (
                      <tr key={ri}>
                        {row.map((c, ci) => (
                          <td key={ci}>{c}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {!loading && !error && doc && doc.kind === 'text' && (
            <pre className="doc-reader-text">{doc.textContent}</pre>
          )}

          {!loading && !error && doc && doc.kind === 'unsupported' && (
            <div className="doc-reader-state">
              <span className="doc-reader-big-badge">{doc.ext || 'ФАЙЛ'}</span>
              <div className="doc-reader-state-title">{doc.fileName}</div>
              <div className="doc-reader-state-sub">
                {formatFileSize(doc.size)
                  ? `${formatFileSize(doc.size)} · `
                  : ''}
                Предпросмотр этого формата не поддерживается в браузере — скачайте или поделитесь файлом.
              </div>
              <div className="doc-reader-state-actions">
                <button type="button" className="btn btn-gradient" onClick={handleDownload}>
                  <DownloadSimple size={16} weight="bold" />
                  Скачать
                </button>
                <button type="button" className="btn" onClick={handleShare} disabled={sharing}>
                  <ShareNetwork size={16} />
                  Поделиться
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
