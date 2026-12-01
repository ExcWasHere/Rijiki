import 'package:flutter_test/flutter_test.dart';
import 'package:rijiki/features/scan/data/scan_repository_impl.dart';
import 'package:rijiki/features/service/domain/care_service.dart';

/// Payload contoh sesuai respons nyata `POST /api/scans`.
Map<String, dynamic> _payload({
  String? conditionLabel = 'dirty',
  double conditionConfidence = 0.82,
  Map<String, dynamic>? service,
  String? reason,
  List<String> warnings = const [],
  Map<String, double> scores = const {'dirty': 0.82, 'normal': 0.05},
  List<Map<String, dynamic>> instances = const [
    {'class': 'dirty', 'confidence': 0.82, 'box': [10, 20, 110, 220]},
  ],
}) {
  return {
    'id': 'scan-1',
    'image_url': 'scans/user-1/abc.png',
    'predicted_shoe_type': null,
    'shoe_type_confidence': null,
    'predicted_material': 'canvas',
    'material_confidence': 0.51,
    'predicted_condition': conditionLabel,
    'condition_confidence': conditionConfidence,
    'recommended_service': service,
    'recommendation_reason': reason,
    'model_version': 'condition-31c4a7cc6d47',
    'created_at': '2026-12-01T00:00:00Z',
    'analysis': {
      'condition': {
        'model': 'condition',
        'model_version': 'condition-31c4a7cc6d47',
        'classes': ['color_change', 'detached', 'dirty', 'normal', 'rip', 'yellowing'],
        'label': conditionLabel,
        'confidence': conditionConfidence,
        'scores': scores,
        'coverage': {'dirty': 0.34},
        'instances': instances,
      },
      'material': {
        'model': 'material',
        'model_version': 'material-ff45ca5ac99e',
        'classes': ['canvas', 'leather', 'mesh', 'suede'],
        'label': 'canvas',
        'confidence': 0.51,
        'scores': {'canvas': 0.51},
        'coverage': {'canvas': 0.15},
        'instances': [],
      },
      'warnings': warnings,
    },
  };
}

const _deepClean = {
  'id': 'svc-deep',
  'name': 'Deep Clean',
  'category': 'cuci_sepatu',
  'base_price': 40000,
};

void main() {
  group('scanResultFromJson', () {
    test('memetakan label model ke teks Indonesia', () {
      final result = scanResultFromJson(
        _payload(
          service: _deepClean,
          reason: 'Noda berat di sebagian besar sepatu',
        ),
      );

      expect(result.id, 'scan-1');
      expect(result.imageKey, 'scans/user-1/abc.png');
      expect(result.material?.label, 'Kanvas');
      expect(result.material?.confidence, closeTo(0.51, 1e-9));
      expect(result.conditions.single.label, 'Noda atau kotor');
      expect(result.modelVersion, 'condition-31c4a7cc6d47');
    });

    test('tipe sepatu selalu null karena modelnya belum ada', () {
      expect(scanResultFromJson(_payload()).shoeType, isNull);
    });

    test('menggabungkan instance satu kelas dan mengurutkan dari paling yakin', () {
      final result = scanResultFromJson(
        _payload(
          instances: [
            {'class': 'dirty', 'confidence': 0.55},
            {'class': 'rip', 'confidence': 0.31},
            {'class': 'dirty', 'confidence': 0.71},
          ],
        ),
      );

      expect(result.conditions.map((c) => c.label).toList(), [
        'Noda atau kotor',
        'Sobek',
      ]);
      expect(result.conditions.first.confidence, closeTo(0.71, 1e-9));
    });

    test('membuang kelas di bawah ambang 0,25', () {
      final result = scanResultFromJson(
        _payload(instances: [
          {'class': 'dirty', 'confidence': 0.2},
          {'class': 'yellowing', 'confidence': 0.4},
        ]),
      );

      expect(result.conditions.map((c) => c.label).toList(), ['Menguning']);
    });

    test('memakai skor per kelas bila instance kosong', () {
      final result = scanResultFromJson(
        _payload(instances: const [], scores: const {'yellowing': 0.4, 'rip': 0.1}),
      );

      expect(result.conditions.map((c) => c.label).toList(), ['Menguning']);
    });

    test('kondisi kosong tetap hasil sah, bukan error', () {
      final result = scanResultFromJson(
        _payload(
          conditionLabel: null,
          conditionConfidence: 0,
          instances: const [],
          scores: const {'dirty': 0.0, 'normal': 0.05},
          warnings: ['model tidak menemukan kondisi sepatu di foto'],
        ),
      );

      expect(result.conditions, isEmpty);
      expect(result.warnings, hasLength(1));
    });

    test('memetakan layanan rekomendasi beserta alasannya', () {
      final result = scanResultFromJson(
        _payload(
          service: _deepClean,
          reason: 'Noda berat di sebagian besar sepatu',
        ),
      );

      expect(result.recommendedService?.id, 'svc-deep');
      expect(result.recommendedService?.name, 'Deep Clean');
      expect(result.recommendedService?.category, ServiceCategory.cuciSepatu);
      expect(result.recommendedService?.basePrice, 40000);
      expect(result.recommendationReason, 'Noda berat di sebagian besar sepatu');
    });

    test('rekomendasi null tidak dianggap error', () {
      final result = scanResultFromJson(_payload(service: null));

      expect(result.recommendedService, isNull);
      expect(result.recommendationReason, isNull);
    });

    test('kategori layanan tak dikenal diabaikan, bukan menebak', () {
      final result = scanResultFromJson(
        _payload(
          service: {
            'id': 'svc-x',
            'name': 'Cuci Tas',
            'category': 'cuci_tas',
            'base_price': 50000,
          },
        ),
      );

      expect(result.recommendedService, isNull);
    });
  });
}
