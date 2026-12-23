import 'dart:async';

import 'package:flutter/material.dart';

import '../../core/api/api_exception.dart';
import 'signature_pad.dart';
import 'work_order_workflow.dart';
import 'workspace_repository.dart';

const visitLabels = {
  'DIAGNOSIS': 'Ghi nhận chẩn đoán',
  'QUOTE': 'Xem báo giá và ký',
  'SUBMITTING': 'Kiểm tra phiếu linh kiện',
  'WAITING': 'Theo dõi cấp phát',
  'REORDER': 'Yêu cầu cấp phần còn thiếu',
  'REVIEW': 'Chờ quản lý xem xét',
  'READY': 'Bắt đầu sửa chữa',
  'REPAIR': 'Xem phương án sửa chữa',
  'REJECTED': 'Xem lý do từ chối',
};
const causes = {
  'MANUFACTURING_DEFECT': 'Lỗi sản xuất',
  'ACCIDENTAL_DAMAGE': 'Va đập, hư hại bất ngờ',
  'LIQUID_INGRESS': 'Chất lỏng xâm nhập',
  'MISUSE': 'Sử dụng sai cách',
  'WEAR_AND_TEAR': 'Hao mòn',
  'UNKNOWN': 'Chưa rõ nguyên nhân',
};
String vnd(Object? value) =>
    '${value.toString().replaceAllMapped(RegExp(r'(\d)(?=(\d{3})+$)'), (m) => '${m[1]}.')} ₫';

class VisitScreen extends StatefulWidget {
  const VisitScreen({super.key, required this.flow});
  final WorkOrderWorkflow flow;
  @override
  State<VisitScreen> createState() => _VisitState();
}

class _VisitState extends State<VisitScreen> {
  WorkOrderWorkflow get flow => widget.flow;
  late final WorkOrder snapshot = flow.order!;
  String? uploadedSignature;
  late final Json visit = object(snapshot.data['onsite']);
  late final String step = visit['step'];
  late final String section =
      'visit-${object(snapshot.data['currentAssignment'])['id']}-${visit['version']}';
  final diagnosis = TextEditingController(),
      plan = TextEditingController(),
      signer = TextEditingController(),
      title = TextEditingController(),
      phone = TextEditingController(),
      reason = TextEditingController();
  final signature = SignatureController();
  String? cause, decision, warehouse, error;
  bool consent = false, busy = false, loading = true, committed = false;
  List<Json> parts = [], warehouses = [];
  Timer? timer;
  @override
  void initState() {
    super.initState();
    signature.addListener(() => uploadedSignature = null);
    unawaited(restore());
  }

  Future<void> restore() async {
    try {
      final draft = await flow.repo.records.get(flow.id, section);
      if (!mounted) return;
      if (draft == null &&
          step == 'DIAGNOSIS' &&
          (visit['previous'] as List?)?.isNotEmpty == true) {
        final old = object(visit['previous'].last);
        diagnosis.text = old['diagnosis'];
        plan.text = old['plan'];
        cause = old['cause'];
        parts = [
          for (final line in rows(old['lines']))
            {
              'id': line['partId'],
              'name': line['name'],
              'price': line['unitPrice'],
              'quantity': line['quantity'],
            },
        ];
      }
      if (draft != null) {
        diagnosis.text = draft['diagnosis'];
        plan.text = draft['plan'];
        cause = draft['cause'];
        decision = draft['decision'];
        parts = rows(draft['parts']);
        warehouse = draft['warehouse'];
      }
    } catch (_) {
      error = 'Chưa đọc được nháp trên thiết bị.';
    }
    if (!mounted) return;
    setState(() => loading = false);
    if (['DIAGNOSIS', 'SUBMITTING', 'REORDER'].contains(step)) {
      try {
        final page = await flow.repo.get(
          '/api/inventory/warehouses?status=ACTIVE&branchId=${snapshot.data['branchId']}&pageSize=100',
        );
        if (mounted) {
          setState(() {
            warehouses = rows(page['items']);
            if (!warehouses.any((e) => e['id'] == warehouse)) {
              warehouse = warehouses.length == 1
                  ? warehouses.first['id']
                  : null;
            }
          });
        }
      } catch (_) {
        if (mounted) {
          setState(
            () => error =
                'Chưa tải được danh sách kho. Bạn vẫn có thể lưu chẩn đoán.',
          );
        }
      }
    }
  }

