import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:rijiki/app/providers.dart';
import 'package:rijiki/core/error/failure.dart';
import 'package:rijiki/core/network/api_client.dart';
import 'package:rijiki/core/storage/token_storage.dart';
import 'package:rijiki/core/theme/app_colors.dart';
import 'package:rijiki/features/notifications/data/notification_repository_impl.dart';
import 'package:rijiki/features/notifications/domain/app_notification.dart';
import 'package:rijiki/features/notifications/domain/notification_repository.dart';
import 'package:rijiki/features/notifications/presentation/controllers/notification_list_controller.dart';
import 'package:rijiki/features/notifications/presentation/utils/notification_format.dart';

class _FakeTokens extends TokenStorage {
  @override
  Future<String?> readAccessToken() async => 'token-tes';

  @override
  Future<String?> readRefreshToken() async => 'refresh-tes';
}

NotificationRepositoryImpl _repo(
  Future<http.Response> Function(http.Request) handler,
) {
  return NotificationRepositoryImpl(
    api: ApiClient(
      baseUrl: 'https://contoh.test',
      tokenStorage: _FakeTokens(),
      client: MockClient(handler),
    ),
  );
}

Map<String, dynamic> _notificationJson({
  String id = 'notif-1',
  String type = 'order_status',
  String title = 'Sepatu sedang dibersihkan · RJK-1',
  String body = 'Sepatu sedang dalam proses pembersihan oleh tim Rijiki.',
  bool read = false,
  Map<String, dynamic>? data,
}) {
  return {
    'id': id,
    'type': type,
    'title': title,
    'body': body,
    'data': data ?? {'order_id': 'order-1', 'status': 'cleaning'},
    'read': read,
    'created_at': '2026-11-18T10:00:00.000Z',
  };
}

class _FakeNotificationRepository implements NotificationRepository {
  _FakeNotificationRepository({List<AppNotification>? items})
    : _items = items ??
          [
            AppNotification(
              id: 'notif-1',
              type: AppNotificationType.orderStatus,
              title: 'Order diperbarui',
              body: 'Sepatu sedang dibersihkan',
              read: false,
              createdAt: DateTime(2026, 11, 18, 10),
              data: const {'order_id': 'order-1'},
            ),
            AppNotification(
              id: 'notif-2',
              type: AppNotificationType.paymentPaid,
              title: 'Pembayaran diterima',
              body: 'Pembayaran berhasil',
              read: true,
              createdAt: DateTime(2026, 11, 18, 9),
              data: const {'order_id': 'order-1'},
            ),
          ];

  List<AppNotification> _items;
  final List<String> calls = [];
  final List<int> requestedPages = [];
  bool failMarkRead = false;

  @override
  Future<NotificationPage> fetch({required int page, required int limit}) async {
    calls.add('fetch:$page:$limit');
    requestedPages.add(page);
    if (page == 1) {
      return NotificationPage(
        items: _items,
        total: 3,
        unread: _items.where((item) => !item.read).length,
      );
    }
    return NotificationPage(
      items: [
        _items.last,
        AppNotification(
          id: 'notif-3',
          type: AppNotificationType.orderMessage,
          title: 'Pesan baru',
          body: 'Halo',
          read: false,
          createdAt: DateTime(2026, 11, 18, 8),
          data: const {'order_id': 'order-1'},
        ),
      ],
      total: 3,
      unread: 1,
    );
  }

  @override
  Future<int> fetchUnreadCount() async {
    calls.add('unread');
    return _items.where((item) => !item.read).length;
  }

  @override
  Future<int> markRead(String id) async {
    calls.add('markRead:$id');
    if (failMarkRead) throw const Failure(FailureType.network, 'putus');
    final index = _items.indexWhere((item) => item.id == id);
    if (index >= 0) _items[index] = _items[index].copyWith(read: true);
    return _items.where((item) => !item.read).length;
  }

  @override
  Future<void> markAllRead() async {
    calls.add('markAllRead');
    _items = [
      for (final item in _items) item.copyWith(read: true),
    ];
  }

  @override
  Future<void> registerDevice({
    required String token,
    required String platform,
  }) async {
    calls.add('register:$platform:$token');
  }

  @override
  Future<void> unregisterDevice(String token) async {
    calls.add('unregister:$token');
  }
}

ProviderContainer _containerWith(_FakeNotificationRepository repository) {
  final container = ProviderContainer(
    overrides: [notificationRepositoryProvider.overrideWithValue(repository)],
  );
  addTearDown(container.dispose);
  return container;
}

