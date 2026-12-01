import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rijiki/core/theme/app_theme.dart';
import 'package:rijiki/features/chat/domain/order_message.dart';
import 'package:rijiki/features/chat/presentation/controllers/order_chat_controller.dart';
import 'package:rijiki/features/chat/presentation/pages/order_chat_page.dart';

class _FixedChatController extends OrderChatController {
  _FixedChatController(super.orderId, this._state);

  final OrderChatState _state;

  @override
  OrderChatState build() => _state;
}

OrderMessage _message() => OrderMessage(
  id: 'm1',
  orderId: 'o1',
  senderId: 'u1',
  senderRole: MessageSenderRole.worker,
  body: 'Sepatu sudah siap dijemput',
  createdAt: DateTime(2026, 11, 27, 17, 30),
  mine: false,
);

Widget _page(OrderChatState state) {
  return ProviderScope(
    overrides: [
      orderChatProvider('o1').overrideWith(() => _FixedChatController('o1', state)),
    ],
    child: MaterialApp(theme: AppTheme.light, home: const OrderChatPage(orderId: 'o1')),
  );
}

void main() {
  group('Halaman chat order', () {
    testWidgets('order aktif menampilkan kolom ketik', (tester) async {
      await tester.pumpWidget(
        _page(OrderChatState(messages: [_message()], loading: false)),
      );
      await tester.pump();

      expect(find.byType(TextField), findsOneWidget);
      expect(find.textContaining('Percakapan ditutup'), findsNothing);
    });

    testWidgets('order selesai menyembunyikan kolom ketik', (tester) async {
      await tester.pumpWidget(
        _page(OrderChatState(messages: [_message()], loading: false, closed: true)),
      );
      await tester.pump();

      expect(find.byType(TextField), findsNothing);
      expect(find.textContaining('Percakapan ditutup'), findsOneWidget);
      // Riwayat tetap terbaca.
      expect(find.text('Sepatu sudah siap dijemput'), findsOneWidget);
    });

    testWidgets('jam pesan memakai waktu lokal pesan', (tester) async {
      await tester.pumpWidget(
        _page(OrderChatState(messages: [_message()], loading: false)),
      );
      await tester.pump();

      expect(find.text('17.30'), findsOneWidget);
    });
  });
}
