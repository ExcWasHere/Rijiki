/**
 * SCEN-15 — Usability & User Acceptance (manual)
 *
 * Quality metric: Usability & UAT.
 *
 * Skenario ini **tidak bisa diotomatisasi**: butuh pengguna nyata memakai
 * aplikasi di perangkat dan menilai apakah alurnya mudah dipahami. Berkas ini
 * berisi satu test yang selalu *skip* beserta rujukan ke checklist manual
 * `docs/qa/SCEN-15-16-checklist-manual.md`, tempat hasilnya dicatat.
 *
 * Tujuannya dua: output `npm run test:qa` tetap menampilkan SCEN-15 supaya
 * dosen melihat cakupan lengkap, dan tidak ada kesan skenario ini "lupa diuji".
 */
import { describe } from 'node:test';
import { tc } from '../lib/assert';

describe('SCEN-15 Usability & User Acceptance', () => {
  const manual =
    'Manual — jalankan di perangkat, catat di docs/qa/SCEN-15-16-checklist-manual.md';

  tc('TC-UX-01', 'Customer menyelesaikan alur login -> scan -> order -> payment', () => {}, {
    skip: manual,
  });
  tc('TC-UX-02', 'Customer memahami arti status dan GPS pada tracking', () => {}, {
    skip: manual,
  });
  tc('TC-UX-03', 'Worker menyelesaikan receive -> update -> foto -> delivery', () => {}, {
    skip: manual,
  });
  tc('TC-UX-04', 'Owner menemukan menu dashboard, worker, finance, CMS, analytics', () => {}, {
    skip: manual,
  });
  tc('TC-UAT-01', 'Validasi workflow customer end-to-end oleh Rijiki', () => {}, {
    skip: manual,
  });
  tc('TC-UAT-02', 'Validasi workflow worker/owner oleh Rijiki', () => {}, {
    skip: manual,
  });
});
