import 'package:hr_employee_app/core/errors/failure.dart';
import 'package:material_ui/material_ui.dart';

/// What the user chose to do about a punch that could not be recorded.
enum PunchProblemAction { retry, appSettings, locationSettings }

/// Explains a location problem with a punch and offers what can fix it.
///
/// A dialog rather than a snack bar: the message tells the user what to do
/// (move closer, allow access), so it must not disappear while being read.
class PunchProblemDialog extends StatelessWidget {
  const PunchProblemDialog({required this.failure, super.key});

  final Failure failure;

  /// Whether [failure] is about the location. The server's refusal of a
  /// position reaches the app as a validation failure.
  static bool handles(Failure failure) =>
      failure is ValidationFailure ||
      failure is LocationFailure ||
      failure is DevicePermissionFailure;

  static Future<PunchProblemAction?> show(
    BuildContext context,
    Failure failure,
  ) => showDialog<PunchProblemAction>(
    context: context,
    builder: (_) => PunchProblemDialog(failure: failure),
  );

  @override
  Widget build(BuildContext context) {
    final (String label, PunchProblemAction action) = switch (failure) {
      DevicePermissionFailure(isPermanentlyDenied: true) => (
        'Open settings',
        PunchProblemAction.appSettings,
      ),
      LocationFailure(isServiceOff: true) => (
        'Turn on location',
        PunchProblemAction.locationSettings,
      ),
      _ => ('Try again', PunchProblemAction.retry),
    };

    return AlertDialog(
      icon: const Icon(Icons.location_off_outlined),
      title: const Text('Not recorded'),
      content: Text(failure.message),
      actions: <Widget>[
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Close'),
        ),
        FilledButton(
          onPressed: () => Navigator.of(context).pop(action),
          child: Text(label),
        ),
      ],
    );
  }
}
