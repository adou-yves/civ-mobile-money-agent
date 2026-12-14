import 'package:material_ui/material_ui.dart';

import '../models.dart';
import '../session.dart';

/// Admin: staff accounts, roles, assignments, and access on/off.
class StaffScreen extends StatefulWidget {
  const StaffScreen({super.key, required this.session});
  final Session session;

  @override
  State<StaffScreen> createState() => _StaffScreenState();
}

class _StaffScreenState extends State<StaffScreen> {
  late Future<List<Map<String, dynamic>>> _data = widget.session.api.users();

  void _reload() => setState(() => _data = widget.session.api.users());

  String _scope(Map<String, dynamic> u) => switch (u['role']) {
    'ADMIN' => 'Tous les points',
    'SUPERVISOR' => 'Régions : ${(u['regions'] as List).join(', ')}',
    _ =>
      (u['kioskIds'] as List)
          .map(
            (id) =>
                widget.session.kiosks.where((k) => k['id'] == id).map((k) => k['code']).firstOrNull ?? '?',
          )
          .join(', '),
  };

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () async {
          final ok = await showDialog<bool>(
            context: context,
            builder: (_) => _NewUserDialog(session: widget.session),
          );
          if (ok == true) _reload();
        },
        icon: const Icon(Icons.person_add_alt),
        label: const Text('Ajouter'),
      ),
      body: FutureBuilder(
        future: _data,
        builder: (context, snap) {
          if (snap.hasError) return Center(child: Text('${snap.error}'));
          if (!snap.hasData) return const Center(child: CircularProgressIndicator());
          return ListView(
            padding: const EdgeInsets.only(bottom: 88),
            children: [
              for (final u in snap.data!)
                SwitchListTile(
                  secondary: CircleAvatar(child: Text((u['name'] as String).characters.first)),
                  title: Text('${u['name']} · ${roleLabel(u['role'] as String)}'),
                  subtitle: Text('${u['phone']} · ${_scope(u)}'),
                  value: u['active'] as bool,
                  onChanged: u['id'] == widget.session.user?['id']
                      ? null
                      : (v) async {
                          await widget.session.api.updateUser(u['id'] as String, {'active': v});
                          _reload();
                        },
                ),
            ],
          );
        },
      ),
    );
  }
}

class _NewUserDialog extends StatefulWidget {
  const _NewUserDialog({required this.session});
  final Session session;
  @override
  State<_NewUserDialog> createState() => _NewUserDialogState();
}

class _NewUserDialogState extends State<_NewUserDialog> {
  final _name = TextEditingController();
  final _phone = TextEditingController();
  final _pin = TextEditingController();
  String _role = 'AGENT';
  String? _kioskId;
  String? _region;
  String? _error;

  List<String> get _regions =>
      widget.session.kiosks.map((k) => k['region'] as String).toSet().toList()..sort();

  Future<void> _save() async {
    try {
      await widget.session.api.createUser({
        'name': _name.text.trim(),
        'phone': _phone.text.trim(),
        'pin': _pin.text.trim(),
        'role': _role,
        if (_role == 'AGENT' && _kioskId != null) 'kioskIds': [_kioskId],
        if (_role == 'SUPERVISOR' && _region != null) 'regions': [_region],
      });
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      setState(() => _error = '$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Nouveau membre'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: _name,
              decoration: const InputDecoration(labelText: 'Nom complet'),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _phone,
              keyboardType: TextInputType.phone,
              decoration: const InputDecoration(labelText: 'Téléphone (10 chiffres)'),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _pin,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(labelText: 'PIN provisoire (4 à 6 chiffres)'),
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              initialValue: _role,
              decoration: const InputDecoration(labelText: 'Rôle'),
              items: [
                for (final r in ['AGENT', 'SUPERVISOR', 'ADMIN'])
                  DropdownMenuItem(value: r, child: Text(roleLabel(r))),
              ],
              onChanged: (v) => setState(() => _role = v!),
            ),
            if (_role == 'AGENT') ...[
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                initialValue: _kioskId,
                decoration: const InputDecoration(labelText: 'Point de vente'),
                items: [
                  for (final k in widget.session.kiosks)
                    DropdownMenuItem(value: k['id'] as String, child: Text('${k['code']} · ${k['commune']}')),
                ],
                onChanged: (v) => setState(() => _kioskId = v),
              ),
            ],
            if (_role == 'SUPERVISOR') ...[
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                initialValue: _region,
                decoration: const InputDecoration(labelText: 'Région supervisée'),
                items: [for (final r in _regions) DropdownMenuItem(value: r, child: Text(r))],
                onChanged: (v) => setState(() => _region = v),
              ),
            ],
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
