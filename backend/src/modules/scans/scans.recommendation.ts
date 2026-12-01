import type { MlClassResult } from './scans.types';

/**
 * Recommendation Rules (PRD Bagian 9: Type + Material + Condition -> Service).
 *
 * Model hanya memberi label; pemetaan label ke layanan adalah aturan bisnis dan
 * sengaja ditaruh di backend (bukan Flutter) supaya bisa diubah tanpa rilis app.
 * Urutan array = prioritas: masalah struktural didahulukan daripada noda, karena
 * reparasi harus dikerjakan lebih dulu sebelum cuci.
 *
 * Kelas model (YOLO26-seg):
 *   condition: color_change, detached, dirty, normal, rip, yellowing
 *   material : canvas, leather, mesh, suede
 * Tidak ada kelas "Light/Heavy Dirt": keparahan dinilai dari `coverage`, yaitu
 * porsi luas foto yang tertutup instance kelas tersebut.
 */
interface Rule {
  condition: string;
  minConfidence: number;
  /** 0 berarti coverage tidak dipakai sebagai syarat. */
  minCoverage: number;
  serviceName: string;
  reason: string;
}

const HEAVY_DIRT_COVERAGE = 0.15;
const MIN_CONFIDENCE = 0.25;

const RULES: Rule[] = [
  { condition: 'rip', minConfidence: MIN_CONFIDENCE, minCoverage: 0, serviceName: 'Jahit Sepatu', reason: 'Ada bagian sepatu yang sobek' },
  { condition: 'detached', minConfidence: MIN_CONFIDENCE, minCoverage: 0, serviceName: 'Glue Repair Plus', reason: 'Sole terlepas; dilem ulang sekaligus dicuci' },
  { condition: 'yellowing', minConfidence: MIN_CONFIDENCE, minCoverage: 0, serviceName: 'Unyellowing', reason: 'Sole menguning' },
  { condition: 'dirty', minConfidence: MIN_CONFIDENCE, minCoverage: HEAVY_DIRT_COVERAGE, serviceName: 'Deep Clean', reason: 'Noda berat di sebagian besar sepatu' },
  { condition: 'dirty', minConfidence: MIN_CONFIDENCE, minCoverage: 0, serviceName: 'Reguler Treatment', reason: 'Ada noda ringan' },
  { condition: 'color_change', minConfidence: MIN_CONFIDENCE, minCoverage: 0, serviceName: 'Deep Clean', reason: 'Warna berubah atau pudar' },
  { condition: 'normal', minConfidence: MIN_CONFIDENCE, minCoverage: 0, serviceName: 'Reguler Treatment', reason: 'Kondisi sepatu relatif bersih' },
];

export interface Recommendation {
  serviceName: string;
  reason: string;
  /** Label kondisi yang memicu aturan, untuk audit. */
  condition: string;
}

/**
 * Pilih satu rekomendasi. Null bila tidak ada aturan yang berlaku (semua di
 * bawah ambang), supaya UI meminta customer memilih layanan sendiri.
 */
export function recommendService(condition: MlClassResult): Recommendation | null {
  for (const rule of RULES) {
    const confidence = condition.scores[rule.condition] ?? 0;
    const coverage = condition.coverage[rule.condition] ?? 0;
    if (confidence >= rule.minConfidence && coverage >= rule.minCoverage) {
      return { serviceName: rule.serviceName, reason: rule.reason, condition: rule.condition };
    }
  }
  return null;
}
