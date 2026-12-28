import 'dart:async';

import 'package:flutter/material.dart';

import '../../ui/components.dart';
import 'service_report_read.dart';
import 'signature_pad.dart';
import 'read_widgets.dart';
import 'command_dialog.dart';
import 'work_order_workflow.dart';
import 'workspace_repository.dart';
import '../../core/api/api_exception.dart';

class LiveReportForm extends StatefulWidget {
  const LiveReportForm({super.key, required this.workflow});
  final WorkOrderWorkflow workflow;
  @override
  State<LiveReportForm> createState() => _LiveReportFormState();
}

class _LiveReportFormState extends State<LiveReportForm>
    with WidgetsBindingObserver {
  final _form = GlobalKey<FormState>();
  final _problem = TextEditingController(),
      _cause = TextEditingController(),
      _solution = TextEditingController(),
      _summary = TextEditingController(),
      _unresolvedReason = TextEditingController(),
      _signerName = TextEditingController(),
      _signerTitle = TextEditingController(),
      _signerPhone = TextEditingController(),
      _signOffNotes = TextEditingController();
  final _signatureController = SignatureController();
  bool _showExceptions = false;
  String _signOffStatus = 'SIGNED';
  String? _signatureAttachmentId;
  Object? _assignmentId;
  Timer? _autosave;
  bool _ready = false, _discarded = false, _draftTouched = false;
  String? _draftNotice, _draftError;
  int _step = 0;
  String _result = 'RESOLVED';
  bool _observedDirty = false;
  bool _sending = false;
  bool _preview = false,
      _submitted = false,
      _allowExit = false,
      _leaving = false;
  WorkOrderWorkflow get flow => widget.workflow;
  bool get _dirty =>
      [
        _problem,
        _cause,
        _solution,
        _summary,
        _unresolvedReason,
        _signerName,
        _signerTitle,
        _signerPhone,
        _signOffNotes,
      ].any((c) => c.text.isNotEmpty) ||
      _result != 'RESOLVED' ||
      _signOffStatus != 'SIGNED' ||
      _signatureController.isNotEmpty;
  bool get _sameAssignment =>
      nested(flow.order?.data ?? {}, 'currentAssignment')['id'] ==
      _assignmentId;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    final visit = flow.order?.data['onsite'];
    if (visit is Map && visit['proposal'] is Map) {
      final proposal = visit['proposal'];
      _problem.text = proposal['diagnosis'];
      _solution.text = proposal['plan'];
      if (visit['step'] == 'REJECTED') {
        _signOffStatus = 'NOT_APPLICABLE';
        _result = 'UNRESOLVED';
        _unresolvedReason.text = proposal['rejected'];
        _solution.text = 'Khách từ chối, chưa thực hiện sửa chữa.';
      } else {
        _signOffStatus = 'SIGNED';
        _signerName.text = proposal['signed']?['signer'] ?? '';
        _signerTitle.text = proposal['signed']?['title'] ?? '';
        _signerPhone.text = proposal['signed']?['phone'] ?? '';
      }
    }
    for (final c in [
      _problem,
      _cause,
      _solution,
      _summary,
      _unresolvedReason,
      _signerName,
      _signerTitle,
      _signerPhone,
      _signOffNotes,
    ]) {
      c.addListener(_onEdit);
    }
    _signatureController.addListener(() {
      _signatureAttachmentId = null;
      _onEdit();
    });
    _assignmentId = nested(flow.order!.data, 'currentAssignment')['id'];
    unawaited(_restoreDraft());
  }

  Future<void> _restoreDraft() async {
    try {
      final draft = await flow.repo.records.get(flow.id, 'reportDraft');
      if (!mounted) return;
      if (draft != null) {
        _draftTouched = true;
        final body = object(draft['body']);
        if (draft['assignmentId'] is! String ||
            ![
              'RESOLVED',
              'PARTIALLY_RESOLVED',
              'UNRESOLVED',
            ].contains(body['result'])) {
          throw const ApiException('WORKSPACE_STORAGE_FAILED');
        }
        _assignmentId = draft['assignmentId'];
        _problem.text = (body['problemDescription'] as String?) ?? '';
        _cause.text = (body['rootCause'] as String?) ?? '';
        _solution.text = (body['solution'] as String?) ?? '';
        _summary.text = (body['customerSummary'] as String?) ?? '';
        _result = (body['result'] as String?) ?? 'RESOLVED';
        _unresolvedReason.text = (body['unresolvedReason'] as String?) ?? '';
        final signOff = body['signOff'];
        if (signOff is Map) {
          _signOffStatus = (signOff['status'] as String?) ?? 'NOT_APPLICABLE';
          _signerName.text = (signOff['signerName'] as String?) ?? '';
          _signerTitle.text = (signOff['signerTitle'] as String?) ?? '';
          _signerPhone.text = (signOff['signerPhone'] as String?) ?? '';
          _signOffNotes.text = (signOff['notes'] as String?) ?? '';
          _signatureAttachmentId = signOff['signatureAttachmentId'] as String?;
        }
        _step = (draft['step'] as int).clamp(0, 2);
        _observedDirty = _dirty;
        _draftNotice =
            'Đã khôi phục bản nháp trên máy. Chưa gửi báo cáo lên máy chủ.';
      }
      setState(() {
        _ready = true;
        _draftError = null;
      });
    } catch (_) {
      if (mounted) {
        setState(
          () =>
              _draftError = const ApiException('WORKSPACE_STORAGE_FAILED')
                  .userMessage,
        );
      }
    }
  }

  Future<void> _persistDraft() async {
    _autosave?.cancel();
    if (!_ready || _submitted || _discarded || !_draftTouched) return;
    if (!_dirty) {
      await flow.repo.records.put(flow.id, 'reportDraft', null);
      return;
    }
    final snapshot = <String, dynamic>{
      'assignmentId': _assignmentId,
      'step': _step,
      'body': {
        'problemDescription': _problem.text,
        'rootCause': _cause.text,
        'solution': _solution.text,
        'customerSummary': _summary.text,
        'result': _result,
        if (_result == 'UNRESOLVED' && _unresolvedReason.text.trim().isNotEmpty)
          'unresolvedReason': _unresolvedReason.text.trim(),
        if (_signOffStatus != 'NOT_APPLICABLE' ||
            _signerName.text.isNotEmpty ||
            _signatureAttachmentId != null ||
            _signOffNotes.text.isNotEmpty)
          'signOff': {
            'status': _signOffStatus,
            if (_signerName.text.trim().isNotEmpty)
              'signerName': _signerName.text.trim(),
            if (_signerTitle.text.trim().isNotEmpty)
              'signerTitle': _signerTitle.text.trim(),
            if (_signerPhone.text.trim().isNotEmpty)
              'signerPhone': _signerPhone.text.trim(),
            if (_signatureAttachmentId != null)
              'signatureAttachmentId': _signatureAttachmentId,
            if (_signOffNotes.text.trim().isNotEmpty)
              'notes': _signOffNotes.text.trim(),
          },
      },
    };
    await flow.repo.records.put(flow.id, 'reportDraft', snapshot);
  }

  Future<void> _saveDraft() async {
    try {
      await _persistDraft();
      if (mounted) {
        setState(() {
          _draftError = null;
          _draftNotice = 'Đã lưu nháp trên máy; chưa gửi lên máy chủ.';
        });
      }
    } catch (_) {
      if (mounted) {
        setState(
          () =>
              _draftError = const ApiException('WORKSPACE_STORAGE_FAILED')
                  .userMessage,
        );
      }
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.inactive ||
        state == AppLifecycleState.paused) {
      unawaited(_saveDraft());
    }
  }

  void _onEdit() {
    if (!_ready) return;
    _draftTouched = true;
    _autosave?.cancel();
    _autosave = Timer(
      const Duration(milliseconds: 250),
      () => unawaited(_saveDraft()),
    );
    final dirty = _dirty;
    if (mounted && dirty != _observedDirty) {
      setState(() => _observedDirty = dirty);
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _autosave?.cancel();
    // Capture the last keystroke before disposing controllers, even if the OS
    // removes the route without a user navigation callback.
    final save = _persistDraft();
    unawaited(save.catchError((Object _) {}));
    for (final c in [
      _problem,
      _cause,
      _solution,
      _summary,
      _unresolvedReason,
      _signerName,
      _signerTitle,
      _signerPhone,
      _signOffNotes,
    ]) {
      c.dispose();
    }
    _signatureController.dispose();
    super.dispose();
  }

  Json get _body => {
    'problemDescription': _problem.text.trim(),
    if (_cause.text.trim().isNotEmpty) 'rootCause': _cause.text.trim(),
    'solution': _solution.text.trim(),
    'result': _result,
    if (_result == 'UNRESOLVED' && _unresolvedReason.text.trim().isNotEmpty)
      'unresolvedReason': _unresolvedReason.text.trim(),
    'customerSummary': _summary.text.trim(),
    if (_signOffStatus != 'NOT_APPLICABLE' ||
        _signerName.text.trim().isNotEmpty ||
        _signatureAttachmentId != null ||
        _signOffNotes.text.trim().isNotEmpty)
      'signOff': {
        'status': _signOffStatus,
        if (_signerName.text.trim().isNotEmpty)
          'signerName': _signerName.text.trim(),
        if (_signerTitle.text.trim().isNotEmpty)
          'signerTitle': _signerTitle.text.trim(),
        if (_signerPhone.text.trim().isNotEmpty)
          'signerPhone': _signerPhone.text.trim(),
        if (_signOffStatus == 'SIGNED' && _signatureAttachmentId != null)
          'signatureAttachmentId': _signatureAttachmentId,
        if (_signOffNotes.text.trim().isNotEmpty)
          'notes': _signOffNotes.text.trim(),
      },
  };

  Future<void> _leave() async {
    if (_sending || flow.busy || _leaving) return;
    if (!_dirty || _submitted) {
      Navigator.pop(context, true);
      return;
    }
    _leaving = true;
    try {
      final leave = await showDialog<String>(
        context: context,
        builder: (context) => AlertDialog(
          title: const Text('Rời báo cáo đang nhập?'),
          content: Text(
            flow.uncertain
                ? 'Kết quả gửi chưa được xác định. Bản nháp và thông tin đối soát được giữ trên máy; không tự gửi lại.'
                : 'Lưu nháp trên máy để tiếp tục sau hoặc bỏ bản nháp này.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context),
              child: const Text('Tiếp tục nhập'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(context, 'save'),
              child: const Text('Rời báo cáo'),
            ),
            if (!flow.uncertain)
              TextButton(
                onPressed: () => Navigator.pop(context, 'discard'),
                child: const Text('Bỏ bản nháp'),
              ),
          ],
        ),
      );
      if (!mounted || leave == null) return;
      try {
        if (leave == 'discard') {
          _autosave?.cancel();
          await flow.repo.records.put(flow.id, 'reportDraft', null);
          _discarded = true;
        } else {
          await _persistDraft();
        }
      } catch (_) {
        if (mounted) {
          setState(
            () =>
                _draftError = const ApiException('WORKSPACE_STORAGE_FAILED')
                    .userMessage,
          );
        }
        return;
      }
      if (mounted) {
        setState(() => _allowExit = true);
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) Navigator.pop(context, false);
        });
      }
    } finally {
      _leaving = false;
    }
  }

  void _next() {
    if (!_ready) return;
    if (!_form.currentState!.validate()) return;
    if (_step == 2 && _signOffStatus == 'SIGNED') {
      if (_signerName.text.trim().isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Vui lòng nhập họ tên người ký.')),
        );
        return;
      }
      if (_signerTitle.text.trim().isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Vui lòng nhập chức danh / vai trò người ký.'),
          ),
        );
        return;
      }
      if (_signatureController.isEmpty && _signatureAttachmentId == null) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Vui lòng yêu cầu khách hàng ký nhận vào ô chữ ký.'),
          ),
        );
        return;
      }
    }
    setState(() {
      if (_step < 2) {
        _step++;
      } else {
        _preview = true;
      }
    });
    unawaited(_saveDraft());
  }

  Future<void> _submit() async {
    if (_sending || !_ready || !_sameAssignment || !flow.can('complete')) {
      return;
    }
    setState(() {
      _sending = true;
      _draftError = null;
    });
    try {
      await _sendReport();
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  Future<void> _sendReport() async {
    try {
      await _persistDraft();
    } catch (_) {
      if (mounted) {
        setState(
          () =>
              _draftError = const ApiException('WORKSPACE_STORAGE_FAILED')
                  .userMessage,
        );
      }
      return;
    }

    if (_signOffStatus == 'SIGNED' && _signatureAttachmentId == null) {
      try {
        final client = flow.repo.attachments;
        final png = await _signatureController.toPngBytes();
        if (client == null || png == null || png.isEmpty) {
          throw const ApiException('SIGNATURE_INVALID');
        }
        _signatureAttachmentId = await client.uploadSignature(
          workOrderId: flow.id,
          assignmentId: _assignmentId?.toString(),
          userId: flow.repo.user.id,
          bytes: png,
          quotation: false,
        );
        if (!mounted) return;
        await _persistDraft();
      } catch (error) {
        if (mounted) {
          setState(() {
            _draftError = error is ApiException
                ? error.userMessage
                : 'Không thể tải lên tệp chữ ký. Vui lòng thử lại.';
          });
        }
        return;
      }
    }
    if (!mounted || !_sameAssignment || !flow.can('complete')) return;
    final success = await flow.execute('complete', body: _body);
    if (mounted && success) {
      _autosave?.cancel();
      setState(() {
        _submitted = true;
        _allowExit = true;
      });
      await _clearSubmittedDraft();
    }
  }

  Future<void> _check() async {
    final success = await flow.checkOutcome();
    if (mounted && success && flow.order?.status == 'COMPLETED') {
      _autosave?.cancel();
      setState(() {
        _submitted = true;
        _allowExit = true;
      });
      await _clearSubmittedDraft();
    }
  }

  Future<void> _clearSubmittedDraft() async {
    try {
      await flow.repo.records.put(flow.id, 'reportDraft', null);
    } catch (_) {
      if (mounted) {
        setState(
          () => _draftError = 'Báo cáo đã được máy chủ ghi nhận; chưa dọn được bản nháp cục bộ. Không gửi lại.',
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: flow,
    builder: (context, _) => PopScope(
      canPop: !_sending && !flow.busy && (_submitted || !_dirty || _allowExit),
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _leave();
      },
      child: ReadPage(
        title: _submitted ? 'Báo cáo đã ghi nhận' : 'Service Report',
        actions: [
          IconButton(
            tooltip: 'Đóng báo cáo',
            onPressed: flow.busy ? null : _leave,
            icon: const Icon(Icons.close),
          ),
        ],
        bottom: _submitted
            ? FilledButton(
                key: const Key('report-done'),
                onPressed: () => Navigator.pop(context, true),
                child: const Text('Xem công việc và báo cáo'),
              )
            : _bottom(),
        child: ReadList(
          key: ValueKey(
            _submitted ? 'submitted' : (_preview ? 'preview' : 'step-$_step'),
          ),
          children: _submitted
              ? [
                  const Notice(
                    'Máy chủ đã ghi nhận báo cáo và công việc đã hoàn thành.',
                  ),
                  if (_draftError != null) Notice(_draftError!),
                  DataCard(
                    flow.order!.number,
                    fields: {
                      'Trạng thái': label(flow.order!.status),
                      'Hoàn thành lúc': dateText(
                        flow.order!.data['completedAt'],
                        time: true,
                      ),
                    },
                  ),
                  ServiceReportRead(
                    repo: flow.repo,
                    workOrderId: flow.id,
                    revision: flow.revision,
                  ),
                  OutlinedButton(
                    onPressed: () =>
                        Navigator.of(context)
                            .popUntil((route) => route.isFirst),
                    child: const Text('Về màn hình chính'),
                  ),
                ]
              : [
                  PageHeading(
                    flow.order?.number ?? flow.id,
                    subtitle: 'Chẩn đoán nội bộ và tóm tắt cho khách hàng được lưu riêng.',
                  ),
                  if (flow.notice != null) Notice(flow.notice!),
                  if (_draftNotice != null && !_preview) Text(_draftNotice!),
                  if (_draftError != null) Notice(_draftError!),
                  if (!_ready)
                    TextButton(
                      onPressed: _restoreDraft,
                      child: const Text('Thử lại đọc bản nháp'),
                    ),
                  if (!_ready) const LinearProgressIndicator(),
                  if (!_sameAssignment)
                    const Notice(
                      'Phân công đã thay đổi. Giữ lại bản đang nhập để đối chiếu; không gửi báo cáo cho phân công mới.',
                    ),
                  if (flow.loadError != null)
                    Notice(flow.loadError!.userMessage),
                  if (_sameAssignment && flow.can('resume'))
                    OutlinedButton(
                      key: const Key('report-resume'),
                      onPressed: () => showDialog<void>(
                        context: context,
                        barrierDismissible: false,
                        builder: (_) => WorkOrderCommandDialog(
                          workflow: flow,
                          action: 'resume',
                        ),
                      ),
                      child: const Text(
                        'Tiếp tục công việc trước khi gửi báo cáo',
                      ),
                    ),
                  if (flow.order?.terminal ?? false) ...[
                    const Notice(
                      'Công việc đã kết thúc trên máy chủ. Bản đang nhập chưa được gửi lại.',
                    ),
                    if (flow.order?.status == 'COMPLETED')
                      ServiceReportRead(
                        repo: flow.repo,
                        workOrderId: flow.id,
                        revision: flow.revision,
                      ),
                  ],
                  if (_preview) ...[
                    const Pill('Xem trước · Chưa gửi'),
                    DataCard(
                      'Chẩn đoán nội bộ',
                      fields: {
                        'Vấn đề': _problem.text.trim(),
                        'Nguyên nhân': _cause.text.trim(),
                        'Giải pháp': _solution.text.trim(),
                      },
                    ),
                    DataCard(
                      'Kết quả dành cho khách hàng',
                      fields: {
                        'Kết quả': label(_result),
                        if (_result == 'UNRESOLVED' &&
                            _unresolvedReason.text.trim().isNotEmpty)
                          'Lý do chưa xử lý': _unresolvedReason.text.trim(),
                        'Tóm tắt cho khách hàng': _summary.text.trim(),
                      },
                    ),
                    if (_signOffStatus != 'NOT_APPLICABLE')
                      DataCard(
                        'Xác nhận nghiệm thu hiện trường',
                        fields: {
                          'Trạng thái': label(_signOffStatus),
                          if (_signerName.text.trim().isNotEmpty)
                            'Người ký': _signerName.text.trim(),
                          if (_signerTitle.text.trim().isNotEmpty)
                            'Chức vụ': _signerTitle.text.trim(),
                          if (_signerPhone.text.trim().isNotEmpty)
                            'Số điện thoại': _signerPhone.text.trim(),
                          if (_signatureController.isNotEmpty)
                            'Chữ ký':
                                'Đã thu thập chữ ký tay (${_signatureController.strokes.length} nét)',
                          if (_signOffNotes.text.trim().isNotEmpty)
                            'Ghi chú nghiệm thu': _signOffNotes.text.trim(),
                        },
                      ),
                  ] else
                    Form(
                      key: _form,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          ChoicePills(
                            labels: const [
                              '1. Chẩn đoán',
                              '2. Xử lý',
                              '3. Kết quả',
                            ],
                            selected: _step,
                            onSelected: (i) {
                              if (i < _step) {
                                setState(() => _step = i);
                              }
                            },
                          ),
                          const SizedBox(height: 20),
                          if (_step == 0) ...[
                            _field(
                              'report-problem',
                              _problem,
                              'Vấn đề / hiện trạng *',
                              5000,
                              required: true,
                            ),
                            const SizedBox(height: 16),
                            _field(
                              'report-cause',
                              _cause,
                              'Nguyên nhân nội bộ (tùy chọn)',
                              5000,
                            ),
                          ],
                          if (_step == 1)
                            _field(
                              'report-solution',
                              _solution,
                              'Giải pháp đã thực hiện *',
                              5000,
                              required: true,
                            ),
                          if (_step == 2) ...[
                            DropdownButtonFormField<String>(
                              key: const Key('report-result'),
                              initialValue: _result,
                              isExpanded: true,
                              decoration: const InputDecoration(
                                labelText: 'Kết quả *',
                              ),
                              items: [
                                for (final r in [
                                  'RESOLVED',
                                  'PARTIALLY_RESOLVED',
                                  'UNRESOLVED',
                                ])
                                  DropdownMenuItem(
                                    value: r,
                                    child: Text(label(r)),
                                  ),
                              ],
                              onChanged:
                                  !_ready ||
                                      !_sameAssignment ||
                                      (flow.order?.terminal ?? true) ||
                                      flow.busy ||
                                      flow.uncertain ||
                                      flow.order?.data['onsite']?['step'] ==
                                          'REJECTED'
                                  ? null
                                  : (v) {
                                      setState(() => _result = v!);
                                      _onEdit();
                                    },
                            ),
                            const SizedBox(height: 16),
                            if (_result == 'UNRESOLVED') ...[
                              _field(
                                'report-unresolved-reason',
                                _unresolvedReason,
                                'Lý do chưa xử lý được *',
                                2000,
                                required: true,
                              ),
                              const SizedBox(height: 16),
                            ],
                            _field(
                              'report-summary',
                              _summary,
                              'Tóm tắt gửi khách hàng *',
                              2000,
                              required: true,
                            ),
                            const Text(
                              'Khách hàng sẽ đọc phần tóm tắt này; không đưa chẩn đoán nội bộ vào đây.',
                            ),
                            const SizedBox(height: 24),
                            const Divider(),
                            const SizedBox(height: 16),
                            Row(
                              children: [
                                Icon(
                                  Icons.draw_outlined,
                                  size: 20,
                                  color: Theme.of(context).colorScheme.primary,
                                ),
                                const SizedBox(width: 8),
                                Text(
                                  'Nghiệm thu tại hiện trường',
                                  style: Theme.of(context).textTheme.titleSmall
                                      ?.copyWith(fontWeight: FontWeight.bold),
                                ),
                              ],
                            ),
                            const SizedBox(height: 6),
                            Text(
                              'Xác nhận nghiệm thu từ đại diện khách hàng trước khi hoàn thành dịch vụ.',
                              style: Theme.of(context).textTheme.bodySmall
                                  ?.copyWith(
                                    color: Theme.of(context).hintColor,
                                  ),
                            ),
                            const SizedBox(height: 12),
                            if (flow.order?.data['onsite']?['step'] != 'REPAIR')
                              if (_signOffStatus == 'SIGNED')
                                TextButton(
                                  key: const Key('signoff-options'),
                                  onPressed: () => setState(
                                    () => _showExceptions = !_showExceptions,
                                  ),
                                  child: const Text('Khách hàng không thể ký?'),
                                ),
                            if (flow.order?.data['onsite']?['step'] !=
                                    'REPAIR' &&
                                (_showExceptions || _signOffStatus != 'SIGNED'))
                              Wrap(
                                spacing: 8,
                                runSpacing: 8,
                                children: [
                                  _signOffChip(
                                    'SIGNED',
                                    'Khách ký tại chỗ',
                                    'signoff-chip-signed',
                                  ),
                                  _signOffChip(
                                    'CUSTOMER_ABSENT',
                                    'Khách vắng mặt',
                                    'signoff-chip-absent',
                                  ),
                                  _signOffChip(
                                    'CUSTOMER_REFUSED',
                                    'Khách từ chối ký',
                                    'signoff-chip-refused',
                                  ),
                                  _signOffChip(
                                    'NOT_APPLICABLE',
                                    'Không áp dụng',
                                    'signoff-chip-not-applicable',
                                  ),
                                ],
                              ),
                            const SizedBox(height: 16),
                            if (_signOffStatus == 'SIGNED') ...[
                              _textField(
                                'report-signer-name',
                                _signerName,
                                'Họ tên người ký *',
                                255,
                                required: true,
                              ),
                              const SizedBox(height: 12),
                              _textField(
                                'report-signer-title',
                                _signerTitle,
                                'Chức danh / vai trò *',
                                255,
                                required: true,
                              ),
                              const SizedBox(height: 12),
                              _textField(
                                'report-signer-phone',
                                _signerPhone,
                                'Số điện thoại',
                                30,
                                keyboardType: TextInputType.phone,
                              ),
                              const SizedBox(height: 16),
                              SignaturePad(
                                controller: _signatureController,
                                enabled:
                                    _ready &&
                                    _sameAssignment &&
                                    !(flow.order?.terminal ?? true) &&
                                    !flow.busy &&
                                    !flow.uncertain,
                              ),
                              const SizedBox(height: 12),
                              _field(
                                'report-signoff-notes',
                                _signOffNotes,
                                'Ghi chú nghiệm thu (tùy chọn)',
                                2000,
                              ),
                            ],
                            if (_signOffStatus == 'CUSTOMER_ABSENT') ...[
                              _field(
                                'report-signoff-notes',
                                _signOffNotes,
                                'Lý do khách hàng vắng mặt *',
                                2000,
                                required: true,
                              ),
                              const SizedBox(height: 4),
                              Text(
                                'Ghi rõ người chứng kiến tại hiện trường (nếu có) hoặc thời điểm liên hệ khách.',
                                style: Theme.of(context).textTheme.bodySmall
                                    ?.copyWith(
                                      color: Theme.of(context).hintColor,
                                    ),
                              ),
                            ],
                            if (_signOffStatus == 'CUSTOMER_REFUSED') ...[
                              _field(
                                'report-signoff-notes',
                                _signOffNotes,
                                'Lý do khách từ chối ký *',
                                2000,
                                required: true,
                              ),
                              const SizedBox(height: 4),
                              Text(
                                'Ghi rõ lý do khách hàng từ chối nghiệm thu để điều phối viên theo dõi.',
                                style: Theme.of(context).textTheme.bodySmall
                                    ?.copyWith(
                                      color: Theme.of(context).hintColor,
                                    ),
                              ),
                            ],
                          ],
                        ],
                      ),
                    ),
                ],
        ),
      ),
    ),
  );

  Widget _signOffChip(String value, String title, String key) {
    final selected = _signOffStatus == value;
    final enabled =
        _ready &&
        _sameAssignment &&
        !(flow.order?.terminal ?? true) &&
        !flow.busy &&
        !flow.uncertain;
    return ChoiceChip(
      key: Key(key),
      label: Text(title),
      selected: selected,
      onSelected: enabled
          ? (sel) {
              if (sel) {
                setState(() => _signOffStatus = value);
                _onEdit();
              }
            }
          : null,
    );
  }

  Widget _textField(
    String key,
    TextEditingController controller,
    String title,
    int limit, {
    bool required = false,
    TextInputType keyboardType = TextInputType.text,
  }) => TextFormField(
    key: Key(key),
    controller: controller,
    enabled:
        _ready &&
        _sameAssignment &&
        !(flow.order?.terminal ?? true) &&
        !flow.busy &&
        !flow.uncertain,
    maxLength: limit,
    keyboardType: keyboardType,
    decoration: InputDecoration(labelText: title, counterText: ''),
    validator: (v) {
      if (required && (v == null || v.trim().isEmpty)) {
        return 'Vui lòng nhập $title.';
      }
      if ((v?.trim().length ?? 0) > limit) return 'Tối đa $limit ký tự.';
      return null;
    },
  );
  Widget _field(
    String key,
    TextEditingController controller,
    String title,
    int limit, {
    bool required = false,
  }) => TextFormField(
    key: Key(key),
    controller: controller,
    enabled:
        _ready &&
        _sameAssignment &&
        !(flow.order?.terminal ?? true) &&
        !flow.busy &&
        !flow.uncertain,
    minLines: 4,
    maxLines: 8,
    maxLength: limit,
    decoration: InputDecoration(labelText: title, alignLabelWithHint: true),
    validator: (v) {
      if (required && (v == null || v.trim().isEmpty)) {
        return 'Vui lòng nhập nội dung bắt buộc.';
      }
      if ((v?.trim().length ?? 0) > limit) return 'Tối đa $limit ký tự.';
      return null;
    },
  );
  Widget _bottom() => Column(
    mainAxisSize: MainAxisSize.min,
    children: [
      if (_sending || flow.busy)
        const Padding(
          padding: EdgeInsets.only(bottom: 8),
          child: LinearProgressIndicator(),
        ),
      Row(
        children: [
          if (_step > 0 || _preview) ...[
            Expanded(
              child: OutlinedButton(
                onPressed: _sending || flow.busy
                    ? null
                    : () => setState(() {
                        if (_preview) {
                          _preview = false;
                        } else {
                          _step--;
                        }
                      }),
                child: const Text('Quay lại'),
              ),
            ),
            const SizedBox(width: 12),
          ],
          Expanded(
            child: flow.uncertain && !flow.busy
                ? FilledButton(
                    key: const Key('report-check'),
                    onPressed: flow.busy ? null : _check,
                    child: const Text('Kiểm tra kết quả'),
                  )
                : FilledButton(
                    key: Key(_preview ? 'report-submit' : 'report-next'),
                    onPressed: _sending || flow.busy || !_ready
                        ? null
                        : _preview
                        ? (_sameAssignment && flow.can('complete')
                              ? _submit
                              : null)
                        : _next,
                    child: Text(
                      _preview
                          ? 'Gửi báo cáo và hoàn thành'
                          : _step < 2
                          ? 'Tiếp tục'
                          : 'Xem trước báo cáo',
                    ),
                  ),
          ),
        ],
      ),
    ],
  );
}
