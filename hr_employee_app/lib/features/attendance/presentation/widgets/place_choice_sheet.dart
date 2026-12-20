import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/errors/result.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/features/attendance/domain/entities/attendance_location_rules.dart';
import 'package:hr_employee_app/features/attendance/presentation/providers/attendance_providers.dart';
import 'package:material_ui/material_ui.dart';

/// What the employee decided before a check-in.
///
/// `proceed` is false when they closed the box: nothing is then recorded.
/// `place` is null when there was nothing to choose between.
typedef PlaceChoice = ({bool proceed, AttendancePlace? place});

/// Asks where a check-in is made, when the server allows more than the own
/// branch today (a check-in permission for another branch or any place).
///
/// Asked at the moment of the check-in, from a fresh answer of the server: the
/// list depends on today's date, so a list kept from yesterday must not be used.
/// The app only offers what the server listed. The server still judges the
/// choice and the position.
abstract final class PlaceChoiceSheet {
  static const PlaceChoice _noChoice = (proceed: true, place: null);

  static Future<PlaceChoice> ask(BuildContext context, WidgetRef ref) async {
    final Result<AttendanceLocationRules> answer = await ref
        .read(attendanceRepositoryProvider)
        .getLocationRules();
    final AttendanceLocationRules? rules = answer.valueOrNull;

    // No answer, or nothing to choose between: the usual check-in, and the
    // server decides as it always did.
    if (rules == null || !rules.needsPlaceChoice || !context.mounted) {
      return _noChoice;
    }

    final AttendancePlace? chosen = await showModalBottomSheet<AttendancePlace>(
      context: context,
      showDragHandle: true,
      backgroundColor: context.palette.surface,
      builder: (BuildContext sheetContext) =>
          _PlaceChoiceBody(places: rules.places),
    );
    return (proceed: chosen != null, place: chosen);
  }
}

class _PlaceChoiceBody extends StatelessWidget {
  const _PlaceChoiceBody({required this.places});

  final List<AttendancePlace> places;

  @override
  Widget build(BuildContext context) {
    final TextTheme text = Theme.of(context).textTheme;

    return SafeArea(
      child: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(
          AppSpacing.lg,
          0,
          AppSpacing.lg,
          AppSpacing.lg,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              context.tr('Where are you checking in?'),
              style: text.titleMedium,
            ),
            SizedBox(height: AppSpacing.xs),
            Text(
              context.tr('You are allowed to check in at these places today.'),
              style: text.bodySmall,
            ),
            SizedBox(height: AppSpacing.md),
            for (int index = 0; index < places.length; index++)
              ListTile(
                key: ValueKey<String>('place-$index'),
                leading: Icon(
                  places[index].isAnyPlace
                      ? Icons.public
                      : index == 0
                      ? Icons.business_outlined
                      : Icons.store_mall_directory_outlined,
                ),
                title: Text(
                  places[index].isAnyPlace
                      ? context.tr('Any place')
                      : places[index].name,
                ),
                subtitle: index == 0 && !places[index].isAnyPlace
                    ? Text(context.tr('Your branch'))
                    : null,
                onTap: () => Navigator.of(context).pop(places[index]),
              ),
          ],
        ),
      ),
    );
  }
}
