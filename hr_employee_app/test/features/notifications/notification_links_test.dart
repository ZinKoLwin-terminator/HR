import 'package:flutter_test/flutter_test.dart';
import 'package:hr_employee_app/app/router/route_names.dart';
import 'package:hr_employee_app/features/notifications/domain/entities/app_notification.dart';
import 'package:hr_employee_app/features/notifications/presentation/widgets/notification_links.dart';

AppNotification _withLink(String? link) => AppNotification(
  id: '1',
  title: 'Grievance GRV-2026-0001',
  body: 'Grievance GRV-2026-0001: HR replied.',
  type: NotificationType.general,
  createdAt: DateTime.utc(2026, 11, 20),
  deepLink: link,
);

void main() {
  test('opens the employee own grievance the mobile API links to', () {
    final NotificationDestination? destination = notificationDestination(
      _withLink('hrapp://grievance/12'),
    );

    expect(destination?.name, RouteNames.grievanceDetail);
    expect(destination?.params, <String, String>{
      RouteParams.grievanceId: '12',
    });
  });

  test('offers nothing for a grievance id that is not a number', () {
    expect(notificationDestination(_withLink('hrapp://grievance/abc')), isNull);
  });

  test('still opens leave requests', () {
    expect(
      notificationDestination(_withLink('hrapp://leave/5'))?.name,
      RouteNames.leaveDetail,
    );
  });

  test('ignores links of other schemes', () {
    expect(
      notificationDestination(_withLink('https://example.test/leave/5')),
      isNull,
    );
  });
}
