import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';

/// The signed-in user and their company. The token is kept on the device so the
/// agent stays signed in across restarts until it expires.
class Session extends ChangeNotifier {
  Session(this.api, this.prefs) {
    api.token = prefs.getString(_tokenKey);
  }

  static const _tokenKey = 'session_token';
  final Api api;
  final SharedPreferences prefs;

  Map<String, dynamic>? user;
  Map<String, dynamic>? company;
  List<Map<String, dynamic>> kiosks = [];

  bool get signedIn => user != null;
  String get role => user?['role'] as String? ?? '';
  bool get isAdmin => role == 'ADMIN';
  bool get isManager => role == 'ADMIN' || role == 'SUPERVISOR';
  String get userName => user?['name'] as String? ?? '';

  /// Restores a saved session; returns false if there is none or it expired.
  Future<bool> restore() async {
    if (api.token == null) return false;
    try {
      await _loadMe();
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<void> signIn(String phone, String pin) async {
    final res = await api.login(phone, pin);
    api.token = res['token'] as String;
    await prefs.setString(_tokenKey, api.token!);
    await _loadMe();
  }

  Future<void> refreshKiosks() => _loadMe();

  Future<void> _loadMe() async {
    final me = await api.me();
    user = (me['user'] as Map).cast<String, dynamic>();
    company = (me['company'] as Map).cast<String, dynamic>();
    kiosks = (me['kiosks'] as List).cast<Map<String, dynamic>>();
    notifyListeners();
  }

  Future<void> signOut() async {
    api.token = null;
    user = null;
    kiosks = [];
    await prefs.remove(_tokenKey);
    notifyListeners();
  }
}
