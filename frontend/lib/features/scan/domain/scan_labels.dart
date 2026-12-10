/// Label kelas model (snake_case bahasa Inggris dari ONNX) → teks Indonesia
/// yang ditampilkan ke customer.
///
/// Kelas mengikuti model yang benar-benar dilatih:
///   condition: color_change, detached, dirty, normal, rip, yellowing
///   material : canvas, leather, mesh, suede
/// Label tak dikenal dikembalikan apa adanya supaya hasil baru dari model
/// berikutnya tetap tampil, bukan hilang.
library;

const Map<String, String> _conditionLabels = {
  'color_change': 'Warna berubah / pudar',
  'detached': 'Sole terlepas',
  'dirty': 'Noda atau kotor',
  'normal': 'Bersih',
  'rip': 'Sobek',
  'yellowing': 'Menguning',
};

const Map<String, String> _materialLabels = {
  'canvas': 'Kanvas',
  'leather': 'Kulit',
  'mesh': 'Mesh',
  'suede': 'Suede',
};

String conditionLabel(String raw) => _conditionLabels[raw] ?? raw;

String materialLabel(String raw) => _materialLabels[raw] ?? raw;
