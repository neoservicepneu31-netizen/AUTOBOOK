import { test } from 'node:test';
import assert from 'node:assert/strict';
import { archiveInvoice } from '../services/archiveInvoice.ts';
import type { Invoice } from '../types';

const invoice: Invoice = {
  id: 'test-1', carId: 'auto', title: 'Vidange', type: 'maintenance',
  km: 10000, price: 99, date: '2026-12-15', imageUrl: 'data:image/jpeg;base64,/9j/2Q=='
};

function storage(full = false) {
  let data = '[]';
  return {
    getAll: (): Invoice[] => JSON.parse(data),
    saveAll(items: Invoice[]) {
      if (full) return false;
      data = JSON.stringify(items);
      return true;
    }
  };
}

test('trois factures et leurs photos restent lisibles après relecture', async () => {
  const cache = storage();
  for (const title of ['Vidange', 'Révision', 'Pneus']) {
    await archiveInvoice({ ...invoice, title, id: title }, cache);
  }
  assert.deepEqual(cache.getAll().map(i => i.title), ['Pneus', 'Révision', 'Vidange']);
  assert.ok(cache.getAll().every(i => i.imageUrl === invoice.imageUrl));
});

test('écriture tardive et nouvelle tentative sur le même document', async () => {
  const cache = storage();
  const cloud = new Map<string, Invoice>();
  const write = async (item: Invoice) => { cloud.set(item.id, item); };
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  const late = pending.then(() => write(invoice));
  await assert.rejects(archiveInvoice(invoice, cache, () => late, 10), /timeout/);
  assert.equal(cache.getAll().length, 0);
  finish();
  await late;
  await archiveInvoice(invoice, cache, write);
  const corrected = { ...invoice, km: 11000 };
  await archiveInvoice(corrected, cache, write);
  assert.deepEqual([...cloud.values()], [corrected]);
  assert.deepEqual(cache.getAll(), [corrected]);
});

test('un refus distant ne produit pas de faux succès', async () => {
  const cache = storage();
  await assert.rejects(archiveInvoice(invoice, cache, async () => { throw Error('refus'); }), /refus/);
  assert.deepEqual(cache.getAll(), []);
});

test('stockage saturé avec et sans confirmation distante', async () => {
  await assert.rejects(archiveInvoice(invoice, storage(true)), /full/);
  assert.equal(await archiveInvoice(invoice, storage(true), async () => {}), false);
});
