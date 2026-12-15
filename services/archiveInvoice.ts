import type { Invoice } from '../types';

export async function withDeadline<T>(operation: Promise<T>, delay = 15000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Archive timeout')), delay);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function upsertInvoice(invoice: Invoice, list: Invoice[]) {
  return [invoice, ...list.filter(item => item.id !== invoice.id)];
}

// A timed-out Firestore write may still finish. Retries reuse the same document ID.
export async function archiveInvoice(
  invoice: Invoice,
  cache: { getAll(): Invoice[]; saveAll(items: Invoice[]): boolean },
  sync?: (item: Invoice) => Promise<void>,
  delay = 15000
) {
  if (sync) await withDeadline(sync(invoice), delay);
  const cached = cache.saveAll(upsertInvoice(invoice, cache.getAll()));
  if (!cached && !sync) throw new Error('Local storage full');
  return cached;
}
