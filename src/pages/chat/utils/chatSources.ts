import { sanitizeChatHtml } from '../../../utils/sanitizeChatHtml';
import type { NormSource } from '../types/chatConversation';

/** Referenced in DOM createElement — keep so Tailwind can scan utility strings */
export const SOURCE_PILL_CLASS =
  'inline-block align-baseline rounded-full bg-info/10 px-2 py-0.5 mx-0.5 text-sm cursor-pointer border border-info/20 text-info transition hover:bg-info/20 hover:border-info/30 hover:-translate-y-px';

function formatShortDate(value: string): string | null {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function emailSourceTitle(s: Record<string, unknown>, fallbackFile: string): string | null {
  const isEmailSource =
    s.source_type === 'EMAIL' ||
    typeof s.email_from === 'string' ||
    typeof s.email_subject === 'string';
  if (!isEmailSource) return null;

  const from = typeof s.email_from === 'string' && s.email_from ? `From: ${s.email_from}` : null;
  const subject =
    typeof s.email_subject === 'string' && s.email_subject
      ? `Subject: ${s.email_subject}`
      : null;
  const date =
    typeof s.email_date === 'string' && s.email_date ? formatShortDate(s.email_date) : null;
  const part =
    s.email_part === 'body'
      ? 'Body'
      : s.email_part === 'attachment'
        ? `Attachment: ${fallbackFile}`
        : null;

  return ['Email', from, subject, date, part].filter(Boolean).join(' · ');
}

export function normalizeSource(src: unknown): NormSource {
  if (!src || typeof src !== 'object') {
    return { title: 'Source', url: '#' };
  }
  const s = src as Record<string, unknown>;
  if (typeof s.document === 'string') {
    const fileNameWithUUID = s.document.split('/').pop() || s.document;
    const fileName = fileNameWithUUID.replace(/^[a-f0-9]{32}_/, '');
    const preferredLabelRaw =
      (typeof s.file_name === 'string' && s.file_name) ||
      (typeof s.title === 'string' && s.title) ||
      fileNameWithUUID;
    const preferredFileName =
      preferredLabelRaw.split('/').pop()?.replace(/^[a-f0-9]{32}_/, '') || fileName;
    const pageNum = s.page ?? s.page_number;
    const ext = fileName.split('.').pop()?.toLowerCase() || '';
    let mimeType = 'application/pdf';
    if (ext === 'png') mimeType = 'image/png';
    else if (ext === 'jpg' || ext === 'jpeg') mimeType = 'image/jpeg';
    else if (ext === 'gif') mimeType = 'image/gif';
    const title = emailSourceTitle(s, preferredFileName) || preferredFileName;
    const pathKey =
      (typeof s.file_path === 'string' && s.file_path) ||
      (typeof s.file_key === 'string' && s.file_key) ||
      (typeof s.document === 'string' && s.document) ||
      undefined;
    return {
      title,
      url: '#',
      page: pageNum ? Number(pageNum) : undefined,
      confidence: s.confidence as number | undefined,
      file_path: pathKey,
      file_name: (typeof s.file_name === 'string' && s.file_name) || fileName,
      fileKey: pathKey,
      document: typeof s.document === 'string' ? s.document : undefined,
      document_id:
        (typeof s.document_id === 'string' && s.document_id) ||
        (typeof s.documentId === 'string' && s.documentId) ||
        undefined,
      source_file: s.array_buffer ?? s.source_file,
      source_type: (s.type as string) || mimeType,
      email_from: typeof s.email_from === 'string' ? s.email_from : undefined,
      email_subject: typeof s.email_subject === 'string' ? s.email_subject : undefined,
      email_date: typeof s.email_date === 'string' ? s.email_date : undefined,
      email_part: typeof s.email_part === 'string' ? s.email_part : undefined,
      email_thread_id: typeof s.email_thread_id === 'string' ? s.email_thread_id : undefined,
    };
  }
  const titleRaw = String(
    (s.title as string)?.split('/').pop() ||
      (s.file_name as string)?.split('/').pop() ||
      (s.filename as string)?.split('/').pop() ||
      'Source'
  );
  const fileName = titleRaw.replace(/^[a-f0-9]{32}_/, '');
  const title = emailSourceTitle(s, fileName) || fileName;
  const pageNum = s.page ?? s.page_number;
  const pathKey =
    (typeof s.file_path === 'string' && s.file_path) ||
    (typeof s.file_key === 'string' && s.file_key) ||
    (typeof s.document === 'string' && s.document) ||
    undefined;
  return {
    title,
    url: (s.url as string) || (s.link as string) || '#',
    page: pageNum ? Number(pageNum) : undefined,
    confidence: s.confidence as number | undefined,
    file_path: pathKey,
    file_name: (typeof s.file_name === 'string' && s.file_name) || fileName,
    fileKey: pathKey,
    document: typeof s.document === 'string' ? s.document : undefined,
    document_id:
      (typeof s.document_id === 'string' && s.document_id) ||
      (typeof s.documentId === 'string' && s.documentId) ||
      undefined,
    source_file: s.source_file,
    source_type: (s.type as string) || 'application/pdf',
    email_from: typeof s.email_from === 'string' ? s.email_from : undefined,
    email_subject: typeof s.email_subject === 'string' ? s.email_subject : undefined,
    email_date: typeof s.email_date === 'string' ? s.email_date : undefined,
    email_part: typeof s.email_part === 'string' ? s.email_part : undefined,
    email_thread_id: typeof s.email_thread_id === 'string' ? s.email_thread_id : undefined,
  };
}

export function normalizeSourcesPayload(rawSources: unknown): {
  sources: NormSource[];
  sourcesMap: Record<string, NormSource>;
} {
  const sources: NormSource[] = [];
  const sourcesMap: Record<string, NormSource> = {};
  if (!rawSources) return { sources, sourcesMap };

  if (Array.isArray(rawSources)) {
    rawSources.forEach((src, idx) => {
      const normalized = normalizeSource(src);
      const n = idx + 1;
      sources.push(normalized);
      sourcesMap[`[Source ${n}]`] = normalized;
      sourcesMap[`Source ${n}`] = normalized;
      sourcesMap[String(n)] = normalized;
    });
    return { sources, sourcesMap };
  }

  if (typeof rawSources === 'object') {
    Object.keys(rawSources as object).forEach((key) => {
      const normalized = normalizeSource((rawSources as Record<string, unknown>)[key]);
      sources.push(normalized);
      sourcesMap[key] = normalized;
      const numMatch = key.match(/Source\s+(\d+)/i);
      if (numMatch?.[1]) {
        sourcesMap[`[Source ${numMatch[1]}]`] = normalized;
        sourcesMap[`Source ${numMatch[1]}`] = normalized;
        sourcesMap[numMatch[1]] = normalized;
      }
    });
  }

  return { sources, sourcesMap };
}

export function parseHtmlWithSources(html: string, sourcesMap: Record<string, NormSource>): string {
  const sourceGroupPattern = /\[(?:Source\s+\d+\s*(?:,\s*)?)+\]/gi;
  const tempDiv = document.createElement('div');
  tempDiv.innerHTML = sanitizeChatHtml(html);
  const walker = document.createTreeWalker(tempDiv, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let current: Node | null;
  while ((current = walker.nextNode())) {
    if (current.nodeType === Node.TEXT_NODE) textNodes.push(current as Text);
  }

  textNodes.forEach((node) => {
    const txt = node.textContent || '';
    const matches = [...txt.matchAll(sourceGroupPattern)];
    if (matches.length === 0) return;

    const fragment = document.createDocumentFragment();
    let lastIndex = 0;
    matches.forEach((match) => {
      if (match.index === undefined) return;
      if (match.index > lastIndex) {
        fragment.appendChild(document.createTextNode(txt.substring(lastIndex, match.index)));
      }
      const nums = [...match[0].matchAll(/Source\s+(\d+)/gi)].map((m) => m[1]);
      if (nums.length > 0) {
        nums.forEach((num, i) => {
          const sourceKey = `[Source ${num}]`;
          const source =
            sourcesMap[sourceKey] || sourcesMap[`Source ${num}`] || sourcesMap[num];
          if (source) {
            const pill = document.createElement('span');
            pill.className = SOURCE_PILL_CLASS;
            pill.setAttribute('data-source-key', sourceKey);
            pill.setAttribute('data-source-title', source.title || sourceKey);
            pill.setAttribute('data-source-page', source.page != null ? String(source.page) : '');
            pill.setAttribute('data-source-filepath', source.file_path ?? '');
            pill.setAttribute('data-source-confidence', String(source.confidence ?? ''));
            pill.textContent = '↗';
            fragment.appendChild(pill);
            if (i < nums.length - 1) fragment.appendChild(document.createTextNode(' '));
          } else {
            fragment.appendChild(document.createTextNode(sourceKey));
          }
        });
      } else {
        fragment.appendChild(document.createTextNode(match[0]));
      }
      lastIndex = match.index + match[0].length;
    });
    if (lastIndex < txt.length) {
      fragment.appendChild(document.createTextNode(txt.substring(lastIndex)));
    }
    node.parentNode?.replaceChild(fragment, node);
  });
  return sanitizeChatHtml(tempDiv.innerHTML);
}
