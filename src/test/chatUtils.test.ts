import { describe, it, expect } from 'vitest';
import { normalizeSource, normalizeSourcesPayload } from '../pages/chat/utils/chatSources';
import { mapApiAnswerToPair, mapHistoryMessageToPair, resolvePairId } from '../pages/chat/utils/mapChatMessages';
import {
  extractClarificationOptions,
  resolveResponseKind,
} from '../pages/chat/utils/clarificationOptions';
import { clarificationOptionLetter } from '../pages/chat/utils/clarificationOptionLetter';

describe('chatSources', () => {
  it('normalizeSourcesPayload maps array indices to citation keys', () => {
    const { sources, sourcesMap } = normalizeSourcesPayload([
      { title: 'report.pdf', file_name: 'report.pdf' },
    ]);
    expect(sources).toHaveLength(1);
    expect(sourcesMap['[Source 1]']?.title).toBe('report.pdf');
    expect(sourcesMap['Source 1']?.title).toBe('report.pdf');
  });

  it('normalizeSource builds descriptive email titles for body sources', () => {
    const expectedDate = new Date('2026-12-03T10:30:00.000Z').toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });

    const source = normalizeSource({
      source_type: 'EMAIL',
      email_from: 'billing@example.com',
      email_subject: 'December invoice',
      email_date: '2026-12-03T10:30:00.000Z',
      email_part: 'body',
      file_name: 'invoice.pdf',
    });

    expect(source.title).toBe(
      `Email · From: billing@example.com · Subject: December invoice · ${expectedDate} · Body`
    );
  });

  it('normalizeSource prefers file_name for email attachment labels', () => {
    const source = normalizeSource({
      source_type: 'EMAIL',
      email_part: 'attachment',
      document: 'mail/9f86d081884c7d659a2feaa0c55ad015_original-path.pdf',
      file_name: 'real-attachment-name.pdf',
    });

    expect(source.title).toBe('Email · Attachment: real-attachment-name.pdf');
  });
});

describe('mapChatMessages', () => {
  it('mapApiAnswerToPair builds clarification pair without sources', () => {
    const pair = mapApiAnswerToPair('What date?', 'Please specify the year.', null, 'clarification');
    expect(pair.pairId).toBeTruthy();
    expect(pair.user.text).toBe('What date?');
    expect(pair.ai.responseKind).toBe('clarification');
    expect(pair.ai.sources).toHaveLength(0);
    expect(pair.ai.clarificationOptions).toBeUndefined();
  });

  it('mapApiAnswerToPair uses query_id when provided', () => {
    const pair = mapApiAnswerToPair('Q', 'A', null, 'answer', undefined, '507f1f77bcf86cd799439012');
    expect(pair.pairId).toBe('507f1f77bcf86cd799439012');
  });

  it('mapHistoryMessageToPair uses query_id from history payload', () => {
    const pair = mapHistoryMessageToPair({
      query_id: 'abc123',
      query: 'Hello',
      answer: 'Hi',
    });
    expect(pair.pairId).toBe('abc123');
    expect(pair.user.text).toBe('Hello');
  });

  it('resolvePairId prefers query_id then falls back', () => {
    expect(resolvePairId({ query_id: 'q1' })).toBe('q1');
    expect(resolvePairId({}, 'fallback-id')).toBe('fallback-id');
    expect(resolvePairId({})).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
  });

  it('mapApiAnswerToPair attaches clarification options when provided', () => {
    const pair = mapApiAnswerToPair(
      'Which doctor?',
      'Please clarify which doctor you mean.',
      null,
      'clarification',
      ['Dr. Agarwal', 'Dr. Upendra']
    );
    expect(pair.ai.clarificationOptions).toEqual(['Dr. Agarwal', 'Dr. Upendra']);
  });
});

describe('clarificationOptions', () => {
  it('extractClarificationOptions prefers options then clarification_options', () => {
    expect(extractClarificationOptions({ options: ['A'] })).toEqual(['A']);
    expect(extractClarificationOptions({ clarification_options: ['B'] })).toEqual(['B']);
  });

  it('resolveResponseKind reads snake_case or camelCase', () => {
    expect(resolveResponseKind({ response_kind: 'clarification' })).toBe('clarification');
    expect(resolveResponseKind({ responseKind: 'clarification' })).toBe('clarification');
    expect(resolveResponseKind({ response_kind: 'answer' })).toBe('answer');
  });

  it('clarificationOptionLetter returns A, B, C', () => {
    expect(clarificationOptionLetter(0)).toBe('A');
    expect(clarificationOptionLetter(1)).toBe('B');
    expect(clarificationOptionLetter(2)).toBe('C');
  });
});