  Future<void> save() async {
    if (step != 'DIAGNOSIS') return;
    try {
      await flow.repo.records.put(flow.id, section, {
        'diagnosis': diagnosis.text,
        'plan': plan.text,
        'cause': cause,
        'decision': decision,
        'parts': parts,
        'warehouse': warehouse,
      });
    } catch (_) {
      if (mounted) {
        setState(() => error = 'Không lưu được nháp. Hãy kiểm tra bộ nhớ.');
      }
    }
  }

  void changed() {
    timer?.cancel();
    timer = Timer(const Duration(milliseconds: 300), save);
    setState(() {});
  }

  @override
  void dispose() {
    timer?.cancel();
    for (final c in [diagnosis, plan, signer, title, phone, reason]) {
      c.dispose();
    }
    signature.dispose();
    super.dispose();
  }

  Future<void> pick() async {
    final selected = await showModalBottomSheet<Json>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _PartPicker(repo: flow.repo),
    );
    if (!mounted || selected == null) return;
    final i = parts.indexWhere((p) => p['id'] == selected['id']);
    if (i >= 0) {
      parts[i]['quantity']++;
    } else {
      parts.add({
        'id': selected['id'],
        'name': selected['name'],
        'quantity': 1,
        'price': selected['standardPrice'],
      });
    }
    changed();
  }

  Future<void> send(String action) async {
    if (busy) return;
    final charge = decision == 'CHARGE';
    if (action == 'reorder' && warehouse == null) {
      setState(() => error = 'Hãy chọn kho xử lý.');
      return;
    }
    if (action == 'diagnose' &&
        (diagnosis.text.trim().isEmpty ||
            plan.text.trim().isEmpty ||
            decision == null ||
            cause == null)) {
      setState(
        () => error =
            'Hãy điền nguyên nhân, tình trạng, phương án và phạm vi bảo hành.',
      );
      return;
    }
    if (action == 'diagnose' &&
        parts.isNotEmpty &&
        decision != 'REVIEW' &&
        warehouse == null) {
      setState(() => error = 'Chọn kho xử lý trước khi tiếp tục.');
      return;
    }
    if (action == 'sign' &&
        (!consent ||
            signature.isEmpty ||
            [signer, title, phone].any((c) => c.text.trim().isEmpty))) {
      setState(
        () => error = 'Cần thông tin người đại diện, đồng thuận và chữ ký.',
      );
      return;
    }
    if (action == 'reject' && reason.text.trim().isEmpty) {
      setState(() => error = 'Nhập lý do từ chối.');
      return;
    }
    final prompt = <String, String>{
      'sign': 'Xác nhận chữ ký và khóa báo giá?',
      'reject': 'Ghi nhận từ chối báo giá?',
      'revise': 'Lưu phiên bản cũ và lập lại phương án?',
      'diagnose': charge
          ? 'Lập báo giá cho khách xem?'
          : decision == 'REVIEW'
          ? 'Gửi quản lý xem xét?'
          : 'Xác nhận bảo hành và gửi yêu cầu nếu cần linh kiện?',
    };
    if (prompt.containsKey(action)) {
      final yes = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(prompt[action]!),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Quay lại'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Xác nhận'),
            ),
          ],
        ),
      );
      if (yes != true || !mounted) return;
    }
    setState(() {
      busy = true;
      error = null;
    });
    timer?.cancel();
    try {
      if (flow.order == null) {
        await flow.load();
        if (flow.order == null) throw const ApiException('NETWORK_ERROR');
      }
      if (flow.order?.data['onsite']?['version'] != visit['version'] ||
          flow.order?.data['currentAssignment']?['id'] !=
              snapshot.data['currentAssignment']?['id']) {
        if (mounted) Navigator.pop(context);
        return;
      }
      final body = <String, dynamic>{
        'action': action,
        'version': visit['version'],
        if (warehouse != null) 'warehouseId': warehouse,
      };
      if (action == 'diagnose') {
        await save();
        body.addAll({
          'diagnosis': diagnosis.text.trim(),
          'plan': plan.text.trim(),
          'decision': decision,
          'cause': cause,
          'parts': decision == 'REVIEW'
              ? []
              : [
                  for (final p in parts)
                    {'partId': p['id'], 'quantity': p['quantity']},
                ],
        });
      }
      if (action == 'reject') body['reason'] = reason.text.trim();
      if (action == 'sign') {
        if (uploadedSignature == null) {
          final client = flow.repo.attachments;
          final png = await signature.toPngBytes();
          if (client == null || png == null) {
            throw const ApiException('SIGNATURE_INVALID');
          }
          final attempt = client.create(
            workOrderId: flow.id,
            report: false,
            fileName:
                'signature-quote-${DateTime.now().millisecondsSinceEpoch}.png',
            mimeType: 'image/png',
            bytes: png,
            authorityId: object(snapshot.data['currentAssignment'])['id'],
            uploadedBy: flow.repo.user.id,
          );
          final file = await client.upload(attempt);
          uploadedSignature = file['id'] as String?;
        }
        body.addAll({
          'signatureId': uploadedSignature,
          'consent': true,
          'signer': signer.text.trim(),
          'title': title.text.trim(),
          'phone': phone.text.trim(),
        });
      }
      await flow.repo.post(flow.id, 'onsite', body);
      committed = true;
      await flow.repo.records.put(flow.id, section, null);
      await flow.load();
      if (mounted) Navigator.pop(context);
    } catch (e) {
      await flow.load();
      if (!mounted) return;
      final updated = flow.order?.data['onsite'];
      if (flow.order != null && updated == null) {
        Navigator.pop(context);
        return;
      }
      if (updated is Map && updated['version'] != visit['version']) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
              'Hồ sơ đã cập nhật. Kiểm tra bước hiện tại trước khi tiếp tục.',
            ),
          ),
        );
        Navigator.pop(context);
        return;
      }
      setState(
        () => error = switch (e is ApiException ? e.code : '') {
          'PRICE_CHANGED' => 'Giá đã thay đổi. Hãy lập lại báo giá.',
          'CHECK_COVERAGE' =>
            'Kiểm tra lại nguyên nhân và chính sách hoặc gửi quản lý xem xét.',
          'PART_UNAVAILABLE' => 'Linh kiện đã ngừng sử dụng hoặc chưa có giá.',
          _ =>
            e is ApiException
                ? e.userMessage
                : 'Chưa xác nhận được kết quả. Vui lòng tải lại công việc.',
        },
      );
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Widget field(String label, TextEditingController c, {int lines = 1}) =>
      TextField(
        controller: c,
        minLines: lines,
        maxLines: lines,
        maxLength: lines > 1 ? 2000 : 150,
        onChanged: (_) => changed(),
        decoration: InputDecoration(
          labelText: label,
          border: const OutlineInputBorder(),
          counterText: '',
        ),
      );
  Widget select(
    String label,
    String? value,
    Map<String, String> choices,
    void Function(String?) update,
  ) => DropdownButtonFormField<String>(
    initialValue: value,
    isExpanded: true,
    decoration: InputDecoration(
      labelText: label,
      border: const OutlineInputBorder(),
    ),
    items: [
      for (final e in choices.entries)
        DropdownMenuItem(
          value: e.key,
          child: Text(e.value, overflow: TextOverflow.ellipsis),
        ),
    ],
    onChanged: (v) {
      update(v);
      changed();
    },
  );
  @override
  Widget build(BuildContext context) {
    final q = visit['proposal'] as Json?, ticket = visit['ticket'] as Json?;
    final policy = visit['policy'] as Json?;
    final theme = Theme.of(context);
    final action = const {
      'DIAGNOSIS': 'diagnose',
      'QUOTE': 'sign',
      'READY': 'start-repair',
      'SUBMITTING': 'sync',
      'WAITING': 'sync',
      'REORDER': 'reorder',
    }[step];
    final label = const {
      'DIAGNOSIS': 'Xác nhận phương án',
      'QUOTE': 'Đồng ý và ký báo giá',
      'READY': 'Bắt đầu sửa chữa',
      'SUBMITTING': 'Thử gửi phiếu',
      'WAITING': 'Cập nhật cấp phát',
      'REORDER': 'Gửi phiếu cho phần thiếu',
    }[step];
    return PopScope(
      canPop: !busy,
      onPopInvokedWithResult: (popped, _) {
        if (popped && !loading && !committed) unawaited(save());
      },
      child: Scaffold(
        resizeToAvoidBottomInset: false,
        appBar: AppBar(title: Text(visitLabels[step] ?? 'Tại hiện trường')),
        body: loading
            ? const Center(child: CircularProgressIndicator())
            : AbsorbPointer(
                absorbing: busy,
                child: ListView(
                  padding: const EdgeInsets.all(18),
                  children: [
                    Text(snapshot.number, style: theme.textTheme.labelLarge),
                    Text(snapshot.title, style: theme.textTheme.titleLarge),
                    if (step == 'DIAGNOSIS') ...[
                      Text(
                        visit['warranty'] == 'IN_WARRANTY'
                            ? 'Còn hạn · Cần đối chiếu nguyên nhân'
                            : 'Ngoài hạn hoặc không có bảo hành',
                      ),
                      if (policy?['terms'] is String) Text(policy!['terms']),
                      if (policy?['coveredCauses'] is List)
                        Text(
                          'Được bảo hành: ${(policy!['coveredCauses'] as List).map((c) => causes[c]).join(', ')}',
                        ),
                      if ((visit['history'] as List).isNotEmpty &&
                          visit['history'].last['action'] == 'review')
                        Text('Quản lý: ${visit['history'].last['reason']}'),
                      const Text(
                        'Thêm ảnh kiểm tra ở mục tệp đính kèm của công việc trước khi xác nhận.',
                      ),
                      select('Nguyên nhân', cause, causes, (v) => cause = v),
                      field('Tình trạng thực tế', diagnosis, lines: 3),
                      field('Phương án sửa chữa', plan, lines: 3),
                      select('Phạm vi bảo hành', decision, const {
                        'COVERED': 'Được bảo hành',
                        'CHARGE': 'Sửa chữa có tính phí',
                        'REVIEW': 'Cần quản lý xem xét',
                      }, (v) => decision = v),
                      if (decision != 'REVIEW') ...[
                        for (final p in parts)
                          ListTile(
                            contentPadding: EdgeInsets.zero,
                            title: Text(p['name']),
                            subtitle: Text(
                              decision == 'COVERED'
                                  ? 'Bảo hành'
                                  : vnd(
                                      num.tryParse('${p['price']}')?.toInt() ??
                                          0,
                                    ),
                            ),
                            trailing: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                IconButton(
                                  tooltip: 'Giảm số lượng',
                                  onPressed: () {
                                    if (--p['quantity'] == 0) parts.remove(p);
                                    changed();
                                  },
                                  icon: const Icon(Icons.remove_circle_outline),
                                ),
                                Text('${p['quantity']}'),
                                IconButton(
                                  tooltip: 'Tăng số lượng',
                                  onPressed: () {
                                    p['quantity']++;
                                    changed();
                                  },
                                  icon: const Icon(Icons.add_circle_outline),
                                ),
                              ],
                            ),
                          ),
                        OutlinedButton.icon(
                          onPressed: pick,
                          icon: const Icon(Icons.add),
                          label: const Text('Thêm linh kiện'),
                        ),
                        if (decision == 'CHARGE')
                          Text(
                            'Gồm 100.000 ₫ tiền công · Tạm tính ${vnd(parts.fold<int>(100000, (n, p) => n + (num.tryParse('${p['price']}')?.toInt() ?? 0) * (p['quantity'] as int)))}',
                          ),
                      ],
                    ],
                    if ((step == 'DIAGNOSIS' &&
                            parts.isNotEmpty &&
                            decision != 'REVIEW') ||
                        ['SUBMITTING', 'REORDER'].contains(step))
                      select('Kho xử lý', warehouse, {
                        for (final w in warehouses) w['id']: w['name'],
                      }, (v) => warehouse = v),
                    if (q != null) ...[
                      Text(q['diagnosis']),
                      Text(q['plan'], style: theme.textTheme.titleMedium),
                      if (step != 'REVIEW') ...[
                        for (final l in rows(q['lines']))
                          Text(
                            "${l['name']} × ${l['quantity']} · ${vnd(l['unitPrice'] * l['quantity'])}",
                          ),
                        Text('Tiền công · ${vnd(q['labor'])}'),
                        Text(
                          "Tổng cộng  ${vnd(q['total'])}",
                          style: theme.textTheme.headlineSmall,
                        ),
                      ],
                      if (q['rejected'] != null)
                        Text("Khách từ chối · ${q['rejected']}"),
                      if (q['signed'] != null)
                        const Text('Đã ký xác nhận báo giá'),
                    ],
                    if (step == 'REORDER')
                      const Text(
                        'Kho đã đóng phiếu trước khi cấp đủ. Chọn kho để xin cấp phần còn thiếu.',
                      ),
                    if (step == 'SUBMITTING')
                      const Text(
                        'Phương án đã lưu. Kho chưa xác nhận phiếu. Hãy kiểm tra kho và thử gửi lại.',
                      ),
                    if (ticket != null) ...[
                      Text(
                        "Kho phụ tùng · ${ticket['requestNo']}",
                        style: theme.textTheme.titleMedium,
                      ),
                      for (final l in rows(ticket['lines']))
                        Text(
                          "${rows(q!['lines']).firstWhere((p) => p['partId'] == l['partId'])['name']} · Đã cấp ${l['quantityIssued']}/${l['quantityRequested']} · Còn thiếu ${num.parse('${l['quantityRequested']}') - num.parse('${l['quantityIssued']}')}",
                        ),
                    ],
                    if (step == 'WAITING')
                      const Text(
                        'Kho đang xử lý. Cập nhật cấp phát sau khi nhận linh kiện.',
                      ),
                    if (step == 'QUOTE') ...[
                      field('Họ tên người đại diện', signer),
                      field('Chức vụ', title),
                      field('Điện thoại', phone),
                      CheckboxListTile(
                        contentPadding: EdgeInsets.zero,
                        value: consent,
                        onChanged: (b) => setState(() => consent = b ?? false),
                        title: const Text(
                          'Tôi có thẩm quyền và đồng ý với phương án, chi phí sửa chữa.',
                        ),
                      ),
                      SignaturePad(controller: signature, enabled: !busy),
                      TextButton(
                        onPressed: signature.clear,
                        child: const Text('Xóa chữ ký'),
                      ),
                      ExpansionTile(
                        title: const Text('Không đồng ý báo giá'),
                        children: [
                          field('Lý do từ chối', reason),
                          TextButton(
                            onPressed: () => send('reject'),
                            child: const Text('Ghi nhận từ chối'),
                          ),
                        ],
                      ),
                    ],
                    if (['QUOTE', 'REJECTED', 'READY', 'REPAIR'].contains(step))
                      TextButton(
                        onPressed: () => send('revise'),
                        child: const Text('Lập lại phương án'),
                      ),
                  ].map((w) => Padding(padding: const EdgeInsets.only(bottom: 16), child: w)).toList(),
                ),
              ),
        bottomNavigationBar: SafeArea(
          minimum: EdgeInsets.fromLTRB(
            12,
            8,
            12,
            12 + MediaQuery.viewInsetsOf(context).bottom,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (error != null)
                Text(error!, style: TextStyle(color: theme.colorScheme.error)),
              if (action != null)
                FilledButton(
                  style: FilledButton.styleFrom(
                    minimumSize: const Size(48, 52),
                  ),
                  onPressed: busy || loading ? null : () => send(action),
                  child: Text(busy ? 'Đang lưu…' : label!),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _PartPicker extends StatefulWidget {
  const _PartPicker({required this.repo});
  final WorkspaceRepository repo;
  @override
  State<_PartPicker> createState() => _PickerState();
}

class _PickerState extends State<_PartPicker> {
  late Future<Json> data = search('');
  Future<Json> search(String q) => widget.repo.get(
    '/api/inventory/parts?status=ACTIVE&pageSize=50${q.isEmpty ? '' : '&q=${Uri.encodeQueryComponent(q)}'}',
  );
  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.fromLTRB(
      16,
      16,
      16,
      MediaQuery.viewInsetsOf(context).bottom,
    ),
    child: Column(
      children: [
        TextField(
          textInputAction: TextInputAction.search,
          decoration: const InputDecoration(
            labelText: 'Tìm tên hoặc mã linh kiện',
            prefixIcon: Icon(Icons.search),
          ),
          onSubmitted: (v) => setState(() => data = search(v.trim())),
        ),
        Expanded(
          child: FutureBuilder<Json>(
            future: data,
            builder: (context, s) {
              if (s.hasError) {
                return Center(
                  child: TextButton(
                    onPressed: () => setState(() => data = search('')),
                    child: const Text('Thử tải lại'),
                  ),
                );
              }
              if (!s.hasData) {
                return const Center(child: CircularProgressIndicator());
              }
              final items = rows(s.data!['items']);
              if (items.isEmpty) {
                return const Center(child: Text('Không tìm thấy linh kiện.'));
              }
              return ListView(
                children: [
                  for (final p in items)
                    ListTile(
                      title: Text(p['name']),
                      subtitle: Text(p['sku']),
                      trailing: Text(
                        p['standardPrice'] == null
                            ? 'Chưa có giá'
                            : vnd(num.parse('${p['standardPrice']}').toInt()),
                      ),
                      onTap: () => Navigator.pop(context, p),
                    ),
                ],
              );
            },
          ),
        ),
      ],
    ),
  );
}
