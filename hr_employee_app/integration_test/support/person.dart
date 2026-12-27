import 'e2e_app.dart';

/// One of the two people, and the session they left on the phone.
class Person {
  String? code;
  E2eApp? _app;
  Map<String, String> _session = const <String, String>{};
  static E2eApp? _phone;

  Future<void> leavePhone(E2eApp app) async {
    _phone = app;
    _app = app;
    _session = await app.readSession();
  }

  /// The login screen, for somebody who has not signed in yet.
  Future<void> takePhone() async => (_app ?? _phone!).writeSession(_session);
}
