import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../models.dart';
import '../session.dart';
import '../ui.dart';
import 'abm_screen.dart';
import 'dashboard_screen.dart';
import 'points_screen.dart';
import 'settings_screen.dart';
import 'staff_screen.dart';

/// Head office: the network of points of sale (or GAB sites), staff, platforms and security.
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
      (
        'Accueil',
        Icons.home_outlined,
        DashboardScreen(key: ValueKey('d$_reload'), session: s, onOpenTab: (i) => setState(() => _tab = i)),
      ),
      (
        s.gabOnly ? 'Sites GAB' : 'Points de vente',
        s.gabOnly ? Icons.place_outlined : Icons.storefront_outlined,
        PointsScreen(key: ValueKey('p$_reload'), session: s, prefs: widget.prefs),
      ),
      ('GAB', Icons.atm, AbmListScreen(key: ValueKey('a$_reload'), session: s)),
      // GAB-only edition: no agents to manage.
      if (!s.gabOnly) ('Équipe', Icons.group_outlined, StaffScreen(key: ValueKey('s$_reload'), session: s)),
      ('Réglages', Icons.settings_outlined, SettingsScreen(key: ValueKey('r$_reload'), session: s)),
    ];
    final tab = _tab.clamp(0, tabs.length - 1);
    return Scaffold(
      appBar: AppBar(
        toolbarHeight: 64,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(tab == 0 ? (s.company?['name'] as String? ?? '') : tabs[tab].$1),
            Text(
              '${s.userName} · ${roleLabel(s.role)}',
              style: const TextStyle(fontSize: 13, color: Brand.muted, fontWeight: FontWeight.w400),
            ),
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
