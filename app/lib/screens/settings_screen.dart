import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../models.dart';
import '../session.dart';
import '../ui.dart';
import 'change_pin_screen.dart';

/// Head office settings: platforms (mobile money and ABM), security journal, own PIN.
class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key, required this.session});
  final Session session;

  @override
  Widget build(BuildContext context) => ListView(
    padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
    children: [
      Constrained(
        child: Section(
          title: 'Administration',
          children: [
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.hub_outlined),
              title: const Text('Plateformes'),
              subtitle: const Text('Orange Money, MTN, Moov, Wave, GAB / ABM… ajouter ou désactiver'),
              trailing: const Icon(Icons.chevron_right),
              onTap: () =>
                  Navigator.push(context, MaterialPageRoute(builder: (_) => PlatformsScreen(session: session))),
            ),
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.policy_outlined),
              title: const Text('Journal de sécurité'),
              subtitle: const Text('Connexions, échecs, blocages, modifications'),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => AuditScreen(session: session))),
            ),
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.lock_outline),
              title: const Text('Changer mon code PIN'),
              trailing: const Icon(Icons.chevron_right),
              onTap: () =>
                  Navigator.push(context, MaterialPageRoute(builder: (_) => ChangePinScreen(session: session))),
            ),
          ],
        ),
      ),
    ],
  );
}

class PlatformsScreen extends StatefulWidget {
  const PlatformsScreen({super.key, required this.session});
  final Session session;
  @override
  State<PlatformsScreen> createState() => _PlatformsScreenState();
}

class _PlatformsScreenState extends State<PlatformsScreen> {
  Future<void> _edit([Platform? p]) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => _PlatformDialog(session: widget.session, platform: p),
    );
    if (ok == true) {
      await widget.session.refreshKiosks();
      setState(() {});
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Plateformes')),
    floatingActionButton: FloatingActionButton.extended(
      onPressed: _edit,
      icon: const Icon(Icons.add),
      label: const Text('Ajouter'),
    ),
    body: ListView(
      padding: const EdgeInsets.only(bottom: 88),
      children: [
        for (final p in Platforms.all)
          ListTile(
            leading: CircleAvatar(
              backgroundColor: Color(p.color),
              child: Icon(p.isAbm ? Icons.atm : Icons.phone_android, color: Colors.white),
            ),
            title: Text(p.name),
            subtitle: Text(
              '${p.code} · ${p.isAbm ? 'Guichet automatique (GAB / ABM)' : 'Mobile money'}'
              '${p.active ? '' : ' · désactivée'}',
            ),
            trailing: const Icon(Icons.edit_outlined),
            onTap: () => _edit(p),
          ),
      ],
    ),
  );
}

class _PlatformDialog extends StatefulWidget {
  const _PlatformDialog({required this.session, this.platform});
  final Session session;
  final Platform? platform;
  @override
  State<_PlatformDialog> createState() => _PlatformDialogState();
}

class _PlatformDialogState extends State<_PlatformDialog> {
  late final _p = widget.platform;
  late final _code = TextEditingController(text: _p?.code);
  late final _name = TextEditingController(text: _p?.name);
  late final _color = TextEditingController(text: _p?.colorHex ?? '#6A1B9A');
  late String _kind = _p?.kind ?? 'MOBILE_MONEY';
  late bool _active = _p?.active ?? true;
  String? _error;

