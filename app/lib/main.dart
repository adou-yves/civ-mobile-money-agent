import 'package:material_ui/material_ui.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'app_state.dart';
import 'offline_queue.dart';
import 'screens/home_screen.dart';

// Scaffold settings, passed at build time:
//   flutter run --dart-define=API_URL=http://10.0.2.2:3000 --dart-define=KIOSK_ID=<uuid>
// Sign-in (phone + OTP) will replace KIOSK_ID and AGENT_ID.
const apiUrl = String.fromEnvironment(
  'API_URL',
  defaultValue: 'http://localhost:3000',
);
const kioskId = String.fromEnvironment('KIOSK_ID');
const agentId = String.fromEnvironment('AGENT_ID', defaultValue: 'agent-dev');

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await initializeDateFormatting('fr');
  final prefs = await SharedPreferences.getInstance();
  final state = AppState(
    api: HttpKioskApi(baseUrl: apiUrl, kioskId: kioskId),
    queue: OfflineQueue(prefs),
    agentId: agentId,
  );
  runApp(AgentApp(state: state));
  state.refresh();
}

class AgentApp extends StatelessWidget {
  const AgentApp({super.key, required this.state});
  final AppState state;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Kiosque Mobile Money',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorSchemeSeed: const Color(0xFF0B6E4F),
        useMaterial3: true,
        // Large touch targets for use at a busy counter.
        visualDensity: VisualDensity.comfortable,
        inputDecorationTheme: const InputDecorationTheme(
          border: OutlineInputBorder(),
        ),
      ),
      home: HomeScreen(state: state),
    );
  }
}
