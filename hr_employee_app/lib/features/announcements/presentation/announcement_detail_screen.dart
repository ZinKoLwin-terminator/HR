import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/utils/date_formatter.dart';
import 'package:hr_employee_app/core/widgets/app_card.dart';
import 'package:hr_employee_app/core/widgets/app_snackbar.dart';
import 'package:hr_employee_app/core/widgets/async_value_view.dart';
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
          color: context.palette.textSecondary,
        );
        final DateTime? acknowledged = a.acknowledgedAt ?? _acknowledgedNow;
        final AnnouncementFile? cover = a.cover;
        return ListView(
          padding: EdgeInsets.all(AppSpacing.lg),
          children: <Widget>[
            if (cover != null) _Cover(fileId: cover.id),
            AppCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Wrap(
                    spacing: 8,
                    runSpacing: 4,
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
                    ],
                  ),
                  Gap.sm,
                  Text(a.title, style: text.titleLarge),
                  Gap.xs,
                  Text(
                    <String>[
                      DateFormatter.dateTime(a.publishedAt),
                      if (a.publishedBy != null) a.publishedBy!,
                    ].join(' · '),
                    style: muted,
                  ),
                  Gap.md,
                  Text(a.summary, style: text.titleSmall),
                  Gap.sm,
                  SelectableText(a.body, style: text.bodyMedium),
                  for (final AnnouncementFile file in a.files)
                    if (!file.isCover)
                      ListTile(
                        contentPadding: EdgeInsets.zero,
                        leading: Icon(
                          file.isPicture
                              ? Icons.image_outlined
                              : Icons.picture_as_pdf_outlined,
                        ),
                        title: Text(file.fileName),
                        trailing: const Icon(Icons.open_in_new_rounded),
                        onTap: () => _open(file),
                      ),
                ],
              ),
            ),
            if (a.requiresAck) ...<Widget>[
              Gap.md,
              AppCard(
                child: acknowledged == null
                    ? Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: <Widget>[
                          Text(
                            context.tr(
                              'HR asks you to confirm that you have read this.',
                            ),
                          ),
                          Gap.sm,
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
                            color: context.palette.success,
                          ),
                          Gap.wSm,
                          Expanded(
                            child: Text(
                              context.tr('You confirmed it on {0}.', <Object>[
                                DateFormatter.dateTime(acknowledged),
                              ]),
                            ),
                          ),
                        ],
                      ),
              ),
            ],
          ],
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
