import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'models.dart';

/// Operations wait here until the backend confirms them, so the counter keeps
/// working when the network drops. Rejected operations stay visible with the
/// server's reason until the agent fixes or discards them.
class OfflineQueue {
  OfflineQueue(this._prefs);

  static const _pendingKey = 'pending_operations';
  static const _rejectedKey = 'rejected_operations';
  final SharedPreferences _prefs;

  List<Operation> get pending =>
      _read(_pendingKey).map(Operation.fromJson).toList();

  /// clientId -> server error message.
  Map<String, String> get rejected => {
    for (final r in _read(_rejectedKey))
      r['clientId'] as String: r['error'] as String? ?? '',
  };

  Future<void> add(Operation op) =>
      _write(_pendingKey, [..._read(_pendingKey), op.toJson()]);

  Future<void> discard(String clientId) async {
    await _write(
      _pendingKey,
      _read(_pendingKey).where((o) => o['clientId'] != clientId).toList(),
    );
    await _write(
      _rejectedKey,
      _read(_rejectedKey).where((o) => o['clientId'] != clientId).toList(),
    );
  }

  /// Uploads everything pending. Returns how many were confirmed.
  /// Network failures leave the queue untouched.
  Future<int> flush(KioskApi api) async {
    final ops = pending;
    if (ops.isEmpty) return 0;
    final results = await api.sync(ops);
    final done = <String>{};
    final rejected = <Map<String, dynamic>>[];
    for (final r in results) {
      if (r.status == 'recorded' || r.status == 'duplicate') {
        done.add(r.clientId);
      } else if (r.status == 'rejected') {
        rejected.add({'clientId': r.clientId, 'error': r.error});
      }
    }
    await _write(
      _pendingKey,
      _read(_pendingKey).where((o) => !done.contains(o['clientId'])).toList(),
    );
    await _write(_rejectedKey, rejected);
    return done.length;
  }

  List<Map<String, dynamic>> _read(String key) =>
      (jsonDecode(_prefs.getString(key) ?? '[]') as List)
          .cast<Map<String, dynamic>>();

  Future<void> _write(String key, List<Map<String, dynamic>> value) =>
      _prefs.setString(key, jsonEncode(value));
}
