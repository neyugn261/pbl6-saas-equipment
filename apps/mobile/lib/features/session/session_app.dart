import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';

import '../../ui/theme.dart';
import '../../config/server_settings.dart';
import '../preferences/app_preferences.dart';
import '../workspace/live_workspace.dart';
import '../workspace/workspace_store.dart';
import '../workspace/upload_picker.dart';
import 'session_models.dart';
import 'session_controller.dart';

class TechnicianApp extends StatefulWidget {
  const TechnicianApp({
    super.key,
    required this.session,
    this.disposeSession = false,
    this.serverOrigin,
    this.saveServer,
    this.workspaceStore,
    this.uploads,
    this.preferences,
  });
  final SessionController session;
  final bool disposeSession;
  final String? serverOrigin;
  final SaveServer? saveServer;
  final WorkspaceStore Function(SessionUser user)? workspaceStore;
  final UploadRuntime? uploads;
  final AppPreferences? preferences;

  @override
  State<TechnicianApp> createState() => _TechnicianAppState();
}

class _TechnicianAppState extends State<TechnicianApp>
    with WidgetsBindingObserver {
  late final AppPreferences preferences =
      widget.preferences ?? AppPreferences(MemoryPreferencesStore());
  final _workspaceNavigator = GlobalKey<NavigatorState>();
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(widget.session.restore());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      unawaited(widget.session.revalidate());
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    if (widget.preferences == null) preferences.dispose();
    if (widget.disposeSession) widget.session.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: preferences,
    builder: (context, _) => MaterialApp(
      title: 'Servio',
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      supportedLocales: const [Locale('vi')],
      locale: const Locale('vi'),
      debugShowCheckedModeBanner: false,
      theme: technicianTheme(),
      darkTheme: technicianTheme(brightness: Brightness.dark),
      themeMode: preferences.themeMode,
      home: AnimatedBuilder(
        animation: widget.session,
        builder: (context, _) => switch (widget.session.phase) {
          SessionPhase.loading => const Scaffold(
            body: Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  CircularProgressIndicator(),
                  SizedBox(height: 16),
                  Text('Đang kiểm tra phiên…'),
                ],
              ),
            ),
          ),
          SessionPhase.signedOut => _LoginPage(
            session: widget.session,
            origin: widget.serverOrigin,
            save: widget.saveServer,
          ),
          SessionPhase.authenticated => _workspace(),
          SessionPhase.unavailable => _RecoveryPage(session: widget.session),
        },
      ),
    ),
  );

  Widget _workspace() => NavigatorPopHandler<Object?>(
    // Respect the child route's PopScope (dirty report / in-flight command).
    // Calling pop() here forces a pop and bypasses that route's disposition.
    onPopWithResult: (_) {
      final navigator = _workspaceNavigator.currentState;
      if (navigator != null) unawaited(navigator.maybePop());
    },
    child: Navigator(
      key: _workspaceNavigator,
      onGenerateRoute: (_) => MaterialPageRoute<void>(
        builder: (_) => AnimatedBuilder(
          animation: widget.session,
          builder: (context, _) {
            final user = widget.session.user;
            if (user == null) return const SizedBox.shrink();
            return LiveWorkspace(
              key: ValueKey(
                '${user.tenantId}/${user.id}/${user.roles.join(',')}',
              ),
              session: widget.session,
              preferences: preferences,
              store: widget.workspaceStore?.call(user),
              uploads: widget.uploads?.forUser(user),
            );
          },
        ),
      ),
    ),
  );
}

