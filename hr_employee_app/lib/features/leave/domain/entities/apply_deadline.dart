/// Until when a leave request may be sent, as the server works it out.
class ApplyDeadline {
  const ApplyDeadline({required this.before, required this.isTooLate});

  /// The day and time of the workplace, whatever the time zone of the phone.
  final DateTime before;

  /// By the clock of the server, which also refuses the request.
  final bool isTooLate;
}
