import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:pbl6_technician/config/server_settings.dart';
import 'package:pbl6_technician/features/session/session_app.dart';

import 'support/session_fixture.dart';

void main() {
  const origin = 'https://servio-check.trycloudflare.com';
  test(
    'server QR accepts only a gateway origin and requires TLS in release',
    () {
      expect(parseServer(' $origin/ ', release: true).baseUrl.origin, origin);
      for (final raw in [
        'http://localhost:3000',
        'https://name:pass@host',
        '$origin/portal/qr/code',
        '$origin?token=x',
        '$origin#id',
        'https://bad host',
        'https://host:70000',
        'javascript:alert(1)',
      ]) {
        expect(() => parseServer(raw, release: true), throwsFormatException);
      }
      expect(
        parseServer('http://10.0.2.2:3000', release: false).baseUrl.port,
        3000,
      );
    },
  );

  test('check is unauthenticated, rejects redirects, HTML and degraded services', () async {
    final config = parseServer(origin);
    for (final status in [200, 302, 503]) {
      final client = MockClient((r) async {
        expect(r.url.toString(), '$origin/health');
        expect(r.followRedirects, isFalse);
        expect(r.headers.containsKey('authorization'), isFalse);
        return http.Response(
          '{"status":"ok","services":{"identity":"up","service-request":"up"}}',
          status,
        );
      });
      expect(await checkGateway(config, client: client), status == 200);
    }
    expect(
      await checkGateway(
        config,
        client: MockClient((_) async => http.Response('<html>', 200)),
      ),
      isFalse,
    );
  });

  testWidgets('gear opens settings from login and cancel returns to login', (
    tester,
  ) async {
    final f = SessionFixture();
    addTearDown(f.dispose);
    await tester.pumpWidget(
      TechnicianApp(
        session: f.controller,
        serverOrigin: origin,
        saveServer: (_) async {},
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Cấu hình máy chủ'));
    await tester.pumpAndSettle();
    expect(find.text('Quét mã QR máy chủ'), findsOneWidget);
    expect(find.text(origin), findsOneWidget);
    await tester.tap(find.byType(BackButton));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('login')), findsOneWidget);
  });

  testWidgets('only a verified and confirmed address is saved', (tester) async {
    String? saved;
    await tester.pumpWidget(
      MaterialApp(
        home: ServerSettings(
          probe: (config) async => config.baseUrl.origin == origin,
          save: (config) async {
            saved = config.baseUrl.origin;
          },
        ),
      ),
    );
    Future<void> check(String url) async {
      await tester.enterText(find.byType(TextField), url);
      await tester.tap(find.text('Kiểm tra kết nối'));
      await tester.pumpAndSettle();
    }

    await check('https://other.example');
    expect(find.text('Lưu và đăng nhập'), findsNothing);
    await check(origin);
    await tester.enterText(find.byType(TextField), 'https://different.example');
    await tester.pumpAndSettle();
    expect(find.text('Lưu và đăng nhập'), findsNothing);
    await check(origin);
    await tester.tap(find.text('Lưu và đăng nhập'));
    await tester.pumpAndSettle();
    expect(saved, isNull);
    await tester.tap(find.text('Xác nhận'));
    await tester.pump();
    expect(saved, origin);
  });
}
