import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/services.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pbl6_technician/features/workspace/onsite_screen.dart';
import 'package:pbl6_technician/features/workspace/work_order_workflow.dart';
import 'package:pbl6_technician/features/workspace/workspace_repository.dart';
import 'package:pbl6_technician/ui/theme.dart';

import 'support/workflow_server.dart' show workflowUser;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const fontPath = String.fromEnvironment('VISIT_FONT');
  if (fontPath.isNotEmpty) {
    setUpAll(() async {
      const icons = String.fromEnvironment('VISIT_ICONS');
      if (icons.isNotEmpty) {
        final loader = FontLoader('MaterialIcons')
          ..addFont(
            File(icons)
                .readAsBytes()
                .then((bytes) => ByteData.view(bytes.buffer)),
          );
        await loader.load();
      }
      for (final name in [
        'Roboto',
        'Ahem',
        'RobotoMedium',
        'RobotoCondensed',
      ]) {
        final loader = FontLoader(name)
          ..addFont(
            File(fontPath)
                .readAsBytes()
                .then((bytes) => ByteData.view(bytes.buffer)),
          );
        await loader.load();
      }
    });
  }
  for (final size in [const Size(360, 740), const Size(430, 900)]) {
    for (final mode in Brightness.values) {
      for (final step in ['DIAGNOSIS', 'QUOTE', 'WAITING']) {
        testWidgets('$step ${size.width} ${mode.name}', (tester) async {
          tester.view.devicePixelRatio = 1;
          tester.view.physicalSize = size;
          addTearDown(tester.view.reset);
          final repo = WorkspaceRepository(
            (_) async => {'items': []},
            workflowUser,
          );
          final flow = WorkOrderWorkflow(repo, 'order');
          flow.order = WorkOrder({
            'id': 'order',
            'workOrderNo': 'WO-2026-0012',
            'title': 'Máy bơm không hoạt động',
            'equipmentId': 'e',
            'status': 'IN_PROGRESS',
            'currentAssignment': {'id': 'aa'},
            'onsite': {
              'version': 1,
              'step': step,
              'history': [],
              'warranty': 'IN_WARRANTY',
              if (step != 'DIAGNOSIS')
                'proposal': {
                  'diagnosis': 'Vòng bi mòn, tụ điện hỏng',
                  'plan': 'Thay vòng bi và tụ điện',
                  'labor': 100000,
                  'total': 600000,
                  'lines': [
                    {
                      'partId': 'a',
                      'name': 'Vòng bi SKF',
                      'quantity': 2,
                      'unitPrice': 150000,
                    },
                    {
                      'partId': 'b',
                      'name': 'Tụ điện 220V',
                      'quantity': 1,
                      'unitPrice': 200000,
                    },
                  ],
                },
              if (step == 'WAITING')
                'ticket': {
                  'requestNo': 'PR-000345',
                  'lines': [
                    {
                      'partId': 'a',
                      'quantityRequested': '2',
                      'quantityIssued': '1',
                    },
                  ],
                },
            },
          });
          final key = GlobalKey();
          await tester.pumpWidget(
            RepaintBoundary(
              key: key,
              child: MaterialApp(
                debugShowCheckedModeBanner: false,
                theme: fontPath.isEmpty
                    ? technicianTheme(brightness: mode)
                    : technicianTheme(brightness: mode).copyWith(
                        appBarTheme: technicianTheme(brightness: mode)
                            .appBarTheme
                            .copyWith(
                              titleTextStyle: technicianTheme(brightness: mode)
                                  .appBarTheme
                                  .titleTextStyle
                                  ?.copyWith(fontFamily: 'Roboto'),
                            ),
                        filledButtonTheme: FilledButtonThemeData(
                          style: technicianTheme(brightness: mode)
                              .filledButtonTheme
                              .style
                              ?.copyWith(
                                textStyle: const WidgetStatePropertyAll(
                                  TextStyle(
                                    fontFamily: 'Roboto',
                                    fontWeight: FontWeight.w600,
                                    fontSize: 14,
                                  ),
                                ),
                              ),
                        ),
                      ),
                home: VisitScreen(flow: flow),
              ),
            ),
          );
          await tester.pumpAndSettle();
          expect(tester.takeException(), isNull);
          if (step == 'QUOTE') {
            expect(find.textContaining('600.000'), findsOneWidget);
          }
          if (step == 'WAITING') {
            expect(find.textContaining('Còn thiếu 1'), findsOneWidget);
          }
          if (const bool.fromEnvironment('VISIT_SCREENSHOTS')) {
            final boundary =
                key.currentContext!.findRenderObject()!
                    as RenderRepaintBoundary;
            await tester.runAsync(() async {
              final frame = await boundary.toImage();
              final data = await frame.toByteData(
                format: ui.ImageByteFormat.png,
              );
              await File(
                '/tmp/visit-$step-${size.width.toInt()}-${mode.name}.png',
              ).writeAsBytes(data!.buffer.asUint8List());
              frame.dispose();
            });
          }
          if (step == 'QUOTE') {
            await tester.tap(find.text('Đồng ý và ký báo giá'));
            await tester.pumpAndSettle();
            expect(find.textContaining('Cần thông tin'), findsOneWidget);
            await tester.drag(
              find.byType(ListView).first,
              const Offset(0, -650),
            );
            await tester.pumpAndSettle();
            expect(
              find.textContaining('600.000').hitTestable(),
              findsOneWidget,
            );
            expect(
              find.text('Vui lòng nhập họ tên người đại diện'),
              findsOneWidget,
            );
          }
          flow.dispose();
        });
      }
    }
  }
}
