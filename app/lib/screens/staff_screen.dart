import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../models.dart';
import '../session.dart';
import '../ui.dart';
import 'change_pin_screen.dart';

/// Head office: staff accounts, assignment to a point, access on/off, PIN reset.
class StaffScreen extends StatefulWidget {
  const StaffScreen({super.key, required this.session});
  final Session session;

  @override
  State<StaffScreen> createState() => _StaffScreenState();
}

class _StaffScreenState extends State<StaffScreen> {
  late Future<List<Map<String, dynamic>>> _data = widget.session.api.users();

  void _reload() => setState(() => _data = widget.session.api.users());

  String _scope(Map<String, dynamic> u) => u['role'] == 'ADMIN'
      ? 'Tous les points'
      : (u['kioskIds'] as List)
            .map((id) => widget.session.kiosks.where((k) => k['id'] == id).map((k) => k['code']).firstOrNull ?? '?')
            .join(', ');

  bool _locked(Map<String, dynamic> u) {
    final until = u['lockedUntil'] as String?;
    return until != null && DateTime.parse(until).isAfter(DateTime.now());
  }

  Future<void> _resetPin(Map<String, dynamic> u) async {
    final pin = await showDialog<String>(
      context: context,
      builder: (_) => _ResetPinDialog(user: u),
    );
    if (pin == null) return;
    try {
      await widget.session.api.resetPin(u['id'] as String, pin);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('PIN provisoire envoyé à ${u['name']} : il devra le changer à la connexion.')),
        );
      }
      _reload();
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      backgroundColor: Colors.transparent,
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
          final staff = snap.data!;
          return ListView(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 96),
            children: [
              Constrained(
                child: Section(
                  title: '${staff.length} personnes',
                  children: [
                    for (final u in staff)
                      ListTile(
                        contentPadding: EdgeInsets.zero,
                        leading: CircleAvatar(
                          backgroundColor: const Color(0xFFE7F0F3),
                          child: Text(
                            (u['name'] as String).characters.first,
                            style: const TextStyle(color: Brand.primary, fontWeight: FontWeight.w700),
                          ),
                        ),
                        title: Text('${u['name']} · ${roleLabel(u['role'] as String)}'),
                        subtitle: Wrap(
                          spacing: 6,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            Text('${u['phone']} · ${_scope(u)}'),
                            if (u['active'] != true) const _Tag('Accès coupé', Colors.grey),
                            if (_locked(u)) _Tag('Bloqué', theme.colorScheme.error),
                            if (u['mustChangePin'] == true) const _Tag('PIN provisoire', Colors.orange),
                          ],
                        ),
                        trailing: u['id'] == widget.session.user?['id']
                            ? null
                            : PopupMenuButton<String>(
                                tooltip: 'Actions',
                                onSelected: (v) async {
                                  if (v == 'pin') return _resetPin(u);
                                  await widget.session.api.updateUser(u['id'] as String, {'active': v == 'on'});
                                  _reload();
                                },
                                itemBuilder: (_) => [
                                  const PopupMenuItem(value: 'pin', child: Text('Nouveau PIN provisoire / débloquer')),
                                  if (u['active'] == true)
                                    const PopupMenuItem(value: 'off', child: Text('Couper l’accès'))
                                  else
                                    const PopupMenuItem(value: 'on', child: Text('Rétablir l’accès')),
                                ],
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
}

class _Tag extends StatelessWidget {
  const _Tag(this.text, this.color);
  final String text;
  final Color color;
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
    decoration: BoxDecoration(
      border: Border.all(color: color),
      borderRadius: BorderRadius.circular(8),
    ),
    child: Text(text, style: TextStyle(color: color, fontSize: 11)),
  );
}

class _ResetPinDialog extends StatefulWidget {
  const _ResetPinDialog({required this.user});
  final Map<String, dynamic> user;
  @override
  State<_ResetPinDialog> createState() => _ResetPinDialogState();
}

class _ResetPinDialogState extends State<_ResetPinDialog> {
  final _pin = TextEditingController();
  String? _error;

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text('PIN provisoire pour ${widget.user['name']}'),
    content: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        const Text('Le compte est débloqué et déconnecté de tous ses appareils. Communiquez ce code en personne.'),
        const SizedBox(height: 12),
        TextField(
          controller: _pin,
          keyboardType: TextInputType.number,
          maxLength: 6,
          decoration: InputDecoration(labelText: 'PIN provisoire (6 chiffres)', errorText: _error),
        ),
      ],
    ),
    actions: [
      TextButton(onPressed: () => Navigator.pop(context), child: const Text('Annuler')),
      FilledButton(
        onPressed: () {
          final problem = pinProblem(_pin.text);
          if (problem != null) return setState(() => _error = problem);
          Navigator.pop(context, _pin.text);
        },
        child: const Text('Valider'),
      ),
    ],
  );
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
  String? _error;

  Future<void> _save() async {
    final problem = pinProblem(_pin.text.trim());
    if (problem != null) return setState(() => _error = 'PIN : $problem');
    try {
      await widget.session.api.createUser({
        'name': _name.text.trim(),
        'phone': _phone.text.trim(),
        'pin': _pin.text.trim(),
        'role': _role,
        if (_role == 'AGENT' && _kioskId != null) 'kioskIds': [_kioskId],
      });
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (e) {
      setState(() => _error = e.message);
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
              maxLength: 6,
              decoration: const InputDecoration(
                labelText: 'PIN provisoire (6 chiffres)',
                helperText: 'À changer par la personne à sa première connexion',
              ),
            ),
            const SizedBox(height: 12),
            SegmentedButton<String>(
              segments: const [
                ButtonSegment(value: 'AGENT', label: Text('Agent'), icon: Icon(Icons.storefront)),
                ButtonSegment(value: 'ADMIN', label: Text('Siège'), icon: Icon(Icons.apartment)),
              ],
              selected: {_role},
              onSelectionChanged: (s) => setState(() => _role = s.first),
            ),
            if (_role == 'AGENT') ...[
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                initialValue: _kioskId,
                decoration: const InputDecoration(labelText: 'Point de vente'),
                items: [
                  for (final k in widget.session.kiosks.where((k) => k['active'] != false))
                    DropdownMenuItem(value: k['id'] as String, child: Text('${k['code']} · ${k['commune']}')),
                ],
                onChanged: (v) => setState(() => _kioskId = v),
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
