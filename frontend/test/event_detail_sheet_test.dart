import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rijiki/core/enums/event_type.dart';
import 'package:rijiki/core/theme/app_theme.dart';
import 'package:rijiki/features/event/domain/event_promo.dart';
import 'package:rijiki/features/event/domain/promo_event.dart';
import 'package:rijiki/features/event/presentation/widgets/event_detail_sheet.dart';

EventPromo _promo({String code = 'EXCELL', bool available = true}) => EventPromo(
  id: 'p1',
  code: code,
  title: 'ExcBagi2',
  isPercentage: true,
  discountValue: 100,
  appliesToShipping: false,
  startDate: DateTime(2026, 11, 17),
  endDate: DateTime(2026, 11, 30),
  isActive: true,
  available: available,
  serviceNames: const ['Reguler Treatment', 'Deep Clean', 'Fast Clean'],
);

PromoEvent _event({EventPromo? promo}) => PromoEvent(
  id: 'e1',
  title: 'ExcBagi2',
  type: EventType.promo,
  description:
      'Klaim potongan harga dengan kode promo di bawah saat membuat pesanan.',
  startDate: DateTime(2026, 11, 17),
  endDate: DateTime(2026, 11, 30),
  promo: promo,
);

Future<void> _open(WidgetTester tester, PromoEvent event) async {
  await tester.pumpWidget(
    MaterialApp(
      theme: AppTheme.light,
      home: Builder(
        builder: (context) => Scaffold(
          body: Center(
            child: ElevatedButton(
              onPressed: () => showEventDetailSheet(context, event),
              child: const Text('buka'),
            ),
          ),
        ),
      ),
    ),
  );
  await tester.tap(find.text('buka'));
  await tester.pumpAndSettle();
}

void main() {
  group('Sheet detail acara & promo', () {
    testWidgets('sheet promo terbuka tanpa error layout', (tester) async {
      await tester.binding.setSurfaceSize(const Size(400, 900));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      await _open(tester, _event(promo: _promo()));

      expect(tester.takeException(), isNull);
      expect(find.text('ExcBagi2'), findsWidgets);
      expect(find.text('Kode promo'), findsOneWidget);
      expect(find.text('Salin'), findsOneWidget);
    });

    testWidgets('kode promo tampil satu baris, tidak menyempit vertikal', (
      tester,
    ) async {
      await tester.binding.setSurfaceSize(const Size(400, 900));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      await _open(tester, _event(promo: _promo()));

      final code = tester.getSize(find.text('EXCELL'));
      // Kode 6 huruf: lebar wajar > 50 px, tinggi satu baris < 40 px.
      expect(code.width, greaterThan(50), reason: 'kode menyempit jadi kolom');
      expect(code.height, lessThan(40), reason: 'teks turun ke banyak baris');
    });

    testWidgets('sheet acara tanpa promo tetap bisa dibuka', (tester) async {
      await tester.binding.setSurfaceSize(const Size(400, 900));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      await _open(tester, _event());

      expect(tester.takeException(), isNull);
      expect(find.text('ExcBagi2'), findsWidgets);
      expect(find.text('Kode promo'), findsNothing);
    });

    testWidgets('promo tidak tersedia menampilkan alasannya', (tester) async {
      await tester.binding.setSurfaceSize(const Size(400, 900));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      // End date 30 Nov 2026 sudah lewat relatif terhadap hari ini, jadi
      // alasan yang muncul adalah "Promo sudah berakhir."
      await _open(tester, _event(promo: _promo(available: false)));

      expect(tester.takeException(), isNull);
      expect(find.textContaining('Promo sudah berakhir'), findsOneWidget);
    });
  });
}
