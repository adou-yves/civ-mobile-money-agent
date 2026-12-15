import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../api.dart';
import '../models.dart';
import '../session.dart';
import '../ui.dart';
import 'kiosk_screen.dart';

/// Every point of sale with its cash, floats and alerts. Tap to open it;
/// head office edits or closes a point with the pencil.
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

  Future<void> _addPoint([Map<String, dynamic>? kiosk]) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => PointDialog(session: widget.session, kiosk: kiosk),
    );
    if (ok == true) {
      await widget.session.refreshKiosks();
      _reload();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: widget.session.isAdmin
          ? FloatingActionButton.extended(
              onPressed: _addPoint,
              icon: const Icon(Icons.add_business),
              label: Text(widget.session.gabOnly ? 'Nouveau site' : 'Nouveau point'),
            )
          : null,
      body: FutureBuilder(
        future: _data,
        builder: (context, snap) {
          if (snap.hasError) return Center(child: Text('${snap.error}'));
          if (!snap.hasData) return const Center(child: CircularProgressIndicator());
          final points = (snap.data!['points'] as List).cast<Map<String, dynamic>>();
          final closed = (snap.data!['closedPoints'] as List? ?? []).cast<Map<String, dynamic>>();
          return ListView(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 96),
            children: [
              for (final p in points)
                Constrained(
                  child: Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: _PointCard(
                      point: p,
                      onOpen: () => _open(p),
                      onEdit: widget.session.isAdmin ? () => _addPoint((p['kiosk'] as Map).cast()) : null,
                    ),
                  ),
                ),
              if (closed.isNotEmpty)
                Constrained(
                  child: Section(
                    title: widget.session.gabOnly ? 'Sites fermés' : 'Points fermés',
                    children: [
                      for (final k in closed)
                        ListTile(
                          contentPadding: EdgeInsets.zero,
                          leading: const Icon(Icons.store_mall_directory_outlined, color: Brand.muted),
                          title: Text('${k['code']} · ${k['name']}'),
                          subtitle: Text('${k['commune']}, ${k['region']} · fermé'),
                          trailing: IconButton(
                            tooltip: 'Modifier',
                            icon: const Icon(Icons.edit_outlined),
                            onPressed: () => _addPoint(k),
                          ),
                        ),
                    ],
                  ),
                ),
            ],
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
  const _PointCard({required this.point, required this.onOpen, this.onEdit});
  final Map<String, dynamic> point;
  final VoidCallback onOpen;
  final VoidCallback? onEdit;

  @override
  Widget build(BuildContext context) {
    final k = point['kiosk'] as Map;
    final b = (point['balances'] as Map).cast<String, int>();
    final alerts = (point['alerts'] as List).cast<Map>();
    final day = point['day'] as Map;
    final total = b.values.fold(0, (a, v) => a + v);
    final commune = k['commune'] as String;
    return Semantics(
      container: true,
      button: true,
      label: 'Ouvrir ${k['name']}',
      onTap: onOpen,
      child: Card(
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onOpen,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 4, 12),
            child: Row(
              children: [
                CircleAvatar(
                  radius: 22,
                  backgroundColor: const Color(0xFFE7F0F3),
                  child: Text(
                    commune.substring(0, commune.length < 2 ? commune.length : 2).toUpperCase(),
                    style: const TextStyle(color: Brand.primary, fontWeight: FontWeight.w700),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('${k['name']}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15.5)),
                      Text(
                        '${k['code']} · $commune · ${day['operations']} opérations',
                        style: const TextStyle(color: Brand.muted, fontSize: 12.5),
                      ),
                      if (alerts.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(top: 6),
                          child: Wrap(
                            spacing: 6,
                            runSpacing: 4,
                            children: [
                              for (final a in alerts)
                                Pill('${accountLabel(a['account'] as String)} bas', Brand.warning),
                            ],
                          ),
                        ),
                    ],
                  ),
                ),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Text(formatXof(total), style: const TextStyle(fontWeight: FontWeight.w700)),
                    Text(
                      'Espèces ${formatXof(b['CASH'] ?? 0)}',
                      style: const TextStyle(color: Brand.muted, fontSize: 12),
                    ),
                  ],
                ),
                if (onEdit != null)
                  IconButton(tooltip: 'Modifier le point', icon: const Icon(Icons.edit_outlined), onPressed: onEdit)
                else
                  const SizedBox(width: 12),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Create a point of sale, or edit one (name, code, place) and close / reopen it.
class PointDialog extends StatefulWidget {
  const PointDialog({super.key, required this.session, this.kiosk});
  final Session session;
  final Map<String, dynamic>? kiosk;
  @override
  State<PointDialog> createState() => _PointDialogState();
}

class _PointDialogState extends State<PointDialog> {
  late final _k = widget.kiosk;
  late final _code = TextEditingController(text: _k?['code'] as String?);
  late final _name = TextEditingController(text: _k?['name'] as String?);
  late final _region = TextEditingController(text: _k?['region'] as String?);
  late final _commune = TextEditingController(text: _k?['commune'] as String?);
  late bool _active = _k?['active'] as bool? ?? true;
  String? _error;

  Future<void> _save() async {
    final body = {
      'code': _code.text.trim().toUpperCase(),
      'name': _name.text.trim(),
      'region': _region.text.trim(),
      'commune': _commune.text.trim(),
    };
    try {
      if (_k == null) {
        await widget.session.api.createKiosk(body);
      } else {
        await widget.session.api.updateKiosk(_k['id'] as String, {...body, 'active': _active});
      }
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (e) {
      setState(() => _error = e.statusCode == 409 ? 'Ce code est déjà utilisé' : e.friendly);
    } catch (e) {
      setState(() => _error = '$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(_k == null ? 'Nouveau point de vente' : 'Modifier le point'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              key: const Key('point-code'),
              controller: _code,
              decoration: const InputDecoration(labelText: 'Code (ex. ABJ-ABO-01)'),
            ),
            const SizedBox(height: 12),
            TextField(
              key: const Key('point-name'),
              controller: _name,
              decoration: const InputDecoration(labelText: 'Nom'),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _region,
              decoration: const InputDecoration(labelText: 'Région (ex. Abidjan)'),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _commune,
              decoration: const InputDecoration(labelText: 'Commune (ex. Abobo)'),
            ),
            if (_k != null)
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Point ouvert'),
                subtitle: const Text('Fermé : historique conservé, aucune nouvelle opération'),
                value: _active,
                onChanged: (v) => setState(() => _active = v),
              ),
            if (_error != null) Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
          ],
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Annuler')),
        FilledButton(onPressed: _save, child: Text(_k == null ? 'Créer' : 'Enregistrer')),
      ],
    );
  }
}
