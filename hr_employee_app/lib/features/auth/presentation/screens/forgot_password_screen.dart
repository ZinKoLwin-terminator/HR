import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hr_employee_app/app/theme/app_spacing.dart';
import 'package:hr_employee_app/app/theme/app_theme.dart';
import 'package:hr_employee_app/core/l10n/app_language.dart';
import 'package:hr_employee_app/core/validators/validators.dart';
import 'package:hr_employee_app/core/widgets/app_button.dart';
import 'package:hr_employee_app/core/widgets/app_snackbar.dart';
import 'package:hr_employee_app/core/widgets/app_text_field.dart';
import 'package:hr_employee_app/features/auth/presentation/providers/password_controllers.dart';
import 'package:hr_employee_app/features/auth/presentation/widgets/auth_scaffold.dart';
import 'package:hr_employee_app/shared/models/submission_state.dart';
import 'package:material_ui/material_ui.dart';

/// Asks an administrator to set a new password.
///
/// The person types their employee ID or phone number; no email is sent. On
/// success the screen switches to a confirmation panel rather than popping, so
/// the instructions stay readable. The heading changes with it, so the whole
/// screen reflects which step the user is on.
class ForgotPasswordScreen extends ConsumerStatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  ConsumerState<ForgotPasswordScreen> createState() =>
      _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends ConsumerState<ForgotPasswordScreen> {
  final GlobalKey<FormState> _formKey = GlobalKey<FormState>();
  final TextEditingController _identifierController = TextEditingController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        ref.read(forgotPasswordControllerProvider.notifier).reset();
      }
    });
  }

  @override
  void dispose() {
    _identifierController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    FocusScope.of(context).unfocus();
    if (!(_formKey.currentState?.validate() ?? false)) {
      return;
    }

    await ref
        .read(forgotPasswordControllerProvider.notifier)
        .submit(_identifierController.text);

    if (!mounted) {
      return;
    }
    final SubmissionState state = ref.read(forgotPasswordControllerProvider);
    if (state.failureOrNull != null) {
      AppSnackBar.error(context, context.tr(state.failureOrNull!.message));
    }
  }

  @override
  Widget build(BuildContext context) {
    final SubmissionState submission = ref.watch(
      forgotPasswordControllerProvider,
    );
    String? inLanguage(String? message) =>
        message == null ? null : context.tr(message);

    if (submission.isSuccess) {
      return AuthScaffold(
        title: context.tr('Request sent'),
        // Worded so it is true whether or not the details match an account —
        // the API deliberately does not reveal which, and neither does this
        // screen.
        subtitle: context.tr(
          'An administrator will set a new password for you and give it to '
          'you. Use it to sign in, then change it from your profile.',
        ),
        footer: const AuthSupportFooter(),
        child: const _SentConfirmation(),
      );
    }

    return AuthScaffold(
      title: context.tr('Forgot your password?'),
      subtitle: context.tr(
        'Enter your employee ID or the phone number on your HR record. An '
        'administrator will set a new password for you.',
      ),
      footer: const AuthSupportFooter(),
      child: Form(
        key: _formKey,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            AppTextField(
              label: context.tr('Employee ID or phone number'),
              controller: _identifierController,
              hint: context.tr('e.g. YN0001 or 09xxxxxxxxx'),
              isRequired: true,
              prefixIcon: Icons.badge_outlined,
              keyboardType: TextInputType.text,
              textInputAction: TextInputAction.done,
              isEnabled: !submission.isSubmitting,
              validator: (String? value) => inLanguage(
                Validators.required(
                  value,
                  field: 'Employee ID or phone number',
                ),
              ),
              errorText: inLanguage(submission.errorFor('identifier')),
              onFieldSubmitted: (_) => _submit(),
            ),
            Gap.xl,
            AuthPrimaryButton(
              label: context.tr('Request password reset'),
              loadingLabel: context.tr('Sending…'),
              isSubmitting: submission.isSubmitting,
              onPressed: _submit,
            ),

            if (submission.failureOrNull != null) ...<Widget>[
              Gap.lg,
              AuthInlineFailure(failure: submission.failureOrNull!),
            ],
          ],
        ),
      ),
    );
  }
}

/// The card shown once the request has been accepted.
///
/// It carries no copy of its own: the heading above it already says what
/// happened, so repeating it here would just be the same sentence twice.
class _SentConfirmation extends StatelessWidget {
  const _SentConfirmation();

  @override
  Widget build(BuildContext context) {
    final AppPalette palette = context.palette;
    final TextTheme textStyles = Theme.of(context).textTheme;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Center(
          child: Container(
            padding: EdgeInsets.all(AppSpacing.lg),
            decoration: BoxDecoration(
              color: palette.successSurface,
              shape: BoxShape.circle,
            ),
            child: Icon(
              Icons.task_alt_rounded,
              size: 40,
              color: palette.success,
            ),
          ),
        ),
        Gap.lg,
        Text(
          context.tr(
            'Not sure when it will be ready? Ask your HR administrator.',
          ),
          style: textStyles.bodyMedium,
          textAlign: TextAlign.center,
        ),
        Gap.xl,
        AppButton.secondary(
          label: context.tr('Back to sign in'),
          onPressed: () => Navigator.of(context).pop(),
        ),
      ],
    );
  }
}
