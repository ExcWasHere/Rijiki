import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rijiki/core/theme/app_theme.dart';
import 'package:rijiki/features/scan/domain/scan_result.dart';
import 'package:rijiki/features/scan/presentation/controllers/scan_controller.dart';
import 'package:rijiki/features/scan/presentation/pages/customer/scan_result_page.dart';
import 'package:rijiki/features/service/domain/care_service.dart';

class _FixedScanController extends ScanController {
  _FixedScanController(this._state);

  final ScanState _state;

  @override
  ScanState build() => _state;
}

ScanState _success(ScanResult result) =>
    ScanState(status: ScanStatus.success, result: result);

Widget _wrap(ScanState state) {
  return ProviderScope(
    overrides: [scanControllerProvider.overrideWith(() => _FixedScanController(state))],
    child: MaterialApp(theme: AppTheme.light, home: const ScanResultPage()),
  );
}

void main() {
  group('Halaman hasil scan', () {
    testWidgets('kondisi dan rekomendasi kosong tidak membuat halaman gagal', (
      tester,
    ) async {
      await tester.pumpWidget(
        _wrap(
          _success(
            const ScanResult(
              id: 'scan-1',
              material: ScanPrediction(label: 'Kanvas', confidence: 0.51),
              modelVersion: 'condition-test',
              warnings: ['kondisi tidak dikenali; pilih layanan manual'],
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Material'), findsOneWidget);
      expect(find.text('Kondisi belum terbaca'), findsOneWidget);
      expect(find.text('Belum ada rekomendasi otomatis'), findsOneWidget);
      expect(find.text('Pilih layanan sendiri'), findsOneWidget);
      expect(find.text('Pesan layanan ini'), findsNothing);
      // Catatan dari backend ikut tampil (perlu digulir karena di bawah).
      await tester.scrollUntilVisible(
        find.textContaining('kondisi tidak dikenali'),
        200,
      );
      expect(find.textContaining('kondisi tidak dikenali'), findsOneWidget);
    });

    testWidgets('rekomendasi tampil beserta alasannya', (tester) async {
      await tester.pumpWidget(
        _wrap(
          _success(
            const ScanResult(
              id: 'scan-2',
              material: ScanPrediction(label: 'Kanvas', confidence: 0.51),
              conditions: [
                ScanPrediction(label: 'Bersih', confidence: 0.8),
              ],
              recommendedService: CareService(
                id: 'svc-reg',
                name: 'Reguler Treatment',
                category: ServiceCategory.cuciSepatu,
                basePrice: 25000,
              ),
              recommendationReason: 'Kondisi sepatu relatif bersih',
              modelVersion: 'condition-test',
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Reguler Treatment'), findsOneWidget);
      expect(find.text('Kondisi sepatu relatif bersih'), findsOneWidget);
      expect(find.text('Pesan layanan ini'), findsOneWidget);
      expect(find.text('Kondisi belum terbaca'), findsNothing);
    });

    testWidgets('kartu tipe sepatu tidak muncul selama modelnya belum ada', (
      tester,
    ) async {
      await tester.pumpWidget(
        _wrap(
          _success(
            const ScanResult(id: 'scan-3', modelVersion: 'condition-test'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Tipe sepatu'), findsNothing);
      expect(find.text('Material'), findsNothing);
    });
  });
}