void main() {
  group('AppNotification.fromJson', () {
    test('memetakan tipe, isi, status baca, waktu, dan data navigasi', () {
      final notification = AppNotification.fromJson({
        ..._notificationJson(
          type: 'order_message',
          read: true,
          data: {'order_id': 'order-9', 'type': 'order_message'},
        ),
      });

      expect(notification.id, 'notif-1');
      expect(notification.type, AppNotificationType.orderMessage);
      expect(notification.title, 'Sepatu sedang dibersihkan · RJK-1');
      expect(notification.body, 'Sepatu sedang dalam proses pembersihan oleh tim Rijiki.');
      expect(notification.read, isTrue);
      expect(notification.data, {'order_id': 'order-9', 'type': 'order_message'});
      expect(notification.createdAt, DateTime.utc(2026, 11, 18, 10));
    });

    test('tipe asing jatuh ke unknown, bukan error', () {
      final notification = AppNotification.fromJson(_notificationJson(type: 'fitur_baru'));

      expect(notification.type, AppNotificationType.unknown);
      expect(notification.read, isFalse);
    });

    test('data bukan objek dan created_at kosong tidak membuat parsing gagal', () {
      final notification = AppNotification.fromJson({
        ..._notificationJson(),
        'data': 'bukan-map',
        'created_at': '',
        'title': null,
        'body': null,
      });

      expect(notification.data, isEmpty);
      expect(notification.title, '');
      expect(notification.body, '');
    });
  });

  group('NotificationRepositoryImpl', () {
    test('fetch mengirim page, limit, token, lalu memetakan halaman', () async {
      late http.Request captured;
      final repo = _repo((request) async {
        captured = request;
        return http.Response(
          jsonEncode({
            'items': [
              _notificationJson(),
              _notificationJson(
                id: 'notif-2',
                type: 'payment_paid',
                read: true,
                data: {'order_id': 'order-2'},
              ),
            ],
            'page': 2,
            'limit': 20,
            'total': 35,
            'unread': 4,
          }),
          200,
          headers: {'content-type': 'application/json'},
        );
      });

      final page = await repo.fetch(page: 2, limit: 20);

      expect(captured.url.path, '/api/notifications');
      expect(captured.url.queryParameters, {'page': '2', 'limit': '20'});
      expect(captured.headers['Authorization'], 'Bearer token-tes');
      expect(page.total, 35);
      expect(page.unread, 4);
      expect(page.items, hasLength(2));
      expect(page.items.first.type, AppNotificationType.orderStatus);
      expect(page.items.first.read, isFalse);
      expect(page.items.last.type, AppNotificationType.paymentPaid);
      expect(page.items.last.read, isTrue);
    });

    test('fetchUnreadCount membaca field unread', () async {
      late http.Request captured;
      final repo = _repo((request) async {
        captured = request;
        return http.Response(
          jsonEncode({'unread': 7}),
          200,
          headers: {'content-type': 'application/json'},
        );
      });

      expect(await repo.fetchUnreadCount(), 7);
      expect(captured.url.path, '/api/notifications/unread-count');
      expect(captured.headers['Authorization'], 'Bearer token-tes');
    });

    test('markRead memanggil endpoint read dan mengembalikan sisa unread', () async {
      late http.Request captured;
      final repo = _repo((request) async {
        captured = request;
        return http.Response(
          jsonEncode({'unread': 2}),
          200,
          headers: {'content-type': 'application/json'},
        );
      });

      expect(await repo.markRead('notif-9'), 2);
      expect(captured.method, 'POST');
      expect(captured.url.path, '/api/notifications/notif-9/read');
    });

    test('markAllRead memanggil endpoint read-all', () async {
      late http.Request captured;
      final repo = _repo((request) async {
        captured = request;
        return http.Response(
          jsonEncode({'updated': 5, 'unread': 0}),
          200,
          headers: {'content-type': 'application/json'},
        );
      });

      await repo.markAllRead();
      expect(captured.method, 'POST');
      expect(captured.url.path, '/api/notifications/read-all');
    });

    test('registerDevice dan unregisterDevice mengirim token serta platform', () async {
      final captured = <http.Request>[];
      final repo = _repo((request) async {
        captured.add(request);
        return http.Response(
          jsonEncode({'message': 'ok'}),
          200,
          headers: {'content-type': 'application/json'},
        );
      });

      await repo.registerDevice(token: 'token-fcm-123', platform: 'android');
      await repo.unregisterDevice('token-fcm-123');

      expect(captured, hasLength(2));
      expect(captured[0].method, 'POST');
      expect(captured[0].url.path, '/api/devices');
      expect(jsonDecode(captured[0].body), {
        'token': 'token-fcm-123',
        'platform': 'android',
      });
      expect(captured[1].method, 'DELETE');
      expect(captured[1].url.path, '/api/devices');
      expect(jsonDecode(captured[1].body), {'token': 'token-fcm-123'});
      expect(captured[1].headers['Authorization'], 'Bearer token-tes');
    });

    test('galat backend dikembalikan sebagai Failure dengan pesan server', () async {
      final repo = _repo((request) async {
        return http.Response(
          jsonEncode({
            'error': {
              'code': 'notifications_failed',
              'message': 'Gagal memuat notifikasi. Coba lagi ya.',
            },
          }),
          500,
          headers: {'content-type': 'application/json'},
        );
      });

      await expectLater(
        repo.fetch(page: 1, limit: 20),
        throwsA(
          isA<Failure>()
              .having((f) => f.type, 'type', FailureType.server)
              .having(
                (f) => f.message,
                'message',
                'Gagal memuat notifikasi. Coba lagi ya.',
              ),
        ),
      );
    });
  });

  group('NotificationListNotifier', () {
    test('build memuat halaman pertama', () async {
      final repository = _FakeNotificationRepository();
      final container = _containerWith(repository);
      container.listen(notificationListProvider, (_, _) {});

      final state = await container.read(notificationListProvider.future);

      expect(state.items, hasLength(2));
      expect(state.total, 3);
      expect(state.unread, 1);
      expect(state.page, 1);
      expect(state.hasMore, isTrue);
      expect(repository.calls, ['fetch:1:20']);
    });

    test('loadMore menambah halaman berikutnya tanpa duplikat', () async {
      final repository = _FakeNotificationRepository();
      final container = _containerWith(repository);
      container.listen(notificationListProvider, (_, _) {});
      await container.read(notificationListProvider.future);

      await container.read(notificationListProvider.notifier).loadMore();
      final state = container.read(notificationListProvider).value!;

      expect(repository.requestedPages, [1, 2]);
      expect(state.page, 2);
      expect(state.loadingMore, isFalse);
      expect(state.items.map((item) => item.id), ['notif-1', 'notif-2', 'notif-3']);
      expect(state.hasMore, isFalse);
    });

    test('markRead memperbarui item secara optimistis lalu memanggil backend', () async {
      final repository = _FakeNotificationRepository();
      final container = _containerWith(repository);
      container.listen(notificationListProvider, (_, _) {});
      final initial = await container.read(notificationListProvider.future);
      final first = initial.items.first;

      await container.read(notificationListProvider.notifier).markRead(first);
      final state = container.read(notificationListProvider).value!;

      expect(state.items.first.read, isTrue);
      expect(state.unread, 0);
      expect(repository.calls, contains('markRead:notif-1'));
    });

    test('markRead tetap menandai terbaca saat backend gagal', () async {
      final repository = _FakeNotificationRepository()..failMarkRead = true;
      final container = _containerWith(repository);
      container.listen(notificationListProvider, (_, _) {});
      final initial = await container.read(notificationListProvider.future);
      final first = initial.items.first;

      await container.read(notificationListProvider.notifier).markRead(first);
      final state = container.read(notificationListProvider).value!;

      expect(state.items.first.read, isTrue);
      expect(state.unread, 0);
    });

    test('markAllRead menandai semua item dan memanggil backend', () async {
      final repository = _FakeNotificationRepository();
      final container = _containerWith(repository);
      container.listen(notificationListProvider, (_, _) {});
      await container.read(notificationListProvider.future);

      await container.read(notificationListProvider.notifier).markAllRead();
      final state = container.read(notificationListProvider).value!;

      expect(state.unread, 0);
      expect(state.items.every((item) => item.read), isTrue);
      expect(repository.calls, contains('markAllRead'));
    });
  });

  group('tampilan notifikasi', () {
    test('setiap tipe punya ikon dan warna yang sesuai', () {
      expect(AppNotificationType.orderNew.icon, Icons.add_shopping_cart_rounded);
      expect(AppNotificationType.orderStatus.icon, Icons.local_shipping_outlined);
      expect(AppNotificationType.orderAssigned.icon, Icons.assignment_ind_outlined);
      expect(AppNotificationType.orderMessage.icon, Icons.chat_bubble_outline_rounded);
      expect(AppNotificationType.paymentPaid.icon, Icons.payments_outlined);
      expect(AppNotificationType.paymentExpired.icon, Icons.timer_off_outlined);
      expect(AppNotificationType.pointRedemption.icon, Icons.redeem_outlined);
      expect(AppNotificationType.pointRedemptionRequest.icon, Icons.card_giftcard_rounded);
      expect(AppNotificationType.unknown.icon, Icons.notifications_none_rounded);

      expect(AppNotificationType.paymentPaid.color, AppColors.success);
      expect(AppNotificationType.paymentExpired.color, AppColors.onSurfaceVariant);
      expect(AppNotificationType.unknown.color, AppColors.onSurfaceVariant);
    });

    test('timeLabel menampilkan selisih waktu ringkas', () {
      final now = DateTime.now();
      final recent = AppNotification(
        id: 'a',
        type: AppNotificationType.orderStatus,
        title: 'T',
        body: 'B',
        read: false,
        createdAt: now,
      );
      final fiveMinutes = AppNotification(
        id: 'b',
        type: AppNotificationType.orderStatus,
        title: 'T',
        body: 'B',
        read: false,
        createdAt: now.subtract(const Duration(minutes: 5)),
      );

      expect(recent.timeLabel, 'Baru saja');
      expect(fiveMinutes.timeLabel, contains('menit lalu'));
    });
  });
}
