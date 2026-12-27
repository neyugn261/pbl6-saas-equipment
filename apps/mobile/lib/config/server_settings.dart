import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:mobile_scanner/mobile_scanner.dart';

import 'app_config.dart';

typedef SaveServer = Future<void> Function(AppConfig config);

AppConfig parseServer(String value, {bool release = !kDebugMode}) {
  final input = value.trim();
  if (input.length > 512 ||
      !RegExp(r'^https?://[a-zA-Z0-9.\-]+(:[0-9]{1,5})?/?$').hasMatch(input)) {
    throw const FormatException();
  }
  final config = AppConfig(input, release: release);
  if (config.baseUrl.port < 1 || config.baseUrl.port > 65535) {
    throw const FormatException();
  }
  return config;
}

// Never send session headers to a proposed server, even on a redirect.
Future<bool> checkGateway(AppConfig config, {http.Client? client}) async {
  final probe = client ?? http.Client();
  try {
    final request = http.Request('GET', config.baseUrl.resolve('/health'))
      ..followRedirects = false;
    final response = await probe
        .send(request)
        .timeout(const Duration(seconds: 8));
    if (response.statusCode != 200) return false;
    final bytes = <int>[];
    await for (final chunk in response.stream.timeout(
      const Duration(seconds: 5),
    )) {
      if (bytes.length + chunk.length > 8192) return false;
      bytes.addAll(chunk);
    }
    final result = jsonDecode(utf8.decode(bytes));
    return result is Map &&
        result['status'] == 'ok' &&
        result['services'] is Map &&
        result['services']['identity'] == 'up' &&
        result['services']['service-request'] == 'up';
  } catch (_) {
    return false;
  } finally {
    if (client == null) probe.close();
  }
}

class ServerSettings extends StatefulWidget {
  const ServerSettings({
    super.key,
    required this.save,
    this.current,
    this.probe = checkGateway,
  });
  final SaveServer save;
  final String? current;
  final Future<bool> Function(AppConfig) probe;

  @override
  State<ServerSettings> createState() => _ServerSettingsState();
}

class _ServerSettingsState extends State<ServerSettings> {
  late final _address = TextEditingController(text: widget.current);
  AppConfig? _verified;
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    _address.dispose();
    super.dispose();
  }

  Future<void> _scan() async {
    final raw = await Navigator.push<String>(
      context,
      MaterialPageRoute(builder: (_) => const _Scanner()),
    );
    if (!mounted || raw == null) return;
    setState(() {
      _verified = null;
      try {
        _address.text = parseServer(raw).baseUrl.origin;
        _error = null;
      } on FormatException {
        _address.clear();
        _error = 'QR không chứa địa chỉ máy chủ. Hãy quét mã kết nối Servio, không dùng mã thiết bị.';
      }
    });
  }

  Future<void> _check() async {
    FocusScope.of(context).unfocus();
    final AppConfig config;
    try {
      config = parseServer(_address.text);
    } on FormatException {
      setState(
        () => _error =
            'Nhập địa chỉ HTTPS đầy đủ, không kèm đường dẫn hoặc tham số.',
      );
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    final ok = await widget.probe(config);
    if (!mounted) return;
    setState(() {
      _busy = false;
      _verified = ok ? config : null;
      if (!ok) _error = 'Không kết nối được với Servio. Kiểm tra mạng và địa chỉ máy chủ rồi thử lại.';
    });
  }

  Future<void> _save() async {
    final config = _verified!;
    final accepted = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Sử dụng máy chủ này?'),
        content: Text(
          '${config.baseUrl.origin}\n\nChỉ tiếp tục nếu bạn tin cậy địa chỉ này. Thông tin đăng nhập sẽ được gửi đến đây.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Hủy'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Xác nhận'),
          ),
        ],
      ),
    );
    if (!mounted || accepted != true) return;
    setState(() => _busy = true);
    try {
      await widget.save(config);
    } catch (_) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = 'Chưa lưu được cấu hình. Vui lòng thử lại.';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return PopScope(
      canPop: !_busy,
      child: Scaffold(
        appBar: AppBar(title: const Text('Cấu hình máy chủ')),
        body: SafeArea(
          child: Align(
            alignment: Alignment.topCenter,
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 480),
              child: ListView(
                padding: const EdgeInsets.all(22),
                children: [
                  Icon(Icons.dns_rounded, size: 46, color: colors.primary),
                  const SizedBox(height: 16),
                  Text(
                    'Kết nối Servio',
                    textAlign: TextAlign.center,
                    style: Theme.of(context).textTheme.headlineSmall,
                  ),
                  const SizedBox(height: 8),
                  const Text(
                    'Quét mã QR trên máy chủ hoặc nhập địa chỉ do quản trị viên cung cấp.',
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: 24),
                  FilledButton.tonalIcon(
                    onPressed: _busy ? null : _scan,
                    icon: const Icon(Icons.qr_code_scanner),
                    label: const Text('Quét mã QR máy chủ'),
                  ),
                  const SizedBox(height: 22),
                  TextField(
                    controller: _address,
                    enabled: !_busy,
                    keyboardType: TextInputType.url,
                    autocorrect: false,
                    enableSuggestions: false,
                    decoration: const InputDecoration(
                      labelText: 'Địa chỉ máy chủ',
                      hintText: 'https://…trycloudflare.com',
                      prefixIcon: Icon(Icons.link),
                    ),
                    onChanged: (_) => setState(() {
                      _verified = null;
                      _error = null;
                    }),
                  ),
                  const SizedBox(height: 12),
                  if (_error != null)
                    Text(_error!, style: TextStyle(color: colors.error))
                  else if (_verified != null)
                    Text(
                      'Đã kết nối tới ${_verified!.baseUrl.host}',
                      style: TextStyle(color: colors.primary),
                    ),
                  const SizedBox(height: 16),
                  if (_busy)
                    const LinearProgressIndicator()
                  else if (_verified == null)
                    FilledButton(
                      onPressed: _check,
                      child: const Text('Kiểm tra kết nối'),
                    )
                  else
                    FilledButton(
                      onPressed: _save,
                      child: const Text('Lưu và đăng nhập'),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Scanner extends StatefulWidget {
  const _Scanner();
  @override
  State<_Scanner> createState() => _ScannerState();
}

class _ScannerState extends State<_Scanner> {
  bool done = false;
  final controller = MobileScannerController(formats: [BarcodeFormat.qrCode]);
  @override
  void dispose() {
    unawaited(controller.dispose());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Quét mã QR máy chủ')),
    body: MobileScanner(
      controller: controller,
      errorBuilder: (_, _) => const Center(
        child: Padding(
          padding: EdgeInsets.all(24),
          child: Text(
            'Không mở được camera. Hãy cấp quyền camera hoặc quay lại để nhập địa chỉ.',
          ),
        ),
      ),
      onDetect: (capture) {
        if (done || !mounted || ModalRoute.of(context)?.isCurrent != true) {
          return;
        }
        for (final code in capture.barcodes) {
          if (code.rawValue == null) continue;
          done = true;
          Navigator.pop(context, code.rawValue);
          break;
        }
      },
    ),
  );
}
