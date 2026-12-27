import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'config/app_config.dart';
import 'config/server_settings.dart';
import 'core/api/gateway_client.dart';
import 'features/preferences/app_preferences.dart';
import 'features/session/session_app.dart';
import 'features/session/session_controller.dart';
import 'features/session/session_store.dart';
import 'features/workspace/workspace_store.dart';
import 'features/workspace/upload_picker.dart';
import 'ui/theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final preferences = AppPreferences(SecurePreferencesStore());
  await preferences.load();
  const storage = FlutterSecureStorage(
    aOptions: AndroidOptions(
      resetOnError: false,
      storageNamespace: 'pbl6_session_v1',
    ),
  );
  const key = 'servio.gateway.origin.v1';
  AppConfig? current;
  try {
    final saved = await storage.read(key: key);
    current = saved == null
        ? AppConfig.environment(release: !kDebugMode)
        : AppConfig(saved, release: !kDebugMode);
  } catch (_) {
    // A release APK without a built-in endpoint can be configured on first use.
  }

  Future<void> start(AppConfig config, {bool switching = false}) async {
    final origin = config.baseUrl.origin;
    final store = SecureSessionStore(scope: origin);
    final uploads = UploadRuntime(origin);
    await uploads.recover();
    if (switching) {
      final old = current?.baseUrl.origin;
      if (old != null && old != origin) {
        await SecureSessionStore(scope: old).clear();
      }
      // A previously used destination must never silently restore an account.
      await store.clear();
      await storage.write(key: key, value: origin);
    }
    current = config;
    runApp(
      TechnicianApp(
        key: UniqueKey(),
        serverOrigin: origin,
        saveServer: (next) => start(next, switching: true),
        session: SessionController(GatewayClient(config), store),
        disposeSession: true,
        preferences: preferences,
        uploads: uploads,
        workspaceStore: (user) => SecureWorkspaceStore(
          origin: origin,
          tenantId: user.tenantId,
          userId: user.id,
        ),
      ),
    );
  }

  final initial = current;
  if (initial != null) {
    await start(initial);
  } else {
    runApp(
      MaterialApp(
        debugShowCheckedModeBanner: false,
        theme: technicianTheme(),
        darkTheme: technicianTheme(brightness: Brightness.dark),
        themeMode: preferences.themeMode,
        home: ServerSettings(save: (next) => start(next, switching: true)),
      ),
    );
  }
}
