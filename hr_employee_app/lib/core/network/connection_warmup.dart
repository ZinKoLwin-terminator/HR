import 'package:dio/dio.dart';
import 'package:hr_employee_app/core/network/api_endpoints.dart';
import 'package:hr_employee_app/core/network/api_interceptor.dart';

/// Opens the connection to the server while the splash plays.
///
/// The first request of a launch pays for DNS, the TCP and TLS handshakes and,
/// when the server has been idle, for its own cold start. Doing that on a
/// throwaway call means the screens that follow reuse an open connection
/// instead of waiting on it behind a spinner.
///
/// Best effort: any outcome, including a timeout or a server that does not
/// know the route yet, is ignored. It carries no token, so it can neither
/// trigger a refresh nor sign anyone out.
abstract final class ConnectionWarmup {
  static const Duration _patience = Duration(seconds: 10);

  /// Fire and forget; never throws.
  static Future<void> run(Dio dio) async {
    try {
      await dio.get<void>(
        ApiEndpoints.ping,
        options: Options(
          extra: <String, dynamic>{AuthInterceptor.skipAuthFlag: true},
          connectTimeout: _patience,
          receiveTimeout: _patience,
          // Any answer means the connection is open, whatever the status.
          validateStatus: (int? status) => true,
        ),
      );
    } on Object {
      // Ignored by design.
    }
  }
}
