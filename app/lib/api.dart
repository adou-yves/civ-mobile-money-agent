import 'dart:convert';

import 'package:http/http.dart' as http;

import 'models.dart';

class ApiException implements Exception {
  ApiException(this.statusCode, this.body);
  final int statusCode;
  final String body;

  /// A plain French message for the most common refusals.
  String get friendly => switch (statusCode) {
    401 => 'Numéro ou code PIN incorrect',
    423 => 'Compte bloqué 15 minutes après 5 codes PIN erronés. Le siège peut le débloquer.',
    429 => 'Trop de tentatives. Réessayez dans quelques minutes.',
    403 => 'Action réservée au siège',
    _ => message,
  };

  /// The server's message, in French for the refusals an agent meets every day.
  String get message {
    String raw;
    try {
      final m = (jsonDecode(body) as Map)['message'];
      raw = m is List ? m.join(', ') : '$m';
    } catch (_) {
      raw = body;
    }
    const prefix = 'insufficient balance in ';
    if (raw.startsWith(prefix)) return 'Solde insuffisant : ${accountLabel(raw.substring(prefix.length))}';
    return switch (raw) {
      'this point of sale is closed' => 'Ce point de vente est fermé',
      'customer details missing' => 'Pièce d’identité du client obligatoire pour ce montant',
      _ when raw.startsWith('PIN too weak') => 'Code PIN trop simple',
      _ when raw.startsWith('platform ') && raw.endsWith('is not active') => 'Plateforme désactivée par le siège',
      'this ABM is connected: its withdrawals are recorded automatically' =>
        'Ce GAB est connecté : ses retraits sont enregistrés automatiquement',
      _ when raw.endsWith('is already registered') => 'Ce numéro de série est déjà enregistré',
      "agents do not handle cash: give the customer a code for this point's GAB" =>
        'Pas d’espèces au guichet : donnez au client un code pour le GAB du point',
      'agents do not handle cash: send the customer to a working GAB' =>
        'Pas d’espèces au guichet : orientez le client vers un GAB en service',
      'nobody at the point handles cash: head office replenishes and collects the GAB' =>
        'Le GAB est approvisionné et vidé par le siège (convoyeur de fonds)',
      'this company serves customers at the GABs only (self-service)' =>
        'Les clients sont servis seuls au GAB dans cette édition',
      'the ABM at this point serves this operation: give the customer a code' =>
        'Le GAB du point sert cette opération : donnez un code au client',
      'no ABM can serve customers at this point right now' => 'Le GAB ne peut pas servir le client pour le moment',
      'the machine does not hold enough cash for this withdrawal' => 'Le GAB n’a pas assez de billets pour ce retrait',
      _ when raw.startsWith('the machine pays multiples of ') =>
        'Le GAB paie des multiples de ${formatXof(int.tryParse(raw.split(' ')[5]) ?? 5000)}',
      _ when raw.startsWith('the machine takes notes only') => 'Le GAB ne prend que des billets : multiple de 1 000 F',
      _ when raw.startsWith('operator reference ') => 'Cette référence opérateur est déjà enregistrée',
      'this operation can no longer be cancelled' => 'Cette opération ne peut plus être annulée',
      'wrong SMS code' => 'Code erroné : redemandez au client le code reçu par SMS',
      'no SMS code expected for this operation' => 'Aucun code SMS attendu pour cette opération',
      _ when raw.contains(' does not offer ') => 'Ce portefeuille ne propose pas ce mode de paiement',
      'only a paid withdrawal gets a new code' => 'Seul un retrait déjà payé peut recevoir un nouveau code',
      _ => raw,
    };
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

  Uri _uri(String path, [Map<String, String>? query]) => Uri.parse('$baseUrl/v1$path').replace(queryParameters: query);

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

  Future<void> logout() => _post('/auth/logout', {});

  /// Edition (agents + GAB, or GAB only), cash policy and self-service limits. Public.
  Future<Map<String, dynamic>> config() async => (await _get('/config') as Map).cast<String, dynamic>();

  Future<Map<String, dynamic>> changePin(String currentPin, String newPin) async =>
      (await _post('/auth/change-pin', {'currentPin': currentPin, 'newPin': newPin}) as Map).cast<String, dynamic>();

  Future<Map<String, dynamic>> me() async => (await _get('/me') as Map).cast<String, dynamic>();

  Future<List<Map<String, dynamic>>> kiosks() async => (await _get('/kiosks') as List).cast<Map<String, dynamic>>();

  Future<Map<String, int>> balances(String kioskId) async => (await summary(kioskId)).$1;

  /// Balances per account, the accounts below their alert threshold, and
  /// whether the point's ABM serves customers right now.
  Future<(Map<String, int>, Set<String>, Map<String, dynamic>)> summary(String kioskId) async {
    final body = await _get('/kiosks/$kioskId/summary');
    return (
      (body['balances'] as Map).map((k, v) => MapEntry(k as String, (v as num).toInt())),
      {for (final a in body['alerts'] as List) a['account'] as String},
      ((body['machine'] as Map?) ?? const {}).cast<String, dynamic>(),
    );
  }

  // Deposits and withdrawals the customer completes at the ABM with a code.

  Future<List<Map<String, dynamic>>> machineOrders(String kioskId) async =>
      (await _get('/kiosks/$kioskId/machine-orders') as List).cast<Map<String, dynamic>>();

  /// Payment methods each wallet offers, self-service limit, automatic transfers.
  Future<Map<String, dynamic>> machineOrderOptions(String kioskId) async =>
      (await _get('/kiosks/$kioskId/machine-orders/options') as Map).cast<String, dynamic>();

  Future<Map<String, dynamic>> machineOrder(String kioskId, String id) async =>
      (await _get('/kiosks/$kioskId/machine-orders/$id') as Map).cast<String, dynamic>();

  Future<Map<String, dynamic>> createMachineOrder(String kioskId, Map<String, dynamic> body) async =>
      (await _post('/kiosks/$kioskId/machine-orders', body) as Map).cast<String, dynamic>();

  Future<Map<String, dynamic>> machineOrderAction(
    String kioskId,
    String id,
    String action, [
    Object body = const {},
  ]) async => (await _post('/kiosks/$kioskId/machine-orders/$id/$action', body) as Map).cast<String, dynamic>();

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

  Future<Map<String, dynamic>> reconcile(String kioskId, Map<String, int> counted, {bool post = false}) async =>
      (await _post('/kiosks/$kioskId/reconciliation', {'counted': counted, 'post': post}) as Map)
          .cast<String, dynamic>();

  Future<Map<String, dynamic>> dashboard(String day) async =>
      (await _get('/network/dashboard', {'day': day}) as Map).cast<String, dynamic>();

  Future<Map<String, dynamic>> transfer(Map<String, dynamic> body) async =>
      (await _post('/transfers', body) as Map).cast<String, dynamic>();

  Future<List<Map<String, dynamic>>> transfers(String day) async =>
      (await _get('/transfers', {'day': day}) as List).cast<Map<String, dynamic>>();

  Future<List<Map<String, dynamic>>> users() async => (await _get('/users') as List).cast<Map<String, dynamic>>();

  Future<void> createUser(Map<String, dynamic> body) => _post('/users', body);

  Future<void> updateUser(String id, Map<String, dynamic> body) => _patch('/users/$id', body);

  Future<void> resetPin(String id, String pin) => _post('/users/$id/reset-pin', {'pin': pin});

  Future<void> createKiosk(Map<String, dynamic> body) => _post('/kiosks', body);

  Future<void> updateKiosk(String id, Map<String, dynamic> body) => _patch('/kiosks/$id', body);

  Future<List<Map<String, dynamic>>> platforms() async =>
      (await _get('/platforms') as List).cast<Map<String, dynamic>>();

  Future<void> createPlatform(Map<String, dynamic> body) => _post('/platforms', body);

  Future<void> updatePlatform(String code, Map<String, dynamic> body) => _patch('/platforms/$code', body);

  Future<List<Map<String, dynamic>>> audit(String day) async =>
      (await _get('/audit', {'day': day}) as List).cast<Map<String, dynamic>>();

  Future<List<Map<String, dynamic>>> abmDevices() async =>
      (await _get('/abm/devices') as List).cast<Map<String, dynamic>>();

  Future<Map<String, dynamic>> abmDevice(String id) async =>
      (await _get('/abm/devices/$id') as Map).cast<String, dynamic>();

  /// Returns the machine and its key, shown only once.
  Future<Map<String, dynamic>> registerAbm(Map<String, dynamic> body) async =>
      (await _post('/abm/devices', body) as Map).cast<String, dynamic>();

  Future<void> abmCommand(String id, String type) => _post('/abm/devices/$id/commands', {'type': type});

  Future<void> setAbmEnabled(String id, bool enabled) => _patch('/abm/devices/$id', {'enabled': enabled});

  Future<String> rotateAbmKey(String id) async =>
      (await _post('/abm/devices/$id/rotate-key', {}) as Map)['key'] as String;
}
