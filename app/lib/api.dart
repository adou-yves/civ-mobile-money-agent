import 'dart:convert';

import 'package:http/http.dart' as http;

import 'models.dart';

class ApiException implements Exception {
  ApiException(this.statusCode, this.body);
  final int statusCode;
  final String body;

  /// The server's message, readable by the agent.
  String get message {
    try {
      final m = (jsonDecode(body) as Map)['message'];
      return m is List ? m.join(', ') : '$m';
    } catch (_) {
      return body;
    }
  }

  @override
  String toString() => message;
}

/// Result of uploading one queued operation.
class SyncResult {
  SyncResult(this.clientId, this.status, [this.error]);
  final String clientId;
  final String status; // recorded | duplicate | rejected
  final String? error;
}

/// What the offline queue needs from the server; faked in tests.
abstract class SyncApi {
  Future<List<SyncResult>> sync(String kioskId, List<Operation> ops);
}

class Api implements SyncApi {
  Api({required this.baseUrl, http.Client? client}) : _client = client ?? http.Client();

  final String baseUrl;
  final http.Client _client;
  String? token;

  Uri _uri(String path, [Map<String, String>? query]) =>
      Uri.parse('$baseUrl/v1$path').replace(queryParameters: query);

  Map<String, String> get _headers => {
    'content-type': 'application/json',
    if (token != null) 'authorization': 'Bearer $token',
  };

  Future<dynamic> _get(String path, [Map<String, String>? query]) =>
      _send(_client.get(_uri(path, query), headers: _headers));

  Future<dynamic> _post(String path, Object body) =>
      _send(_client.post(_uri(path), headers: _headers, body: jsonEncode(body)));

  Future<dynamic> _patch(String path, Object body) =>
      _send(_client.patch(_uri(path), headers: _headers, body: jsonEncode(body)));

  Future<dynamic> _send(Future<http.Response> req) async {
    final res = await req.timeout(const Duration(seconds: 15));
    if (res.statusCode >= 400) throw ApiException(res.statusCode, res.body);
    return jsonDecode(utf8.decode(res.bodyBytes));
  }

  Future<Map<String, dynamic>> login(String phone, String pin) async =>
      (await _post('/auth/login', {'phone': phone, 'pin': pin}) as Map).cast<String, dynamic>();

  Future<Map<String, dynamic>> me() async => (await _get('/me') as Map).cast<String, dynamic>();

  Future<List<Map<String, dynamic>>> kiosks() async =>
      (await _get('/kiosks') as List).cast<Map<String, dynamic>>();

  Future<Map<String, int>> balances(String kioskId) async {
    final body = await _get('/kiosks/$kioskId/summary');
    return (body['balances'] as Map).map((k, v) => MapEntry(k as String, (v as num).toInt()));
  }

  Future<List<Map<String, dynamic>>> operations(String kioskId, String day) async =>
      (await _get('/kiosks/$kioskId/operations', {'day': day}) as List).cast<Map<String, dynamic>>();

  @override
  Future<List<SyncResult>> sync(String kioskId, List<Operation> ops) async {
    final body = await _post('/kiosks/$kioskId/sync', {'operations': ops.map((o) => o.toJson()).toList()});
    return [
      for (final r in body['results'] as List)
        SyncResult(r['clientId'] as String, r['status'] as String, r['error'] as String?),
    ];
  }

  Future<Map<String, dynamic>> reconcile(
    String kioskId,
    Map<String, int> counted, {
    bool post = false,
  }) async => (await _post('/kiosks/$kioskId/reconciliation', {'counted': counted, 'post': post}) as Map)
      .cast<String, dynamic>();

  Future<Map<String, dynamic>> dashboard(String day) async =>
      (await _get('/network/dashboard', {'day': day}) as Map).cast<String, dynamic>();

  Future<Map<String, dynamic>> transfer(Map<String, dynamic> body) async =>
      (await _post('/transfers', body) as Map).cast<String, dynamic>();

  Future<List<Map<String, dynamic>>> transfers(String day) async =>
      (await _get('/transfers', {'day': day}) as List).cast<Map<String, dynamic>>();

  Future<List<Map<String, dynamic>>> users() async =>
      (await _get('/users') as List).cast<Map<String, dynamic>>();

  Future<void> createUser(Map<String, dynamic> body) => _post('/users', body);

  Future<void> updateUser(String id, Map<String, dynamic> body) => _patch('/users/$id', body);

  Future<void> createKiosk(Map<String, dynamic> body) => _post('/kiosks', body);
}
