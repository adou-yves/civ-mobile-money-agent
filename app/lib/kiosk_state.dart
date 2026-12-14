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
  List<Map<String, dynamic>> operations = [];
  bool online = true;
  bool loading = false;

  int get pendingCount => queue.pending.length;
  Map<String, String> get rejected => queue.rejected;

  Future<void> refresh() async {
    loading = true;
    notifyListeners();
    try {
      await queue.flush(api);
      balances = await api.balances(kioskId);
      operations = await api.operations(kioskId, today());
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
