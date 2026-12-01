abstract final class AppConstants {
  static const Duration splashStageDuration = Duration(milliseconds: 1500);
  static const Duration splashMinDuration = Duration(milliseconds: 2800);

  /// Scan sepatu memakai model sungguhan lewat backend (YOLO26-seg di Azure
  /// VM), jadi aktif di semua build. Bisa dimatikan tanpa ubah kode:
  /// `flutter build apk --dart-define=SCAN_DISABLED=true`.
  static const bool scanEnabled = !bool.fromEnvironment('SCAN_DISABLED');

  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://10.0.2.2:8787',
  );
  static const Duration requestTimeout = Duration(seconds: 15);
  static const String googleServerClientId = String.fromEnvironment(
    'GOOGLE_SERVER_CLIENT_ID',
  );

  static const int passwordMinLength = 8;
  static const int otpLength = 6;
  static const Duration otpResendCooldown = Duration(seconds: 60);
}
