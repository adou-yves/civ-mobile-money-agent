import 'package:flutter/foundation.dart';

import 'api.dart';
import 'models.dart';
import 'offline_queue.dart';

/// Balances, today's operations and the offline queue for one point of sale.
class KioskState extends ChangeNotifier {
  KioskState({required this.api, required this.queue, required this.kiosk});

  final Api api;
  final OfflineQueue queue;
  final Map<String, dynamic> kiosk;

  String get kioskId => kiosk['id'] as String;
  Map<String, int> balances = {};

  /// Accounts below their alert threshold.
  Set<String> low = {};
  List<Map<String, dynamic>> operations = [];

  /// Connected ABMs at this point.
  List<Map<String, dynamic>> machines = [];
  bool online = true;
  bool loading = false;

  /// True when a connected machine reports this platform's withdrawals by itself.
  bool isConnected(String platformCode) =>
      machines.any((m) => m['platformCode'] == platformCode && m['enabled'] == true && m['lastSeenAt'] != null);

  /// What the point holds in total (cash, floats, cash in machines, owed by the bank).
  int get total => balances.values.fold(0, (a, b) => a + b);

  int get pendingCount => queue.pending.length;
  Map<String, String> get rejected => queue.rejected;

  Future<void> refresh() async {
    loading = true;
    notifyListeners();
    try {
      await queue.flush(api);
      final summary = await api.summary(kioskId);
      balances = summary.$1;
      low = summary.$2;
      operations = await api.operations(kioskId, today());
      machines = (await api.abmDevices()).where((m) => m['kioskId'] == kioskId).toList();
      online = true;
    } on ApiException {
      online = true;
      rethrow;
    } catch (_) {
      online = false;
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  Future<void> record(Operation op) async {
    await queue.add(op);
    notifyListeners();
    await refresh();
  }

  Future<void> discard(String clientId) async {
    await queue.discard(clientId);
    notifyListeners();
  }
}
