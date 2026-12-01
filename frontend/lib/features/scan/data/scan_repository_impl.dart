import 'package:rijiki/core/network/api_client.dart';
import 'package:rijiki/core/network/api_endpoint.dart';
import 'package:rijiki/features/scan/domain/scan_labels.dart';
import 'package:rijiki/features/scan/domain/scan_repository.dart';
import 'package:rijiki/features/scan/domain/scan_result.dart';
import 'package:rijiki/features/service/domain/care_service.dart';

/// Ambang skor minimum supaya sebuah kelas ditampilkan. Sama dengan ambang
/// backend (0,25) agar UI tidak menampilkan kelas yang dianggap tidak ada.
const double scanMinConfidence = 0.25;

/// Implementasi nyata: unggah foto ke `POST /api/scans`, lalu ubah respons
/// backend menjadi [ScanResult].
///
/// Backend yang memanggil layanan ML (FastAPI di Azure VM); aplikasi tidak
/// pernah tahu URL maupun API key-nya.
class ScanRepositoryImpl implements ScanRepository {
  ScanRepositoryImpl({required this.api});

  final ApiClient api;

  @override
  Future<ScanResult> analyze(String imagePath) async {
    try {
      final json = await api.postMultipart(
        ApiEndpoints.scans,
        auth: true,
        fields: const {},
        fileField: 'image',
        filePath: imagePath,
      );
      return scanResultFromJson(json);
    } on ScanException {
      rethrow;
    } on Exception catch (e) {
      throw ScanException(_messageFor(e));
    }
  }

  static String _messageFor(Object error) {
    final text = error.toString();
    if (text.contains('timeout') || text.contains('Timeout')) {
      return 'Analisis terlalu lama. Coba lagi ya.';
    }
    if (text.contains('ml_unavailable') || text.contains('502')) {
      return 'Layanan analisis sepatu sedang sibuk. Coba sebentar lagi.';
    }
    if (text.contains('network_error') ||
        text.contains('offline_error') ||
        text.contains('SocketException')) {
      return 'Tidak ada koneksi internet. Periksa jaringan lalu coba lagi.';
    }
    if (text.contains('profile_incomplete')) {
      return 'Lengkapi profil dulu sebelum scan sepatu.';
    }
    return 'Analisis gagal. Coba lagi ya.';
  }
}

/// Ubah payload `POST /api/scans` menjadi [ScanResult]. Dipisah dari HTTP
/// supaya bisa diuji tanpa jaringan.
ScanResult scanResultFromJson(Json json) {
  final analysis = json['analysis'] as Map<String, dynamic>? ?? const {};
  final condition = analysis['condition'] as Map<String, dynamic>? ?? const {};
  final warnings = (analysis['warnings'] as List<dynamic>? ?? const [])
      .map((item) => item.toString())
      .toList();

  final materialRaw = json['predicted_material'] as String?;
  final materialConfidence =
      (json['material_confidence'] as num?)?.toDouble() ?? 0;

  return ScanResult(
    id: json['id'] as String,
    imageKey: json['image_url'] as String?,
    // Model tipe sepatu belum ada, jadi selalu null.
    shoeType: null,
    material: materialRaw == null
        ? null
        : ScanPrediction(
            label: materialLabel(materialRaw),
            confidence: materialConfidence,
          ),
    conditions: _conditions(condition),
    recommendedService: _service(json['recommended_service']),
    recommendationReason: json['recommendation_reason'] as String?,
    modelVersion: json['model_version'] as String? ?? 'tidak diketahui',
    warnings: warnings,
  );
}

/// Ambil satu prediksi per kelas dari daftar instance model, diurutkan dari
/// yang paling yakin. Bila instance kosong tetapi skor per kelas ada (model
/// hanya memberi skor tanpa kotak), skor itu yang dipakai.
List<ScanPrediction> _conditions(Map<String, dynamic> condition) {
  final best = <String, double>{};

  for (final raw in condition['instances'] as List<dynamic>? ?? const []) {
    final instance = raw as Map<String, dynamic>;
    final label = instance['class'] as String?;
    final confidence = (instance['confidence'] as num?)?.toDouble() ?? 0;
    if (label == null || confidence < scanMinConfidence) continue;
    if (confidence > (best[label] ?? 0)) best[label] = confidence;
  }

  if (best.isEmpty) {
    final scores = condition['scores'] as Map<String, dynamic>? ?? const {};
    for (final entry in scores.entries) {
      final confidence = (entry.value as num?)?.toDouble() ?? 0;
      if (confidence >= scanMinConfidence) best[entry.key] = confidence;
    }
  }

  final entries = best.entries.toList()
    ..sort((a, b) => b.value.compareTo(a.value));
  return [
    for (final entry in entries)
      ScanPrediction(
        label: conditionLabel(entry.key),
        confidence: entry.value,
      ),
  ];
}

/// Layanan rekomendasi. Null bila backend tidak menemukan aturan yang cocok,
/// atau bila kategori layanan tidak dikenal (lebih aman daripada menebak).
CareService? _service(Object? raw) {
  if (raw is! Map<String, dynamic>) return null;
  final category = raw['category'] as String?;
  if (category == null) return null;
  final ServiceCategory parsed;
  try {
    parsed = ServiceCategory.fromJson(category);
  } on ArgumentError {
    return null;
  }
  return CareService(
    id: raw['id'] as String,
    name: raw['name'] as String,
    category: parsed,
    basePrice: (raw['base_price'] as num?)?.round() ?? 0,
  );
}
