import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chatClosedReason } from '../src/modules/messages/messages.service.ts';

describe('chatClosedReason', () => {
  it('order aktif tetap bisa dibalas', () => {
    for (const status of ['order', 'pickup', 'waiting', 'cleaning', 'delivery'] as const) {
      assert.equal(chatClosedReason(status), null, `status ${status} seharusnya terbuka`);
    }
  });

  it('order selesai menutup percakapan', () => {
    const reason = chatClosedReason('completed');
    assert.ok(reason);
    assert.match(reason!, /sudah selesai/);
  });

  it('order dibatalkan menutup percakapan dengan pesan berbeda', () => {
    const reason = chatClosedReason('cancelled');
    assert.ok(reason);
    assert.match(reason!, /dibatalkan/);
    assert.notEqual(reason, chatClosedReason('completed'));
  });
});
