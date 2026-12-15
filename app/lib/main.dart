import 'package:flutter/foundation.dart' show kReleaseMode;
import 'package:intl/date_symbol_data_local.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'screens/change_pin_screen.dart';
import 'screens/kiosk_screen.dart';
import 'screens/login_screen.dart';
import 'screens/manager_shell.dart';
import 'session.dart';
import 'ui.dart';

// Build-time setting:  flutter run --dart-define=API_URL=https://api.example.ci
// API_URL=same-origin (web only): the server that serves the app is the API (local demo kit).
const apiSetting = String.fromEnvironment('API_URL', defaultValue: 'http://localhost:3000');
String get apiUrl => apiSetting == 'same-origin' ? Uri.base.origin : apiSetting;

/// A release build must talk to the API over HTTPS: PINs and balances never travel in clear.
/// Plain http is accepted only for this computer (localhost), as in the demo kit.
String? apiUrlProblem(String url, {required bool release}) {
  final uri = Uri.tryParse(url);
  if (uri == null || !uri.hasScheme || uri.host.isEmpty) return 'API_URL invalide : $url';
  if (!release || uri.scheme == 'https') return null;
  if (uri.scheme == 'http' && const ['localhost', '127.0.0.1'].contains(uri.host)) return null;
  return 'API_URL doit être en https:// dans une version de production ($url).';
}

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await initializeDateFormatting('fr');
  final problem = apiUrlProblem(apiUrl, release: kReleaseMode);
  if (problem != null) throw StateError(problem);
  final prefs = await SharedPreferences.getInstance();
  final session = Session(Api(baseUrl: apiUrl), SecureTokenStore());
  await session.loadConfig();
  await session.restore();
  runApp(KiosqueApp(session: session, prefs: prefs));
}

class KiosqueApp extends StatelessWidget {
  const KiosqueApp({super.key, required this.session, required this.prefs});
  final Session session;
  final SharedPreferences prefs;

  @override
  Widget build(BuildContext context) {
    return Listener(
      // Any touch keeps the session alive; 30 minutes without one signs out.
      onPointerDown: (_) => session.touch(),
      child: MaterialApp(
        title: 'Kiosque Express',
        debugShowCheckedModeBanner: false,
        theme: appTheme(),
        home: ListenableBuilder(
          listenable: session,
          builder: (context, _) {
            if (!session.signedIn) return LoginScreen(session: session);
            if (session.mustChangePin) return ChangePinScreen(session: session, firstTime: true);
            if (session.isAdmin) return ManagerShell(session: session, prefs: prefs);
            if (session.kiosks.isEmpty) return _NoKiosk(session: session);
            return KioskScreen(session: session, prefs: prefs, kiosk: session.kiosks.first);
          },
        ),
      ),
    );
  }
}

class _NoKiosk extends StatelessWidget {
  const _NoKiosk({required this.session});
  final Session session;
  @override
  Widget build(BuildContext context) => Scaffold(
    body: Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Text('Aucun point de vente ouvert ne vous est attribué. Contactez le siège.'),
          const SizedBox(height: 16),
          OutlinedButton(onPressed: () => session.signOut(), child: const Text('Déconnexion')),
        ],
      ),
    ),
  );
}
