import 'dart:io';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:image/image.dart' as img;

/// Batas yang dipakai backend: foto scan maksimal 5 MB. Foto kamera resolusi
/// penuh bisa melewatinya, jadi dikompres lebih dulu sesuai PRD Bagian 22
/// (JPG kualitas 85, sisi terpanjang maksimal 1600 px).
const int _maxSide = 1600;
const int _quality = 85;

/// Kompres [path] ke JPG dan kembalikan path file baru.
///
/// Bila kompresi gagal (mis. format tak dikenal), file asli dikembalikan agar
/// backend tetap bisa menolak dengan pesan yang jelas, bukan gagal diam-diam.
Future<String> compressScanImage(String path) async {
  try {
    final source = File(path);
    final bytes = await source.readAsBytes();
    final compressed = await compute(_compressBytes, bytes);
    if (compressed == null) return path;

    final output = File(
      '${source.parent.path}/scan_${DateTime.now().millisecondsSinceEpoch}.jpg',
    );
    await output.writeAsBytes(compressed, flush: true);
    return output.path;
  } catch (e) {
    debugPrint('compressScanImage: dilewati ($e)');
    return path;
  }
}

/// Dijalankan di isolate terpisah karena decode/resize/encode bisa memakan
/// ratusan milidetik dan akan membuat UI tersendat bila di isolate utama.
Uint8List? _compressBytes(Uint8List bytes) {
  try {
    final decoded = img.decodeImage(bytes);
    if (decoded == null) return null;

    // Foto kamera HP menyimpan rotasi di EXIF; tanpa ini hasilnya bisa miring.
    final oriented = img.bakeOrientation(decoded);
    final longest = math.max(oriented.width, oriented.height);
    final resized = longest <= _maxSide
        ? oriented
        : oriented.width >= oriented.height
        ? img.copyResize(oriented, width: _maxSide)
        : img.copyResize(oriented, height: _maxSide);

    return Uint8List.fromList(img.encodeJpg(resized, quality: _quality));
  } catch (_) {
    return null;
  }
}
