import 'package:flutter/foundation.dart';
import 'package:rijiki/features/service/domain/care_service.dart';

@immutable
class ScanPrediction {
  const ScanPrediction({required this.label, required this.confidence});

  final String label;
  final double confidence;
}

/// Hasil satu kali scan.
///
/// Model saat ini hanya mengenali material dan kondisi; tipe sepatu belum ada
/// modelnya sehingga [shoeType] selalu null. Begitu pula [recommendedService]
/// bisa null bila tidak ada aturan rekomendasi yang cocok dengan kondisi foto.
@immutable
class ScanResult {
  const ScanResult({
    required this.id,
    this.imageKey,
    this.shoeType,
    this.material,
    this.conditions = const [],
    this.recommendedService,
    this.recommendationReason,
    required this.modelVersion,
    this.warnings = const [],
  });

  /// `scan_results.id` di backend.
  final String id;

  /// Key objek privat di R2 (folder `scans/`), bukan URL.
  final String? imageKey;

  final ScanPrediction? shoeType;
  final ScanPrediction? material;
  final List<ScanPrediction> conditions;

  final CareService? recommendedService;
  final String? recommendationReason;
  final String modelVersion;

  /// Catatan siap tampil dari backend, mis. kondisi tidak dikenali.
  final List<String> warnings;
}
