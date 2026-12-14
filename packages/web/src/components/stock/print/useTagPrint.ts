import { createElement, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import type { QueryClient } from '../../../query/query-client';
import { useQueryClient } from '../../../query/QueryProvider';
import { pieceQuery } from '../stock-queries';
import { type TagLabelData, toTagLabel } from './TagLabel';
import { TagPrintSheet } from './TagPrintSheet';
import { TAG_CONFIG } from './tag-config';

/** The most copies of one tag in a single print job. */
export const MAX_COPIES = 99;

/**
 * Every sentence the print flow shows. The browser cannot say whether a label came out of the
 * printer, so none of these claims it did.
 */
export const PRINT_WORDS = {
  preparing: 'Getting the tag details…',
  dialog: 'Sent to the print dialog. Pick the TVS printer there and confirm. Nothing has printed yet.',
  closed: 'Print dialog closed. This app cannot tell if the label came out, so check the printed tag before it goes on the piece.',
  failed: (tagNos: readonly string[]): string => `Could not read ${tagNos.join(', ')} so nothing was sent to print.`,
} as const;

/** The labels of a job, each repeated `copies` times in order. A copies value that is not a whole number of 1 or more means 1. */
export function buildTagJob(labels: readonly TagLabelData[], copies = 1): TagLabelData[] {
  const n = Number.isInteger(copies) && copies >= 1 ? Math.min(copies, MAX_COPIES) : 1;
  return labels.flatMap((label) => Array.from({ length: n }, () => label));
}

/** How long the sheet stays mounted when no afterprint event arrives. */
export const PRINT_FALLBACK_MS = 120_000;

/** The part of the browser the print flow needs. */
export interface PrintEnv {
  print(): void;
  /** Calls `cb` when the print dialog closes; returns the remover. */
  onAfterPrint(cb: () => void): () => void;
  /** Calls `cb` once after `ms`; returns the canceller. */
  setTimer(cb: () => void, ms: number): () => void;
}

/**
 * Opens the print dialog once and calls `onClosed` once, on afterprint or, if that never comes,
 * PRINT_FALLBACK_MS after print() returns. It does not close when print() returns: browsers that
 * return before the preview is built still need the sheet mounted. Chrome fires afterprint when the
 * dialog closes, so it closes there as before.
 */
export function startPrint(env: PrintEnv, onClosed: () => void): void {
  let closed = false;
  let off: (() => void) | null = null;
  let cancel: (() => void) | null = null;
  const finish = () => {
    if (closed) return;
    closed = true;
    off?.();
    cancel?.();
    onClosed();
  };
  off = env.onAfterPrint(finish);
  env.print();
  if (!closed) cancel = env.setTimer(finish, PRINT_FALLBACK_MS);
}

export const windowEnv = (): PrintEnv => ({
  print: () => window.print(),
  onAfterPrint: (cb) => {
    window.addEventListener('afterprint', cb);
    return () => window.removeEventListener('afterprint', cb);
  },
  setTimer: (cb, ms) => {
    const id = window.setTimeout(cb, ms);
    return () => window.clearTimeout(id);
  },
});

/**
 * Reads each piece afresh (so a reprint shows the current HUID) and builds its label. A tag whose
 * read fails is named in `failed`.
 */
export async function loadTagLabels(client: QueryClient, tagNos: readonly string[]): Promise<{ labels: TagLabelData[]; failed: string[] }> {
  const results = await Promise.all(
    tagNos.map(async (tagNo) => {
      const def = pieceQuery(tagNo);
      try {
        const read = await client.refetch(def);
        const piece = read ? client.getSnapshot(def).data?.piece : undefined;
        return piece ? toTagLabel(piece) : null;
      } catch {
        return null;
      }
    }),
  );
  const labels: TagLabelData[] = [];
  const failed: string[] = [];
  results.forEach((label, i) => {
    if (label) labels.push(label);
    else failed.push(tagNos[i]);
  });
  return { labels, failed };
}

export type TagPrintPhase = 'idle' | 'preparing' | 'dialog' | 'closed' | 'failed';

export interface TagPrint {
  phase: TagPrintPhase;
  message: string | null;
  /** The labels of the job in progress, copies included; empty when none. */
  labels: TagLabelData[];
  printTags(tagNos: readonly string[], opts?: { copies?: number }): Promise<void>;
  printLabels(labels: readonly TagLabelData[], opts?: { copies?: number }): void;
  /** The print pages while a job is active, else null. Render it once, anywhere in the screen. */
  sheet: ReactNode;
}

interface Job {
  id: number;
  labels: TagLabelData[];
}

/**
 * Prints tags through the browser's print dialog. It reads pieces and prints; it never calls an
 * action, never writes to the query cache and never changes a piece status.
 */
export function useTagPrint(): TagPrint {
  const client = useQueryClient();
  const [phase, setPhase] = useState<TagPrintPhase>('idle');
  const [failedTags, setFailedTags] = useState<string[]>([]);
  const [job, setJob] = useState<Job | null>(null);
  const nextId = useRef(0);
  const lastPrinted = useRef(0);

  const begin = useCallback((labels: readonly TagLabelData[], copies: number | undefined) => {
    const list = buildTagJob(labels, copies);
    if (list.length === 0) return;
    nextId.current += 1;
    setJob({ id: nextId.current, labels: list });
    setPhase('dialog');
  }, []);

  // Load the logo once so it is cached before the print dialog opens.
  useEffect(() => {
    if (TAG_CONFIG.logo.imagePath && typeof Image !== 'undefined') new Image().src = TAG_CONFIG.logo.imagePath;
  }, []);
  useEffect(() => {
    if (!job || lastPrinted.current === job.id) return;
    lastPrinted.current = job.id;
    startPrint(windowEnv(), () => {
      setPhase('closed');
      setJob(null);
    });
  }, [job]);

  const printTags = useCallback(
    async (tagNos: readonly string[], opts?: { copies?: number }) => {
      if (tagNos.length === 0) return;
      setFailedTags([]);
      setPhase('preparing');
      const { labels, failed } = await loadTagLabels(client, tagNos);
      if (failed.length > 0) {
        setFailedTags(failed);
        setPhase('failed');
        return;
      }
      begin(labels, opts?.copies);
    },
    [client, begin],
  );

  const printLabels = useCallback(
    (labels: readonly TagLabelData[], opts?: { copies?: number }) => {
      setFailedTags([]);
      begin(labels, opts?.copies);
    },
    [begin],
  );

  const message =
    phase === 'preparing'
      ? PRINT_WORDS.preparing
      : phase === 'dialog'
        ? PRINT_WORDS.dialog
        : phase === 'closed'
          ? PRINT_WORDS.closed
          : phase === 'failed'
            ? PRINT_WORDS.failed(failedTags)
            : null;

  return {
    phase,
    message,
    labels: job?.labels ?? [],
    printTags,
    printLabels,
    sheet: job ? createElement(TagPrintSheet, { labels: job.labels }) : null,
  };
}
