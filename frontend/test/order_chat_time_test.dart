import 'package:flutter_test/flutter_test.dart';
import 'package:rijiki/core/utils/date_formatter.dart';
import 'package:rijiki/features/chat/domain/order_message.dart';

Map<String, dynamic> _json(String createdAt) => {
  'id': 'm1',
  'order_id': 'o1',
  'sender_id': 'u1',
  'sender_role': 'worker',
  'body': 'Sepatu sudah siap dijemput',
  'created_at': createdAt,
  'mine': false,
};

void main() {
  group('OrderMessage.fromJson', () {
    test('waktu UTC dikonversi ke waktu lokal perangkat', () {
      final message = OrderMessage.fromJson(_json('2026-11-27T10:30:00Z'));

      // Backend mengirim UTC; model harus menyimpan waktu lokal agar jam yang
      // dirender DateFormatter.time() sesuai zona perangkat.
      expect(message.createdAt.isUtc, isFalse);

      final offset = message.createdAt.timeZoneOffset;
      final expected = DateTime.utc(2026, 11, 27, 10, 30).add(offset);
      expect(DateFormatter.time(message.createdAt), DateFormatter.time(expected));
    });

    test('instant yang sama dengan sumber UTC (tidak bergeser)', () {
      final message = OrderMessage.fromJson(_json('2026-11-27T10:30:00Z'));

      // Nilai harus mewakili detik yang sama; hanya zona tampilannya berbeda.
      expect(
        message.createdAt.toUtc(),
        DateTime.utc(2026, 11, 27, 10, 30),
      );
    });

    test('created_at kosong tidak melempar error', () {
      final message = OrderMessage.fromJson(_json(''));
      expect(message.createdAt, isA<DateTime>());
    });
  });

  group('OrderThread', () {
    test('flag closed dari backend diteruskan', () {
      final thread = OrderThread(
        messages: const [],
        unread: 0,
        closed: true,
      );
      expect(thread.closed, isTrue);
    });

    test('default closed false supaya thread lama tetap bisa dibalas', () {
      expect(OrderThread.empty.closed, isFalse);
    });
  });
}
