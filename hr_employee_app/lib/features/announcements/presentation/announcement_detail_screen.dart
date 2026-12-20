import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/core/widgets/app_card.dart';
import 'package:hr_employee_app/core/widgets/app_snackbar.dart';
import 'package:hr_employee_app/core/widgets/async_value_view.dart';
import 'package:hr_employee_app/core/widgets/pull_to_refresh.dart';
import 'package:hr_employee_app/core/widgets/status_chip.dart';
import 'package:hr_employee_app/features/announcements/data/announcement_file_opener.dart';
import 'package:hr_employee_app/features/announcements/domain/announcement.dart';
import 'package:hr_employee_app/features/announcements/presentation/announcement_providers.dart';
import 'package:hr_employee_app/features/announcements/presentation/announcements_screen.dart';
import 'package:hr_employee_app/features/grievance/presentation/widgets/grievance_header.dart';
import 'package:material_ui/material_ui.dart';

/// One announcement. Opening it records the read; a button confirms it when
/// HR asks for that.
class AnnouncementDetailScreen extends ConsumerStatefulWidget {
  const AnnouncementDetailScreen({required this.announcementId, super.key});

  final int announcementId;

  @override
  ConsumerState<AnnouncementDetailScreen> createState() =>
      _AnnouncementDetailScreenState();
}

