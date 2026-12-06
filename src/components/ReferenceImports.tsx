import { useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { parseDoiList, resolveDois } from '../lib/doiList';
import { cnkiSearchUrl, googleScholarSearchUrl } from '../lib/externalLinks';
import { decodeReferenceText, parseEndNoteXml, parseTaggedReferences } from '../lib/referenceImport';
import type { Paper } from '../types';
import { Button } from './Button';

interface Props {
  email: string;
  projectName?: string;
  currentQuery?: string;
  disabled: boolean;
  onImport: (papers: Paper[]) => void;
}

export function ReferenceImports({ email, projectName, currentQuery = '', disabled, onImport }: Props) {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const [progress, setProgress] = useState('');
  const [failures, setFailures] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [resolving, setResolving] = useState(false);
  const controller = useRef<AbortController | null>(null);

  function importTagged(raw: string) {
    const report = /^\s*(?:<\?xml\b|<xml\b|<records\b)/i.test(raw) ? parseEndNoteXml(raw) : parseTaggedReferences(raw);
    if (report.papers.length) onImport(report.papers);
    setProgress(
      report.papers.length
        ? t('importTaggedSuccess', { count: report.papers.length, rejected: report.rejected })
        : t('importTaggedEmpty'),
    );
  }

  async function load(file: File) {
    setLoading(true);
    setFailures([]);
    setProgress('');
    try {
      if (file.size > 5_000_000) throw new Error(t('importFileTooLarge'));
      const content = decodeReferenceText(await file.arrayBuffer());
      const doiList = parseDoiList(content);
      if (/\.txt$/i.test(file.name) && doiList.dois.length > 0 && doiList.dois.length >= doiList.rejected.length) {
        setText(content);
        setProgress(t('importDoiLoaded'));
      } else {
        importTagged(content);
      }
    } catch (error) {
      setProgress(error instanceof Error ? error.message : t('importReadFailed'));
    } finally {
      setLoading(false);
    }
  }

  async function resolve() {
    if (controller.current) return;
    const parsed = parseDoiList(text);
    const rejectedMsgs = parsed.rejected.map((item) => t('importInvalidDoi', { item }));
    setFailures(rejectedMsgs);
    if (!parsed.dois.length || parsed.dois.length > 150) {
      setProgress(parsed.dois.length ? t('importDoiLimit') : t('importDoiEmpty'));
      return;
    }
    const abort = new AbortController();
    controller.current = abort;
    setLoading(true);
    setResolving(true);
    setProgress(t('importDoiProgress', { done: 0, total: parsed.dois.length }));
    try {
      const result = await resolveDois(parsed.dois, email, abort.signal, (count) =>
        setProgress(t('importDoiProgress', { done: count, total: parsed.dois.length })),
      );
      if (result.papers.length) onImport(result.papers);
      setFailures([...rejectedMsgs, ...result.failures]);
      setProgress(t('importDoiDone', { count: result.papers.length, failed: result.failures.length }));
    } catch (error) {
      setProgress(
        abort.signal.aborted
          ? t('importDoiCancelled')
          : error instanceof Error
            ? error.message
            : t('importResolveFailed'),
      );
    } finally {
      controller.current = null;
      setResolving(false);
      setLoading(false);
    }
  }

  const lookupQuery = currentQuery.trim() || projectName?.trim() || '';

  return (
    <section className="panel pipeline-details" aria-labelledby="import-title" data-testid="reference-imports-panel">
      <div>
        <p className="panel-kicker">BIB / RIS / ENDNOTE / CNKI / DOI</p>
        <h2 id="import-title">{t('importTitle')}</h2>
        <p className="help">{projectName ? t('importProjectHelp', { name: projectName }) : t('importDefaultHelp')}</p>
      </div>

      <div className="import-guide-box">
        <h4>{t('importGuideTitle')}</h4>
        <p className="help">{t('importGuideSteps')}</p>
        <div className="actions">
          <a
            className="btn ghost"
            href={cnkiSearchUrl(lookupQuery)}
            target="_blank"
            rel="noreferrer"
            data-testid="import-open-cnki"
          >
            {t('btnOpenCnki')}
          </a>
          <a
            className="btn ghost"
            href={googleScholarSearchUrl(lookupQuery)}
            target="_blank"
            rel="noreferrer"
            data-testid="import-open-scholar"
          >
            {t('btnOpenGoogleScholar')}
          </a>
        </div>
        <p className="help external-note">{t('externalSearchNote')}</p>
      </div>

      <label className="field import-dropzone">
        <span>{t('importFileLabel')}</span>
        <input
          type="file"
          accept=".bib,.ris,.enw,.xml,.net,.txt"
          disabled={disabled || loading}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void load(file);
          }}
        />
      </label>
      <label className="field">
        {t('importTextLabel')}
        <textarea
          value={text}
          disabled={disabled || loading}
          rows={4}
          placeholder="10.1021/acs.chemrev.8b00705&#10;或粘贴 BibTeX / RIS / EndNote / 知网导出题录…"
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <div className="actions">
        <Button variant="primary" disabled={disabled || loading || !text.trim()} onClick={() => void resolve()}>
          {t('importBtnResolveDoi')}
        </Button>
        <Button
          disabled={disabled || loading || !text.trim()}
          onClick={() => {
            setFailures([]);
            try {
              importTagged(text);
            } catch (error) {
              setProgress(error instanceof Error ? error.message : t('importParseFailed'));
            }
          }}
        >
          {t('importBtnParseTagged')}
        </Button>
        {resolving && <Button onClick={() => controller.current?.abort()}>{t('importBtnCancel')}</Button>}
      </div>
      {progress && (
        <p className="callout" role="status">
          {progress}
        </p>
      )}
      {!!failures.length && (
        <details className="callout warn" open>
          <summary>{t('importFailuresSummary', { count: failures.length })}</summary>
          <ul>
            {failures.map((failure, index) => (
              <li key={index}>{failure}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
