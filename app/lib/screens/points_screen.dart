import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../models.dart';
import '../session.dart';
import 'kiosk_screen.dart';

/// Every visible point of sale with its cash, floats and alerts. Tap to open it.
class PointsScreen extends StatefulWidget {
  const PointsScreen({super.key, required this.session, required this.prefs});
  final Session session;
  final SharedPreferences prefs;

  @override
  State<PointsScreen> createState() => _PointsScreenState();
}

class _PointsScreenState extends State<PointsScreen> {
  late Future<Map<String, dynamic>> _data = widget.session.api.dashboard(today());

  void _reload() => setState(() => _data = widget.session.api.dashboard(today()));

  Future<void> _addPoint() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => _NewPointDialog(session: widget.session),
    );
    if (ok == true) {
      await widget.session.refreshKiosks();
      _reload();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      floatingActionButton: widget.session.isAdmin
          ? FloatingActionButton.extended(
              onPressed: _addPoint,
              icon: const Icon(Icons.add_business),
              label: const Text('Nouveau point'),
            )
          : null,
      body: FutureBuilder(
        future: _data,
        builder: (context, snap) {
          if (snap.hasError) return Center(child: Text('${snap.error}'));
          if (!snap.hasData) return const Center(child: CircularProgressIndicator());
          final points = (snap.data!['points'] as List).cast<Map<String, dynamic>>();
          return ListView(
            padding: const EdgeInsets.fromLTRB(12, 12, 12, 88),
            children: [for (final p in points) _PointCard(point: p, onOpen: () => _open(p))],
          );
        },
      ),
    );
  }

  Future<void> _open(Map<String, dynamic> p) async {
    await Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => KioskScreen(
          session: widget.session,
          prefs: widget.prefs,
          kiosk: (p['kiosk'] as Map).cast<String, dynamic>(),
        ),
      ),
    );
    _reload();
  }
}

class _PointCard extends StatelessWidget {
  const _PointCard({required this.point, required this.onOpen});
  final Map<String, dynamic> point;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context) {
    final k = point['kiosk'] as Map;
    final b = (point['balances'] as Map).cast<String, dynamic>();
    final alerts = (point['alerts'] as List).cast<Map>();
    final low = alerts.map((a) => a['account']).toSet();
    final day = point['day'] as Map;
    final theme = Theme.of(context);
    return Card(
      child: InkWell(
        onTap: onOpen,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      '${k['code']} · ${k['name']}',
                      style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w600),
                    ),
                  ),
                  if (alerts.isNotEmpty)
                    Chip(
                      avatar: Icon(Icons.warning_amber, size: 16, color: theme.colorScheme.error),
                      label: Text('${alerts.length} alerte${alerts.length > 1 ? 's' : ''}'),
                    ),
                ],
              ),
              Text(
                '${k['commune']}, ${k['region']} · ${day['operations']} opérations aujourd\'hui',
                style: theme.textTheme.bodySmall,
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [
                  for (final acc in ['CASH', for (final o in Operator.values) o.floatAccount])
                    Chip(
                      visualDensity: VisualDensity.compact,
                      backgroundColor: low.contains(acc) ? theme.colorScheme.errorContainer : null,
                      label: Text('${accountLabel(acc)} ${formatXof(b[acc] as int)}'),
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _NewPointDialog extends StatefulWidget {
  const _NewPointDialog({required this.session});
  final Session session;
  @override
  State<_NewPointDialog> createState() => _NewPointDialogState();
}

class _NewPointDialogState extends State<_NewPointDialog> {
  final _code = TextEditingController();
  final _name = TextEditingController();
  final _region = TextEditingController();
  final _commune = TextEditingController();
  String? _error;

  Future<void> _save() async {
    try {
      await widget.session.api.createKiosk({
        'code': _code.text.trim().toUpperCase(),
        'name': _name.text.trim(),
        'region': _region.text.trim(),
        'commune': _commune.text.trim(),
      });
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      setState(() => _error = '$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Nouveau point de vente'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: _code,
              decoration: const InputDecoration(labelText: 'Code (ex. KOR-CEN-01)'),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _name,
              decoration: const InputDecoration(labelText: 'Nom'),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _region,
              decoration: const InputDecoration(labelText: 'Région (ex. Poro)'),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _commune,
              decoration: const InputDecoration(labelText: 'Ville ou commune'),
            ),
            if (_error != null) Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
          ],
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Annuler')),
        FilledButton(onPressed: _save, child: const Text('Créer')),
      ],
    );
  }
}
