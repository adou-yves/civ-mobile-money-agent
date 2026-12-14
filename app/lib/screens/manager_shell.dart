import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../models.dart';
import '../session.dart';
import 'dashboard_screen.dart';
import 'points_screen.dart';
import 'settings_screen.dart';
import 'staff_screen.dart';
import 'transfers_screen.dart';

/// Head office: the network of points of sale, staff, platforms and security.
class ManagerShell extends StatefulWidget {
  const ManagerShell({super.key, required this.session, required this.prefs});
  final Session session;
  final SharedPreferences prefs;

  @override
  State<ManagerShell> createState() => _ManagerShellState();
}

class _ManagerShellState extends State<ManagerShell> {
  int _tab = 0;
  int _reload = 0;

  @override
  Widget build(BuildContext context) {
    final s = widget.session;
    final tabs = <(String, IconData, Widget)>[
      ('Tableau de bord', Icons.dashboard_outlined, DashboardScreen(key: ValueKey('d$_reload'), session: s)),
      (
        'Points de vente',
        Icons.storefront_outlined,
        PointsScreen(key: ValueKey('p$_reload'), session: s, prefs: widget.prefs),
      ),
      ('Transferts', Icons.swap_horiz, TransfersScreen(key: ValueKey('t$_reload'), session: s)),
      ('Équipe', Icons.group_outlined, StaffScreen(key: ValueKey('s$_reload'), session: s)),
      ('Réglages', Icons.settings_outlined, SettingsScreen(key: ValueKey('r$_reload'), session: s)),
    ];
    final tab = _tab.clamp(0, tabs.length - 1);
    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(s.company?['name'] as String? ?? ''),
            Text('${s.userName} · ${roleLabel(s.role)}', style: Theme.of(context).textTheme.bodySmall),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'Actualiser',
            icon: const Icon(Icons.refresh),
            onPressed: () => setState(() => _reload++),
          ),
          IconButton(tooltip: 'Déconnexion', icon: const Icon(Icons.logout), onPressed: () => s.signOut()),
        ],
      ),
      body: tabs[tab].$3,
      bottomNavigationBar: NavigationBar(
        selectedIndex: tab,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: [for (final t in tabs) NavigationDestination(icon: Icon(t.$2), label: t.$1)],
      ),
    );
  }
}
