import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useI18n } from '../i18n';
import { safeHttpUrl } from '../lib/text';
import { Button } from './Button';
import { Dialog } from './Dialog';

interface PdfPreviewDialogProps {
  title: string;
  url: string;
  onClose: () => void;
}

/**
 * Optional in-browser PDF preview powered by lazy-loaded pdfjs-dist (Mozilla pdf.js, Apache-2.0).
 * Only rendered for verified legal Open Access (OA) URLs; never bypasses paywalls.
 */
export function PdfPreviewDialog({ title, url, onClose }: PdfPreviewDialogProps) {
  const { t } = useI18n();
  const safeUrl = safeHttpUrl(url);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const docRef = useRef<PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!safeUrl) {
      setError(t('pdfPreviewCorsNotice'));
      setLoading(false);
      return;
    }
    let cancelled = false;
    let loadingTask: { destroy(): Promise<void> } | null = null;
    setLoading(true);
    setError(null);
    setPageNumber(1);
    setTotalPages(0);

    void (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        if (!pdfjs.GlobalWorkerOptions.workerSrc) {
          pdfjs.GlobalWorkerOptions.workerSrc = new URL(
            'pdfjs-dist/build/pdf.worker.min.mjs',
            import.meta.url,
          ).toString();
        }
        const task = pdfjs.getDocument({ url: safeUrl, withCredentials: false });
        loadingTask = task;
        const pdf = await task.promise;
        if (cancelled) {
          await task.destroy();
          return;
        }
        docRef.current = pdf;
        setTotalPages(pdf.numPages);
        setLoading(false);
      } catch {
        if (!cancelled) {
          setError(t('pdfPreviewCorsNotice'));
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      docRef.current = null;
      if (loadingTask) {
        void loadingTask.destroy();
      }
    };
  }, [safeUrl, t]);

  useEffect(() => {
    const pdf = docRef.current;
    const canvas = canvasRef.current;
    if (!pdf || !canvas || loading || error || totalPages === 0) return;

    let cancelled = false;
    let renderTask: { cancel(): void; promise: Promise<void> } | null = null;

    void (async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        const baseViewport = page.getViewport({ scale: 1 });
        const maxWidth = Math.min(720, Math.max(280, window.innerWidth - 96));
        const scale = maxWidth / baseViewport.width;
        const viewport = page.getViewport({ scale });
        const context = canvas.getContext('2d');
        if (!context) return;
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        renderTask = page.render({ canvasContext: context, canvas, viewport });
        await renderTask.promise;
      } catch {
        // Ignore cancellation errors during fast page flips or unmount.
      }
    })();

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pageNumber, totalPages, loading, error]);

  return (
    <Dialog title={t('pdfPreviewTitle')} onClose={onClose}>
      <p className="help">{title}</p>
      <p className="help">{t('pdfPreviewLegalNote')}</p>
      {loading ? (
        <p className="callout" role="status">
          {t('pdfPreviewLoading')}
        </p>
      ) : null}
      {error ? (
        <p className="callout warn" role="alert">
          {error}
        </p>
      ) : null}
      {!loading && !error && totalPages > 0 ? (
        <div className="pdf-preview-body" data-testid="pdf-preview-body">
          <div className="pdf-toolbar">
            <Button
              disabled={pageNumber <= 1}
              onClick={() => setPageNumber((prev) => Math.max(1, prev - 1))}
            >
              {t('pdfPreviewPrev')}
            </Button>
            <span className="status-line">
              {t('pdfPreviewPageInfo', { page: pageNumber, total: totalPages })}
            </span>
            <Button
              disabled={pageNumber >= totalPages}
              onClick={() => setPageNumber((prev) => Math.min(totalPages, prev + 1))}
            >
              {t('pdfPreviewNext')}
            </Button>
          </div>
          <canvas ref={canvasRef} className="pdf-canvas" />
        </div>
      ) : null}
      {safeUrl ? (
        <div className="actions">
          <a className="btn primary" href={safeUrl} target="_blank" rel="noreferrer">
            {t('pdfPreviewOpenTab')}
          </a>
        </div>
      ) : null}
    </Dialog>
  );
}
