import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:rijiki/core/theme/app_colors.dart';
import 'package:rijiki/core/theme/app_spacing.dart';
import 'package:rijiki/core/utils/date_formatter.dart';
import 'package:rijiki/features/rating/domain/managed_rating.dart';
import 'package:rijiki/features/rating/presentation/controllers/testimonial_manage_controller.dart';
import 'package:rijiki/features/rating/presentation/utils/recap_share.dart';

/// Alur unduh rekap testimoni: pilih rentang tanggal → backend membuat ZIP →
/// lembar bagikan sistem. Dipakai halaman Testimoni dan pintasan di beranda
/// owner, supaya keduanya berperilaku sama.
Future<void> startTestimonialExport(
  BuildContext context,
  WidgetRef ref,
) async {
  final messenger = ScaffoldMessenger.of(context);
  final request = await showModalBottomSheet<RecapRequest>(
    context: context,
    isScrollControlled: true,
    backgroundColor: AppColors.surface,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(
        top: Radius.circular(AppSpacing.radiusLg),
      ),
    ),
    builder: (_) => const TestimonialExportSheet(),
  );
  if (request == null) return;

  messenger
    ..hideCurrentSnackBar()
    ..showSnackBar(
      const SnackBar(content: Text('Menyiapkan rekap, mohon tunggu...')),
    );
  final file = await ref.read(recapExportProvider.notifier).run(request);
  messenger.hideCurrentSnackBar();

  if (file == null) {
    messenger.showSnackBar(
      SnackBar(
        content: Text(
          ref.read(recapExportProvider).error ?? 'Rekap gagal dibuat.',
        ),
      ),
    );
    return;
  }

  if (file.truncated) {
    messenger.showSnackBar(
      SnackBar(
        content: Text(
          'Rekap memuat ${file.included} dari ${file.total} foto. '
          'Persempit rentang tanggal untuk sisanya.',
        ),
      ),
    );
  }

  try {
    await shareRecapFile(file);
  } catch (_) {
    messenger
      ..hideCurrentSnackBar()
      ..showSnackBar(
        const SnackBar(
          content: Text('Rekap sudah dibuat, tetapi gagal dibuka. Coba lagi.'),
        ),
      );
  }
}

/// Lembar pilihan sumber rekap dan rentang tanggal.
class TestimonialExportSheet extends StatefulWidget {
  const TestimonialExportSheet({super.key});

  @override
  State<TestimonialExportSheet> createState() => _TestimonialExportSheetState();
}

class _TestimonialExportSheetState extends State<TestimonialExportSheet> {
  RecapSource _source = RecapSource.testimonials;
  DateTimeRange? _range;

  Future<void> _pickRange() async {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final picked = await showDateRangePicker(
      context: context,
      firstDate: DateTime(today.year - 2),
      lastDate: today,
      initialDateRange: _range,
    );
    if (picked != null && mounted) setState(() => _range = picked);
  }

  Widget _sourceChip(RecapSource source, String label) {
    final selected = _source == source;
    return ChoiceChip(
      selected: selected,
      onSelected: (_) => setState(() => _source = source),
      showCheckmark: false,
      label: Text(label),
      backgroundColor: AppColors.surface,
      selectedColor: AppColors.primary.withValues(alpha: 0.3),
      shape: const StadiumBorder(),
      side: BorderSide(
        color: selected
            ? AppColors.primaryDark
            : AppColors.outline.withValues(alpha: 0.4),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final textTheme = Theme.of(context).textTheme;
    final range = _range;
    final isBeforeAfter = _source == RecapSource.beforeAfter;

    return Padding(
      padding: EdgeInsets.fromLTRB(
        AppSpacing.lg,
        AppSpacing.lg,
        AppSpacing.lg,
        MediaQuery.of(context).viewInsets.bottom + AppSpacing.lg,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Unduh rekap (ZIP)', style: textTheme.titleMedium),
          const SizedBox(height: AppSpacing.md),
          Wrap(
            spacing: AppSpacing.sm,
            children: [
              _sourceChip(RecapSource.testimonials, 'Testimoni customer'),
              _sourceChip(RecapSource.beforeAfter, 'Foto before/after'),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          Text(
            isBeforeAfter
                ? 'Foto sebelum dan sesudah dari worker. Foto ini dihapus '
                      'otomatis 1 bulan setelah diunggah, jadi unduh sebelum itu. '
                      'Tanpa tanggal: 30 hari terakhir.'
                : 'Foto testimoni dari customer beserta rating dan komentar. '
                      'Tanpa tanggal: semua rating.',
            style: textTheme.bodySmall?.copyWith(
              color: AppColors.onSurfaceVariant,
            ),
          ),
          const SizedBox(height: AppSpacing.md),
          Row(
            children: [
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: _pickRange,
                  icon: const Icon(Icons.date_range_rounded),
                  label: Text(
                    range == null
                        ? 'Pilih rentang tanggal'
                        : '${DateFormatter.shortDate(range.start)} – '
                              '${DateFormatter.shortDate(range.end)}',
                  ),
                ),
              ),
              if (range != null)
                IconButton(
                  tooltip: 'Hapus tanggal',
                  onPressed: () => setState(() => _range = null),
                  icon: const Icon(Icons.close_rounded),
                ),
            ],
          ),
          const SizedBox(height: AppSpacing.lg),
          SizedBox(
            width: double.infinity,
            child: FilledButton(
              onPressed: () => Navigator.pop(
                context,
                RecapRequest(
                  source: _source,
                  startDate: range?.start,
                  endDate: range?.end,
                ),
              ),
              child: const Text('Unduh'),
            ),
          ),
        ],
      ),
    );
  }
}
