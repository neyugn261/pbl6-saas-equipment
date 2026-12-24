import 'onsite_screen.dart';

import 'package:flutter/material.dart';

import 'report_form.dart';
import 'work_order_workflow.dart';
import 'command_dialog.dart';

class WorkOrderActionBar extends StatefulWidget {
  const WorkOrderActionBar({
    super.key,
    required this.workflow,
    required this.onReportClosed,
    this.checklistBlocked = false,
  });
  final WorkOrderWorkflow workflow;
  final VoidCallback onReportClosed;
  final bool checklistBlocked;
  @override
  State<WorkOrderActionBar> createState() => _WorkOrderActionBarState();
}

class _WorkOrderActionBarState extends State<WorkOrderActionBar> {
  bool _opening = false;
  Future<void> _command(String action) async {
    if (_opening) return;
    widget.workflow.dismissNotice();
    setState(() => _opening = true);
    try {
      if (action == 'complete') {
        await Navigator.of(context).push<bool>(
          MaterialPageRoute(
            builder: (_) => LiveReportForm(workflow: widget.workflow),
          ),
        );
        if (mounted) widget.onReportClosed();
      } else {
        await showDialog<void>(
          context: context,
          barrierDismissible: false,
          builder: (_) =>
              WorkOrderCommandDialog(workflow: widget.workflow, action: action),
        );
      }
    } finally {
      if (mounted) setState(() => _opening = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final flow = widget.workflow, w = flow.order;
    if (w == null) return const SizedBox.shrink();
    if (flow.uncertain && !flow.busy) {
      return OutlinedButton.icon(
        key: const Key('check-outcome'),
        onPressed: flow.checkOutcome,
        icon: const Icon(Icons.sync),
        label: const Text('Kiểm tra kết quả'),
      );
    }
    if (flow.busy) {
      return const Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          SizedBox(
            width: 18,
            height: 18,
            child: CircularProgressIndicator(strokeWidth: 2),
          ),
          SizedBox(width: 12),
          Flexible(child: Text('Đang kiểm tra / gửi thao tác…')),
        ],
      );
    }
    if (w.terminal ||
        !w.currentFor(flow.repo.user.id) ||
        flow.repo.write == null) {
      return const SizedBox.shrink();
    }
    final step = w.data['onsite']?['step'] as String?;
    final showVisit = step != null && w.status == 'IN_PROGRESS';
    final visitFirst = showVisit && !['REPAIR', 'REJECTED'].contains(step);
    final actions = technicianTransitions.keys
        .where(
          (a) =>
              w.allows(a, flow.repo.user.id) &&
              (a != 'complete' || !visitFirst),
        )
        .toList();
    final primary = visitFirst
        ? null
        : actions.where((a) => !['reject', 'hold'].contains(a)).firstOrNull;
    VoidCallback? command(String action) =>
        _opening ||
            !flow.can(action) ||
            action == 'complete' && widget.checklistBlocked
        ? null
        : () => _command(action);
    final visit = showVisit
        ? FilledButton.icon(
            style: visitFirst
                ? null
                : FilledButton.styleFrom(
                    backgroundColor: Theme.of(context)
                        .colorScheme
                        .surfaceContainerLow,
                    foregroundColor: Theme.of(context).colorScheme.primary,
                  ),
            onPressed: _opening
                ? null
                : () async {
                    setState(() => _opening = true);
                    await Navigator.push(
                      context,
                      MaterialPageRoute<void>(
                        builder: (_) => VisitScreen(flow: flow),
                      ),
                    );
                    if (mounted) {
                      setState(() => _opening = false);
                      if (flow.order == null) await flow.load();
                    }
                  },
            icon: const Icon(Icons.assignment_outlined),
            label: Text(visitLabels[step] ?? 'Tại hiện trường'),
          )
        : null;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (visitFirst) visit!,
        if (primary != null)
          FilledButton.icon(
            key: Key('wo-$primary'),
            onPressed: command(primary),
            icon: Icon(
              primary == 'complete'
                  ? Icons.fact_check_outlined
                  : Icons.arrow_forward_rounded,
            ),
            label: Text(commandLabels[primary]!),
          ),
        const SizedBox(height: 4),
        Wrap(
          alignment: WrapAlignment.spaceEvenly,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            if (!visitFirst && visit != null) visit,
            for (final action in actions.where((a) => a != primary))
              TextButton(
                key: Key('wo-$action'),
                onPressed: command(action),
                child: Text(commandLabels[action]!),
              ),
            TextButton.icon(
              key: const Key('wo-log'),
              onPressed: _opening || !flow.canNote
                  ? null
                  : () => _command('logs'),
              icon: const Icon(Icons.edit_note),
              label: const Text('Ghi chú'),
            ),
          ],
        ),
      ],
    );
  }
}
