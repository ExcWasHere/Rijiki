/** Hasil satu model YOLO26-seg dari layanan ML (FastAPI di Azure VM). */
export interface MlClassResult {
  model: string;
  model_version: string;
  classes: string[];
  label: string | null;
  confidence: number;
  scores: Record<string, number>;
  coverage: Record<string, number>;
  instances: Array<{ class: string; confidence: number; box: number[] }>;
}

export interface MlPredictResult {
  condition: MlClassResult;
  material: MlClassResult;
  image: { width: number; height: number };
  timings_ms: { total: number };
}

export interface ScanResultView {
  id: string;
  image_url: string;
  predicted_shoe_type: string | null;
  shoe_type_confidence: number | null;
  predicted_material: string | null;
  material_confidence: number | null;
  predicted_condition: string | null;
  condition_confidence: number | null;
  recommended_service: {
    id: string;
    name: string;
    category: string | null;
    base_price: number;
  } | null;
  /** Alasan singkat dari aturan rekomendasi; null pada GET (tidak disimpan). */
  recommendation_reason: string | null;
  model_version: string | null;
  created_at: string;
  /** Rincian mentah untuk UI: skor per kelas, coverage, instance, peringatan. */
  analysis: {
    condition: MlClassResult;
    material: MlClassResult;
    warnings: string[];
  };
}
