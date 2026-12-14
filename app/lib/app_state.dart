import 'package:flutter/foundation.dart';

import 'api.dart';
import 'models.dart';
import 'offline_queue.dart';

/// Holds balances and the offline queue for the current kiosk.
class AppState extends ChangeNotifier {
  AppState({required this.api, required this.queue, required this.agentId});

  final KioskApi api;
  final OfflineQueue queue;
  final String agentId;

  Map<String, int> balances = {};
  bool online = true;
  String? lastError;

  int get pendingCount => queue.pending.length;
  Map<String, String> get rejected => queue.rejected;

  Future<void> refresh() async {
    try {
      await queue.flush(api);
      balances = await api.balances();
      online = true;
      lastError = null;
    } catch (e) {
      online = false;
      lastError = e.toString();
    }
    notifyListeners();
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
