import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:rijiki/app/router/route_paths.dart';
import 'package:rijiki/core/theme/app_colors.dart';
import 'package:rijiki/core/theme/app_spacing.dart';
import 'package:rijiki/features/scan/presentation/controllers/scan_controller.dart';
import 'package:rijiki/features/scan/presentation/utils/scan_navigation.dart';
import 'package:rijiki/features/scan/presentation/widgets/recommended_service_card.dart';
import 'package:rijiki/features/scan/presentation/widgets/scan_result_card.dart';
import 'package:rijiki/shared/widgets/app_card.dart';
import 'package:rijiki/shared/widgets/empty_state.dart';

class ScanResultPage extends ConsumerWidget {
  const ScanResultPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = ref.watch(scanControllerProvider);
    final result = state.result;
    final textTheme = Theme.of(context).textTheme;

    if (result == null) {
      return Scaffold(
        appBar: AppBar(
          leading: IconButton(
            icon: const Icon(Icons.close_rounded),
            onPressed: context.closeScan,
          ),
          title: const Text('Hasil scan'),
        ),
        body: Center(
          child: EmptyState(
            icon: Icons.document_scanner_outlined,
            title: 'Belum ada hasil scan',
            message: 'Foto sepatumu dulu untuk mendapat rekomendasi.',
            actionLabel: 'Scan sekarang',
            onAction: () => context.pushReplacement(RoutePaths.customerScan),
          ),
        ),
      );
    }

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        leading: IconButton(
          icon: const Icon(Icons.close_rounded),
          onPressed: context.closeScan,
        ),
        title: const Text('Hasil scan'),
      ),
      body: ListView(
        padding: const EdgeInsets.all(AppSpacing.lg),
        children: [
          if (state.imagePath != null)
            AspectRatio(
              aspectRatio: 16 / 10,
              child: ClipRRect(
                borderRadius: BorderRadius.circular(AppSpacing.radiusMd),
                child: Image.file(
                  File(state.imagePath!),
                  fit: BoxFit.cover,
                  errorBuilder: (_, _, _) => ColoredBox(
                    color: AppColors.outline.withValues(alpha: 0.2),
                    child: const Icon(
                      Icons.image_outlined,
                      color: AppColors.onSurfaceVariant,
                    ),
                  ),
                ),
              ),
            ),
          const SizedBox(height: AppSpacing.lg),
          Text('Hasil analisis', style: textTheme.titleMedium),
          const SizedBox(height: AppSpacing.sm + 4),
          // Model belum punya kelas tipe sepatu, jadi kartu ini hanya muncul
          // bila suatu saat backend mengirimkannya.
          if (result.shoeType != null) ...[
            ScanResultCard(
              icon: Icons.checkroom_rounded,
              title: 'Tipe sepatu',
              predictions: [result.shoeType!],
            ),
            const SizedBox(height: 12),
          ],
          if (result.material != null) ...[
            ScanResultCard(
              icon: Icons.layers_outlined,
              title: 'Material',
              predictions: [result.material!],
            ),
            const SizedBox(height: 12),
          ],
          if (result.conditions.isNotEmpty)
            ScanResultCard(
              icon: Icons.water_drop_outlined,
              title: 'Kondisi',
              predictions: result.conditions,
            )
          else
            const _NoConditionCard(),
          const SizedBox(height: AppSpacing.lg),
          Text('Layanan yang cocok', style: textTheme.titleMedium),
          const SizedBox(height: AppSpacing.sm + 4),
          if (result.recommendedService != null)
            RecommendedServiceCard(
              service: result.recommendedService!,
              reason:
                  result.recommendationReason ??
                  'Dipilih berdasarkan kondisi sepatu pada foto.',
            )
          else
            const _NoRecommendationCard(),
          if (result.warnings.isNotEmpty) ...[
            const SizedBox(height: AppSpacing.sm),
            _WarningNote(warnings: result.warnings),
          ],
          const SizedBox(height: AppSpacing.md),
          const _Disclaimer(),
        ],
      ),
      bottomNavigationBar: DecoratedBox(
        decoration: BoxDecoration(
          color: AppColors.surface,
          border: Border(
            top: BorderSide(color: AppColors.outline.withValues(alpha: 0.25)),
          ),
        ),
        child: SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(
              AppSpacing.lg,
              AppSpacing.md,
              AppSpacing.lg,
              AppSpacing.sm,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                // Tanpa rekomendasi, customer diarahkan memilih layanan sendiri.
                FilledButton(
                  onPressed: () {
                    final service = result.recommendedService;
                    if (service == null) {
                      context.go(RoutePaths.customerServices);
                      return;
                    }
                    context.go(
                      RoutePaths.orderCreateFor(serviceId: service.id),
                    );
                  },
                  child: Text(
                    result.recommendedService == null
                        ? 'Pilih layanan sendiri'
                        : 'Pesan layanan ini',
                  ),
                ),
                TextButton(
                  onPressed: () =>
                      context.pushReplacement(RoutePaths.customerScan),
                  child: const Text('Scan ulang'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Disclaimer extends StatelessWidget {
  const _Disclaimer();

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Icon(
          Icons.info_outline_rounded,
          size: 18,
          color: AppColors.onSurfaceVariant,
        ),
        const SizedBox(width: 8),
        Expanded(
          child: Text(
            'Ini rekomendasi awal dari sistem. Tim Rijiki tetap mengecek kondisi sepatumu langsung sebelum dikerjakan.',
            style: Theme.of(
              context,
            ).textTheme.bodySmall?.copyWith(color: AppColors.onSurfaceVariant),
          ),
        ),
      ],
    );
  }
}

/// Kondisi kosong: model tidak menemukan kelas kondisi di atas ambang. Ini
/// hasil yang sah (mis. foto bukan sepatu), bukan error.
class _NoConditionCard extends StatelessWidget {
  const _NoConditionCard();

  @override
  Widget build(BuildContext context) {
    final textTheme = Theme.of(context).textTheme;
    return AppCard(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(
            Icons.help_outline_rounded,
            size: 20,
            color: AppColors.onSurfaceVariant,
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Kondisi belum terbaca', style: textTheme.titleMedium),
                const SizedBox(height: 4),
                Text(
                  'Coba foto ulang dengan sepatu memenuhi bingkai dan pencahayaan cukup.',
                  style: textTheme.bodySmall?.copyWith(
                    color: AppColors.onSurfaceVariant,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Tidak ada aturan rekomendasi yang cocok: arahkan customer memilih sendiri.
class _NoRecommendationCard extends StatelessWidget {
  const _NoRecommendationCard();

  @override
  Widget build(BuildContext context) {
    final textTheme = Theme.of(context).textTheme;
    return AppCard(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(
            Icons.tune_rounded,
            size: 20,
            color: AppColors.onSurfaceVariant,
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Belum ada rekomendasi otomatis', style: textTheme.titleMedium),
                const SizedBox(height: 4),
                Text(
                  'Pilih layanan sendiri, atau serahkan sepatumu ke outlet untuk dicek langsung.',
                  style: textTheme.bodySmall?.copyWith(
                    color: AppColors.onSurfaceVariant,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Catatan dari backend, mis. "layanan X belum ada di CMS".
class _WarningNote extends StatelessWidget {
  const _WarningNote({required this.warnings});

  final List<String> warnings;

  @override
  Widget build(BuildContext context) {
    final textTheme = Theme.of(context).textTheme;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Icon(
          Icons.info_outline_rounded,
          size: 16,
          color: AppColors.onSurfaceVariant,
        ),
        const SizedBox(width: 6),
        Expanded(
          child: Text(
            warnings.join(' '),
            style: textTheme.bodySmall?.copyWith(
              color: AppColors.onSurfaceVariant,
            ),
          ),
        ),
      ],
    );
  }
}