class _LoginPage extends StatefulWidget {
  const _LoginPage({required this.session, this.origin, this.save});
  final SaveServer? save;
  final String? origin;
  final SessionController session;
  @override
  State<_LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends State<_LoginPage> {
  final _form = GlobalKey<FormState>();
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _obscure = true;

  Future<void> _submit() async {
    if (widget.session.busy || !_form.currentState!.validate()) return;
    FocusScope.of(context).unfocus();
    await widget.session.login(email: _email.text, password: _password.text);
    if (mounted && widget.session.phase == SessionPhase.authenticated) {
      _password.clear();
    }
  }

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    extendBodyBehindAppBar: true,
    appBar: widget.save == null
        ? null
        : AppBar(
            backgroundColor: Colors.transparent,
            actions: [
              Padding(
                padding: const EdgeInsets.only(right: 12),
                child: IconButton.filledTonal(
                  tooltip: 'Cấu hình máy chủ',
                  icon: const Icon(Icons.settings_rounded),
                  onPressed: widget.session.busy
                      ? null
                      : () {
                          FocusScope.of(context).unfocus();
                          Navigator.push<void>(
                            context,
                            MaterialPageRoute(
                              builder: (_) => ServerSettings(
                                current: widget.origin,
                                save: widget.save!,
                              ),
                            ),
                          );
                        },
                ),
              ),
            ],
          ),
    body: DecoratedBox(
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [
            Theme.of(context).colorScheme.primary.withValues(alpha: .13),
            Colors.transparent,
            Theme.of(context).colorScheme.secondary.withValues(alpha: .07),
          ],
        ),
      ),
      child: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 440),
              child: Material(
                color: Theme.of(context).colorScheme.surface,
                elevation: 12,
                shadowColor: Colors.black12,
                borderRadius: BorderRadius.circular(28),
                child: Padding(
                  padding: const EdgeInsets.all(22),
                  child: AutofillGroup(
                    child: Form(
                      key: _form,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Row(
                            children: [
                              Container(
                                width: 48,
                                height: 48,
                                decoration: BoxDecoration(
                                  gradient: const LinearGradient(
                                    colors: [
                                      AppColors.violet,
                                      Color(0xff387abb),
                                    ],
                                  ),
                                  borderRadius: BorderRadius.circular(15),
                                ),
                                child: const Icon(
                                  Icons.handyman_rounded,
                                  color: Colors.white,
                                ),
                              ),
                              const SizedBox(width: 12),
                              Flexible(
                                child: FittedBox(
                                  fit: BoxFit.scaleDown,
                                  child: Text(
                                    'Servio',
                                    style: Theme.of(context)
                                        .textTheme
                                        .headlineLarge,
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 26),
                          Text(
                            'Chào bạn!',
                            style: Theme.of(context).textTheme.headlineMedium,
                          ),
                          const SizedBox(height: 6),
                          const Text(
                            'Đăng nhập bằng tài khoản kỹ thuật viên để xem công việc được giao.',
                          ),
                          const SizedBox(height: 24),
                          if (widget.origin != null) ...[
                            Text(
                              Uri.parse(widget.origin!).authority,
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                            const SizedBox(height: 12),
                          ],
                          if (widget.session.message != null) ...[
                            _Notice(widget.session.message!),
                            const SizedBox(height: 16),
                          ],
                          TextFormField(
                            key: const Key('email'),
                            controller: _email,
                            enabled: !widget.session.busy,
                            decoration: const InputDecoration(
                              prefixIcon: Icon(Icons.mail_outline),
                              labelText: 'Email',
                            ),
                            keyboardType: TextInputType.emailAddress,
                            autofillHints: const [AutofillHints.username],
                            textInputAction: TextInputAction.next,
                            autocorrect: false,
                            textCapitalization: TextCapitalization.none,
                            validator: (v) =>
                                v == null ||
                                    v.trim().length > 255 ||
                                    !RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$')
                                        .hasMatch(v.trim())
                                ? 'Nhập email hợp lệ.'
                                : null,
                          ),
                          const SizedBox(height: 16),
                          TextFormField(
                            key: const Key('password'),
                            controller: _password,
                            enabled: !widget.session.busy,
                            obscureText: _obscure,
                            enableSuggestions: false,
                            autocorrect: false,
                            autofillHints: const [AutofillHints.password],
                            textInputAction: TextInputAction.done,
                            onFieldSubmitted: (_) => unawaited(_submit()),
                            decoration: InputDecoration(
                              prefixIcon: Icon(Icons.lock_outline),
                              labelText: 'Mật khẩu',
                              suffixIcon: IconButton(
                                onPressed: widget.session.busy
                                    ? null
                                    : () =>
                                          setState(() => _obscure = !_obscure),
                                tooltip: _obscure
                                    ? 'Hiện mật khẩu'
                                    : 'Ẩn mật khẩu',
                                icon: Icon(
                                  _obscure
                                      ? Icons.visibility_outlined
                                      : Icons.visibility_off_outlined,
                                ),
                              ),
                            ),
                            validator: (v) =>
                                v == null || v.isEmpty || v.length > 128
                                ? 'Nhập mật khẩu (tối đa 128 ký tự).'
                                : null,
                          ),
                          const SizedBox(height: 24),
                          FilledButton(
                            key: const Key('login'),
                            onPressed: widget.session.busy ? null : _submit,
                            child: Padding(
                              padding: const EdgeInsets.all(12),
                              child: Text(
                                widget.session.busy
                                    ? 'Đang đăng nhập…'
                                    : 'Đăng nhập',
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}

class _RecoveryPage extends StatelessWidget {
  const _RecoveryPage({required this.session});
  final SessionController session;
  @override
  Widget build(BuildContext context) => Scaffold(
    body: SafeArea(
      child: Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.cloud_off_outlined, size: 48),
              const SizedBox(height: 16),
              Text(
                session.message ?? 'Chưa kiểm tra được phiên.',
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 24),
              FilledButton(
                onPressed: session.busy ? null : session.restore,
                child: const Text('Thử lại'),
              ),
              TextButton(
                onPressed: session.busy ? null : session.logout,
                child: const Text('Xóa phiên trên máy'),
              ),
            ],
          ),
        ),
      ),
    ),
  );
}

class _Notice extends StatelessWidget {
  const _Notice(this.text);
  final String text;
  @override
  Widget build(BuildContext context) => Semantics(
    liveRegion: true,
    child: Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Text(text),
    ),
  );
}