class _AnnouncementDetailScreenState
    extends ConsumerState<AnnouncementDetailScreen> {
  bool _busy = false;
  DateTime? _acknowledgedNow;

  Future<void> _acknowledge() async {
    setState(() => _busy = true);
    final Result<void> result = await ref
        .read(announcementsRepositoryProvider)
        .acknowledge(widget.announcementId);
    if (!mounted) return;
    setState(() => _busy = false);
    result.fold(
      onSuccess: (_) {
        setState(() => _acknowledgedNow = DateTime.now());
        AppSnackBar.success(
          context,
          context.tr('Thank you. Your confirmation was recorded.'),
        );
      },
      onFailure: (failure) => AppSnackBar.failure(context, failure),
    );
  }

  Future<void> _open(AnnouncementFile file) async {
    final Result<Uint8List> bytes = await ref
        .read(announcementsRepositoryProvider)
        .downloadFile(file.id);
    if (!mounted) return;
    final Uint8List? data = bytes.valueOrNull;
    if (data == null) {
      AppSnackBar.failure(context, bytes.failureOrNull!);
      return;
    }
    final bool opened = await openAnnouncementFile(
      fileId: file.id,
      fileName: file.fileName,
      contentType: file.contentType,
      bytes: data,
    );
    if (!opened && mounted) {
      AppSnackBar.warning(
        context,
        context.tr('No app on this device can open this file.'),
      );
    }
  }

  @override
  Widget build(BuildContext context) => GrievanceScaffold(
    title: context.tr('Announcement'),
    body: AsyncValueView<Announcement>(
      value: ref.watch(announcementProvider(widget.announcementId)),
      onRetry: () =>
          ref.invalidate(announcementProvider(widget.announcementId)),
      data: (Announcement a) {
        final TextTheme text = Theme.of(context).textTheme;
        final TextStyle? muted = text.bodySmall?.copyWith(
          color: context.palette.textTertiary,
        );
        final DateTime? acknowledged = a.acknowledgedAt ?? _acknowledgedNow;
        final AnnouncementFile? cover = a.cover;
        final AppPalette palette = context.palette;
        final (Color ink, Color surface) = priorityColors(palette, a.priority);
        return PullToRefresh(
          onRefresh: () =>
              ref.refresh(announcementProvider(widget.announcementId).future),
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: EdgeInsets.fromLTRB(
              AppSpacing.lg,
              AppSpacing.lg,
              AppSpacing.lg,
              AppSpacing.xxxl,
            ),
            children: <Widget>[
              if (cover != null) _Cover(fileId: cover.id),
              AppCard(
                padding: EdgeInsets.all(AppSpacing.xl),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Row(
                      children: <Widget>[
                        Container(
                          height: 40.r,
                          width: 40.r,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            color: surface,
                            borderRadius: AppRadius.field,
                          ),
                          child: Icon(
                            categoryIcon(a.category),
                            color: ink,
                            size: 22.r,
                          ),
                        ),
                        Gap.wMd,
                        Expanded(
                          child: Wrap(
                            spacing: AppSpacing.sm,
                            runSpacing: AppSpacing.xs,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: <Widget>[
                              StatusChip(
                                label: context.tr(a.category),
                                tone: StatusTone.info,
                                isCompact: true,
                              ),
                              if (a.priority != 'Normal')
                                StatusChip(
                                  label: context.tr(a.priority),
                                  tone: priorityTone(a.priority),
                                  isCompact: true,
                                ),
                              if (a.isPinned)
                                Icon(
                                  Icons.push_pin_rounded,
                                  size: 16.r,
                                  color: palette.brandInk,
                                  semanticLabel: context.tr('Pinned'),
                                ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    Gap.lg,
                    Text(
                      a.title,
                      style: text.headlineSmall?.copyWith(
                        fontWeight: FontWeight.w800,
                        height: 1.25,
                      ),
                    ),
                    Gap.md,
                    Row(
                      children: <Widget>[
                        Icon(
                          Icons.schedule_rounded,
                          size: AppSizes.iconSm,
                          color: palette.textTertiary,
                        ),
                        Gap.wXs,
                        Expanded(
                          child: Text(
                            <String>[
                              DateFormatter.dateTime(a.publishedAt),
                              if (a.publishedBy != null) a.publishedBy!,
                            ].join(' · '),
                            style: muted,
                          ),
                        ),
                      ],
                    ),
                    if (a.summary.isNotEmpty) ...<Widget>[
                      Gap.lg,
                      Container(
                        width: double.infinity,
                        padding: EdgeInsets.all(AppSpacing.md),
                        decoration: BoxDecoration(
                          color: palette.primarySurface,
                          borderRadius: AppRadius.field,
                          border: const Border(
                            left: BorderSide(
                              color: AppColors.goldDeep,
                              width: 4,
                            ),
                          ),
                        ),
                        child: Text(
                          a.summary,
                          style: text.titleSmall?.copyWith(height: 1.4),
                        ),
                      ),
                    ],
                    if (a.body.isNotEmpty) ...<Widget>[
                      Gap.lg,
                      SelectableText(
                        a.body,
                        style: text.bodyLarge?.copyWith(
                          color: palette.textSecondary,
                          height: 1.6,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              if (a.files.any((AnnouncementFile f) => !f.isCover)) ...<Widget>[
                Gap.lg,
                Padding(
                  padding: EdgeInsets.only(left: AppSpacing.xs),
                  child: Text(
                    context.tr('Attachments'),
                    style: text.titleSmall,
                  ),
                ),
                Gap.sm,
                for (final AnnouncementFile file in a.files)
                  if (!file.isCover)
                    Padding(
                      padding: EdgeInsets.only(bottom: AppSpacing.sm),
                      child: AppCard(
                        onTap: () => _open(file),
                        padding: EdgeInsets.symmetric(
                          horizontal: AppSpacing.md,
                          vertical: AppSpacing.md,
                        ),
                        child: Row(
                          children: <Widget>[
                            Container(
                              height: 40.r,
                              width: 40.r,
                              alignment: Alignment.center,
                              decoration: BoxDecoration(
                                color: file.isPicture
                                    ? palette.infoSurface
                                    : palette.dangerSurface,
                                borderRadius: AppRadius.field,
                              ),
                              child: Icon(
                                file.isPicture
                                    ? Icons.image_outlined
                                    : Icons.picture_as_pdf_outlined,
                                color: file.isPicture
                                    ? palette.info
                                    : palette.danger,
                              ),
                            ),
                            Gap.wMd,
                            Expanded(
                              child: Text(
                                file.fileName,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: text.titleSmall,
                              ),
                            ),
                            Gap.wSm,
                            Icon(
                              Icons.open_in_new_rounded,
                              size: AppSizes.iconMd,
                              color: palette.textTertiary,
                            ),
                          ],
                        ),
                      ),
                    ),
              ],
              if (a.requiresAck) ...<Widget>[
                Gap.md,
                AppCard(
                  backgroundColor: acknowledged == null
                      ? palette.primarySurface
                      : palette.successSurface,
                  borderColor: Colors.transparent,
                  showShadow: false,
                  child: acknowledged == null
                      ? Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: <Widget>[
                            Row(
                              children: <Widget>[
                                Icon(
                                  Icons.mark_email_read_outlined,
                                  color: palette.brandInk,
                                ),
                                Gap.wMd,
                                Expanded(
                                  child: Text(
                                    context.tr(
                                      'HR asks you to confirm that you have read this.',
                                    ),
                                    style: text.bodyMedium?.copyWith(
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            Gap.md,
                            FilledButton(
                              onPressed: _busy ? null : _acknowledge,
                              child: Text(context.tr('I have read it')),
                            ),
                          ],
                        )
                      : Row(
                          children: <Widget>[
                            Icon(
                              Icons.task_alt_rounded,
                              color: palette.success,
                            ),
                            Gap.wMd,
                            Expanded(
                              child: Text(
                                context.tr('You confirmed it on {0}.', <Object>[
                                  DateFormatter.dateTime(acknowledged),
                                ]),
                                style: text.bodyMedium?.copyWith(
                                  color: palette.success,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                          ],
                        ),
                ),
              ],
            ],
          ),
        );
      },
    ),
  );
}

/// The cover picture, fetched with the session like any file.
class _Cover extends ConsumerWidget {
  const _Cover({required this.fileId});

  final int fileId;

  @override
  Widget build(BuildContext context, WidgetRef ref) =>
      switch (ref.watch(announcementFileProvider(fileId))) {
        AsyncData<Uint8List>(:final Uint8List value) => Padding(
          padding: EdgeInsets.only(bottom: AppSpacing.md),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(16),
            child: Image.memory(
              value,
              height: 200,
              fit: BoxFit.cover,
              excludeFromSemantics: true,
              errorBuilder: (_, _, _) => const SizedBox.shrink(),
            ),
          ),
        ),
        _ => const SizedBox.shrink(),
      };
}
