import 'package:intl/date_symbol_data_local.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'screens/change_pin_screen.dart';
import 'screens/kiosk_screen.dart';
import 'screens/login_screen.dart';
import 'screens/manager_shell.dart';
import 'session.dart';

// Build-time setting:  flutter run --dart-define=API_URL=https://api.example.ci
const apiUrl = String.fromEnvironment('API_URL', defaultValue: 'http://localhost:3000');

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await initializeDateFormatting('fr');
  final prefs = await SharedPreferences.getInstance();
  final session = Session(Api(baseUrl: apiUrl), SecureTokenStore());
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
        title: 'Kiosque Mobile Money',
        debugShowCheckedModeBanner: false,
        theme: ThemeData(
          colorSchemeSeed: const Color(0xFF0B6E4F),
          useMaterial3: true,
          visualDensity: VisualDensity.comfortable,
          inputDecorationTheme: const InputDecorationTheme(border: OutlineInputBorder()),
        ),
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