  Future<void> _save() async {
    try {
      if (_p == null) {
        await widget.session.api.createPlatform({
          'code': _code.text.trim().toUpperCase(),
          'name': _name.text.trim(),
          'color': _color.text.trim(),
          'kind': _kind,
        });
      } else {
        await widget.session.api.updatePlatform(_p.code, {
          'name': _name.text.trim(),
          'color': _color.text.trim(),
          'active': _active,
        });
      }
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    }
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(_p == null ? 'Nouvelle plateforme' : _p.name),
    content: SingleChildScrollView(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (_p == null) ...[
            SegmentedButton<String>(
              segments: const [
                ButtonSegment(value: 'MOBILE_MONEY', label: Text('Mobile money'), icon: Icon(Icons.phone_android)),
                ButtonSegment(value: 'ABM', label: Text('GAB / ABM'), icon: Icon(Icons.atm)),
              ],
              selected: {_kind},
              onSelectionChanged: (s) => setState(() => _kind = s.first),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _code,
              decoration: const InputDecoration(labelText: 'Code (ex. DJAMO)'),
            ),
            const SizedBox(height: 12),
          ],
          TextField(
            controller: _name,
            decoration: const InputDecoration(labelText: 'Nom affiché'),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _color,
            decoration: const InputDecoration(labelText: 'Couleur (ex. #6A1B9A)'),
          ),
          if (_p != null)
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Active'),
              subtitle: const Text('Désactivée : les agents ne la voient plus, l’historique reste'),
              value: _active,
              onChanged: (v) => setState(() => _active = v),
            ),
          if (_error != null) Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
        ],
      ),
    ),
    actions: [
      TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Annuler')),
      FilledButton(onPressed: _save, child: const Text('Enregistrer')),
    ],
  );
}

/// What happened today: sign-ins, failed PINs, lockouts, edits, transfers.
class AuditScreen extends StatelessWidget {
  const AuditScreen({super.key, required this.session});
  final Session session;

  static const _labels = {
    'LOGIN': 'Connexion',
    'LOGOUT': 'Déconnexion',
    'LOGIN_FAILED': 'PIN erroné',
    'ACCOUNT_LOCKED': 'Compte bloqué',
    'LOGIN_BLOCKED': 'Tentative sur compte bloqué',
    'PIN_CHANGED': 'PIN changé',
    'PIN_RESET': 'PIN provisoire émis',
    'USER_CREATED': 'Membre ajouté',
    'USER_UPDATED': 'Membre modifié',
    'USER_DEACTIVATED': 'Accès coupé',
    'POINT_CREATED': 'Point créé',
    'POINT_UPDATED': 'Point modifié',
    'POINT_CLOSED': 'Point fermé',
    'POINT_REOPENED': 'Point rouvert',
    'PLATFORM_CREATED': 'Plateforme ajoutée',
    'PLATFORM_UPDATED': 'Plateforme modifiée',
    'TRANSFER': 'Transfert',
    'DAY_CLOSED': 'Clôture du jour',
  };

  static final _uuid = RegExp(r'^[0-9a-f]{8}-[0-9a-f]{4}-');

  static bool _alarm(String a) => a == 'LOGIN_FAILED' || a == 'ACCOUNT_LOCKED' || a == 'LOGIN_BLOCKED';

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Journal de sécurité')),
    body: FutureBuilder(
      future: session.api.audit(today()),
      builder: (context, snap) {
        if (snap.hasError) return Center(child: Text('${snap.error}'));
        if (!snap.hasData) return const Center(child: CircularProgressIndicator());
        final theme = Theme.of(context);
        return ListView(
          children: [
            for (final e in snap.data!)
              ListTile(
                dense: true,
                leading: Icon(
                  _alarm(e['action'] as String) ? Icons.gpp_maybe_outlined : Icons.check_circle_outline,
                  color: _alarm(e['action'] as String) ? theme.colorScheme.error : theme.colorScheme.primary,
                ),
                title: Text(
                  '${_labels[e['action']] ?? (e['action'] as String).replaceAll('OPERATION_', 'Opération ')}'
                  '${e['target'] != null && !_uuid.hasMatch(e['target'] as String) ? ' · ${e['target']}' : ''}',
                ),
                subtitle: Text(
                  '${DateFormat.Hm('fr').format(DateTime.parse(e['at'] as String))} · ${e['userName'] ?? '—'}'
                  '${e['ip'] != null ? ' · ${e['ip']}' : ''}',
                ),
              ),
          ],
        );
      },
    ),
  );
}
