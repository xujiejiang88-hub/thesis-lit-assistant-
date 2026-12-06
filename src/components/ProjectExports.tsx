import { useState } from 'react';
import { useI18n, type MessageKey } from '../i18n';
import { downloadBlob, downloadText } from '../lib/download';
import { discussionMarkdown, markdownDocx, projectTextFiles, projectZip, reviewMarkdown } from '../lib/projectExport';
import type { Project } from '../lib/pipelineModel';
import { Button } from './Button';

const LABEL_KEYS: Record<string, MessageKey> = {
  'review.md': 'exportReviewMd',
  'review.docx': 'exportReviewDocx',
  'references-gbt7714.txt': 'exportGbtTxt',
  'references.bib': 'exportBib',
  'references.ris': 'exportRis',
  'reading-list.json': 'exportReadingJson',
  'results-discussion.md': 'exportResultsMd',
  'results-discussion.docx': 'exportResultsDocx',
  'project-bundle.zip': 'exportZipBundle',
};

export function ProjectExports({ project, resultsOnly = false }: { project: Project; resultsOnly?: boolean }) {
  const { t } = useI18n();
  const [pending, setPending] = useState('');
  const [notice, setNotice] = useState('');
  const files = resultsOnly
    ? ['results-discussion.md', 'results-discussion.docx']
    : [
        ...(project.review?.text.trim() ? ['review.md', 'review.docx'] : []),
        ...(project.results ? ['results-discussion.md', 'results-discussion.docx'] : []),
        'references-gbt7714.txt',
        'references.bib',
        'references.ris',
        'reading-list.json',
        'project-bundle.zip',
      ];

  async function download(name: string) {
    setPending(name);
    setNotice('');
    try {
      if (name.endsWith('.zip')) {
        downloadBlob(t('exportZipBundle'), await projectZip(project));
      } else if (name.endsWith('.docx')) {
        downloadBlob(
          name,
          await markdownDocx(resultsOnly || name.startsWith('results') ? discussionMarkdown(project) : reviewMarkdown(project)),
        );
      } else {
        const body = projectTextFiles(project)[name];
        if (body !== undefined) {
          downloadText(name, body, name.endsWith('.json') ? 'application/json;charset=utf-8' : 'text/plain;charset=utf-8');
        }
      }
    } catch (error) {
      setNotice(t('exportFailed', { reason: error instanceof Error ? error.message : t('exportRetry') }));
    } finally {
      setPending('');
    }
  }

  return (
    <>
      <div className="actions">
        {files.map((name) => {
          const labelKey = LABEL_KEYS[name];
          return (
            <Button
              key={name}
              disabled={Boolean(pending)}
              variant={name.endsWith('.zip') ? 'primary' : 'ghost'}
              onClick={() => void download(name)}
            >
              {pending === name ? t('exportGenerating') : labelKey ? t(labelKey) : name}
            </Button>
          );
        })}
      </div>
      {notice && (
        <p className="callout bad" role="alert">
          {notice}
        </p>
      )}
    </>
  );
}
