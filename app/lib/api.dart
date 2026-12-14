import 'dart:convert';

import 'package:http/http.dart' as http;

import 'models.dart';

class ApiException implements Exception {
  ApiException(this.statusCode, this.body);
  final int statusCode;
  final String body;
  @override
  String toString() => 'ApiException($statusCode): $body';
}

/// Result of uploading one queued operation.
class SyncResult {
  SyncResult(this.clientId, this.status, [this.error]);
  final String clientId;
  final String status; // recorded | duplicate | rejected
  final String? error;
}

abstract class KioskApi {
  Future<Map<String, int>> balances();
  Future<List<SyncResult>> sync(List<Operation> ops);
  Future<Map<String, dynamic>> reconcile(
    Map<String, int> counted, {
    bool post = false,
  });
}

class HttpKioskApi implements KioskApi {
  HttpKioskApi({
    required this.baseUrl,
    required this.kioskId,
    http.Client? client,
  }) : _client = client ?? http.Client();

  final String baseUrl;
  final String kioskId;
  final http.Client _client;

  Uri _uri(String path) => Uri.parse('$baseUrl/v1/kiosks/$kioskId$path');

  Future<dynamic> _send(Future<http.Response> req) async {
    final res = await req.timeout(const Duration(seconds: 15));
    if (res.statusCode >= 400) throw ApiException(res.statusCode, res.body);
    return jsonDecode(res.body);
  }

  static const _json = {'content-type': 'application/json'};

  @override
  Future<Map<String, int>> balances() async {
    final body = await _send(_client.get(_uri('/summary')));
    return (body['balances'] as Map).map(
      (k, v) => MapEntry(k as String, (v as num).toInt()),
    );
  }

  @override
  Future<List<SyncResult>> sync(List<Operation> ops) async {
    final body = await _send(
      _client.post(
        _uri('/sync'),
        headers: _json,
        body: jsonEncode({'operations': ops.map((o) => o.toJson()).toList()}),
      ),
    );
    return [
      for (final r in body['results'] as List)
        SyncResult(
          r['clientId'] as String,
          r['status'] as String,
          r['error'] as String?,
        ),
    ];
  }

  @override
  Future<Map<String, dynamic>> reconcile(
    Map<String, int> counted, {
    bool post = false,
  }) async {
    final body = await _send(
      _client.post(
        _uri('/reconciliation'),
        headers: _json,
        body: jsonEncode({'counted': counted, 'post': post}),
      ),
    );
    return (body as Map).cast<String, dynamic>();
  }
}
