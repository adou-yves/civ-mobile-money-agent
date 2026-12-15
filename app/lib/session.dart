import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'api.dart';
import 'models.dart';

/// Where the session token is kept: the phone's secure storage (Android
/// Keystore, iOS Keychain; encrypted local storage on the web). Faked in tests.
abstract class TokenStore {
  Future<String?> read();
  Future<void> write(String token);
  Future<void> clear();
}

class SecureTokenStore implements TokenStore {
  static const _key = 'session_token';
  final _storage = const FlutterSecureStorage();
  @override
  Future<String?> read() => _storage.read(key: _key);
  @override
  Future<void> write(String token) => _storage.write(key: _key, value: token);
  @override
  Future<void> clear() => _storage.delete(key: _key);
}

/// The signed-in user, their company, points of sale and platforms.
/// Signs out by itself after [idle] without any touch (the server applies the
/// same rule, so a stolen phone left open is not usable for long).
class Session extends ChangeNotifier {
  Session(this.api, this.tokens);

  final Api api;
  final TokenStore tokens;

  Map<String, dynamic>? user;
  Map<String, dynamic>? company;
  List<Map<String, dynamic>> kiosks = [];
  Duration idle = const Duration(minutes: 30);
  Timer? _idleTimer;

  /// Shown on the sign-in screen after an automatic sign-out.
  String? notice;

  /// From the server: edition, cash policy, self-service limits.
  Map<String, dynamic> config = {};

  /// GAB-only edition: head office and machines, no agents.
  bool get gabOnly => config['edition'] == 'gab';

  /// Agents never handle cash (the default): customers' notes go through a GAB.
  bool get cashFree => config['cashPolicy'] == null || config['cashPolicy'] == 'none';

  /// Reads the server's settings; keeps the last ones if offline.
  Future<void> loadConfig() async {
    try {
      config = await api.config();
      notifyListeners();
    } catch (_) {}
  }

  bool get signedIn => user != null;
  String get role => user?['role'] as String? ?? '';
  bool get isAdmin => role == 'ADMIN';
  bool get mustChangePin => user?['mustChangePin'] == true;
  String get userName => user?['name'] as String? ?? '';

  /// Restores a saved session; returns false if there is none or it expired.
  Future<bool> restore() async {
    api.token = await tokens.read();
    if (api.token == null) return false;
    try {
      await _loadMe();
      touch();
      return true;
    } catch (_) {
      await _clear();
      return false;
    }
  }

  Future<void> signIn(String phone, String pin) async {
    final res = await api.login(phone, pin);
    api.token = res['token'] as String;
    final minutes = res['idleMinutes'];
    if (minutes is int) idle = Duration(minutes: minutes);
    await tokens.write(api.token!);
    notice = null;
    await _loadMe();
    touch();
  }

  /// Replaces a temporary PIN (or changes one's own PIN). Other devices are signed out.
  Future<void> changePin(String currentPin, String newPin) async {
    final res = await api.changePin(currentPin, newPin);
    api.token = res['token'] as String;
    await tokens.write(api.token!);
    await _loadMe();
  }

  Future<void> refreshKiosks() => _loadMe();

  Future<void> _loadMe() async {
    if (config.isEmpty) await loadConfig();
    final me = await api.me();
    user = (me['user'] as Map).cast<String, dynamic>();
    company = (me['company'] as Map).cast<String, dynamic>();
    kiosks = (me['kiosks'] as List).cast<Map<String, dynamic>>();
    Platforms.all = [for (final p in (me['platforms'] as List? ?? [])) Platform.fromJson((p as Map).cast())];
    notifyListeners();
  }

  /// Call on every user interaction to postpone the automatic sign-out.
  void touch() {
    if (!signedIn) return;
    _idleTimer?.cancel();
    _idleTimer = Timer(idle, () => signOut(notice: 'Session fermée après ${idle.inMinutes} minutes d’inactivité.'));
  }

  Future<void> signOut({String? notice}) async {
    try {
      if (api.token != null) await api.logout();
    } catch (_) {
      // Offline: the server session expires by itself.
    }
    this.notice = notice;
    await _clear();
  }

  Future<void> _clear() async {
    _idleTimer?.cancel();
    api.token = null;
    user = null;
    kiosks = [];
    Platforms.all = [];
    await tokens.clear();
    notifyListeners();
  }
}
