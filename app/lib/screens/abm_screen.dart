import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../models.dart';
import '../session.dart';
import '../ui.dart';

/// The company's ABMs, live: health, cash in the cassettes, withdrawals today.
/// Head office connects machines and sends them commands.
class AbmListScreen extends StatefulWidget {
  const AbmListScreen({super.key, required this.session});
  final Session session;
  @override
  State<AbmListScreen> createState() => _AbmListScreenState();
}

class _AbmListScreenState extends State<AbmListScreen> {
  late Future<List<Map<String, dynamic>>> _data = widget.session.api.abmDevices();
  void _reload() => setState(() => _data = widget.session.api.abmDevices());

  Future<void> _register() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => _RegisterDialog(session: widget.session),
    );
    if (ok == true) _reload();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: widget.session.isAdmin
          ? FloatingActionButton.extended(
              onPressed: _register,
              icon: const Icon(Icons.add_link),
              label: const Text('Connecter un GAB'),
            )
          : null,
      body: FutureBuilder(
        future: _data,
        builder: (context, snap) {
          if (snap.hasError) return Center(child: Text('${snap.error}'));
          if (!snap.hasData) return const Center(child: CircularProgressIndicator());
          final list = snap.data!;
          final ok = list.where((m) => m['health'] == 'OK').length;
          final cash = list.fold<int>(0, (s, m) => s + ((m['cashReported'] ?? m['cashLedger']) as int? ?? 0));
          final today = list.fold<int>(0, (s, m) => s + servedToday(m));
          return RefreshIndicator(
            onRefresh: () async => _reload(),
            child: ListView(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 96),
              children: [
                Constrained(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      HeroCard(
                        label: 'Cash dans les GAB',
                        amount: cash,
                        badge: Pill('$ok / ${list.length} en service', Colors.white),
                        lines: [("Retraits aujourd'hui", today)],
                      ),
                      const SizedBox(height: 16),
                      if (list.isEmpty)
                        const Card(
                          child: ListTile(
                            leading: Icon(Icons.atm),
                            title: Text('Aucun GAB connecté'),
                            subtitle: Text('Connectez un GAB pour suivre son état et ses retraits en direct.'),
                          ),
                        ),
                      for (final m in list) ...[
                        AbmCard(
                          machine: m,
                          onTap: () async {
                            await Navigator.push(
                              context,
                              MaterialPageRoute(
                                builder: (_) => AbmDetailScreen(session: widget.session, id: m['id'] as String),
                              ),
                            );
                            _reload();
                          },
                        ),
                        const SizedBox(height: 12),
                      ],
                    ],
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

/// One machine at a glance.
class AbmCard extends StatelessWidget {
  const AbmCard({super.key, required this.machine, required this.onTap});
  final Map<String, dynamic> machine;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final m = machine;
    final (label, color) = abmHealthLabel(m['health'] as String);
    final cash = (m['cashReported'] ?? m['cashLedger']) as int? ?? 0;
    final low = m['lowCashThreshold'] as int? ?? 500000;
    final faults = (m['faults'] as List? ?? []).cast<String>();
    final gap = m['cashGap'] as int?;
    return Card(
      clipBehavior: Clip.antiAlias,
      child: Semantics(
        button: true,
        label:
            '${m['kioskName']}, GAB ${m['serial']}, $label, cash ${formatXof(cash)}'
            '${faults.isEmpty ? '' : ', ${faults.join(', ')}'}',
        excludeSemantics: true,
        onTap: onTap,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const AccountAvatar(account: 'MACHINE_ABM', size: 44),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '${m['kioskName']}',
                            style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15.5),
                          ),
                          Text(
                            '${m['serial']} · ${m['commune']}',
                            style: const TextStyle(color: Brand.muted, fontSize: 12.5),
                          ),
                        ],
                      ),
                    ),
                    Pill(label, Color(color)),
                  ],
                ),
                const SizedBox(height: 14),
                Row(
                  children: [
                    Expanded(child: _Figure('Cash dans le GAB', formatXof(cash))),
                    Expanded(child: _Figure("Servi aujourd'hui", formatXof(servedToday(m)))),
                  ],
                ),
                const SizedBox(height: 10),
                ClipRRect(
                  borderRadius: BorderRadius.circular(6),
                  child: LinearProgressIndicator(
                    minHeight: 6,
                    value: (cash / (low * 4)).clamp(0, 1).toDouble(),
                    color: cash < low ? Brand.warning : Brand.accent,
                    backgroundColor: const Color(0xFFEDF0F3),
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  'Seuil d’alerte ${formatXof(low)} · dernier contact ${ago(m['lastSeenAt'] as String?)}',
                  style: const TextStyle(color: Brand.muted, fontSize: 12),
                ),
                for (final f in faults)
                  Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Row(
                      children: [
                        const Icon(Icons.error_outline, size: 18, color: Brand.danger),
                        const SizedBox(width: 6),
                        Expanded(
                          child: Text(f, style: const TextStyle(color: Brand.danger)),
                        ),
                      ],
                    ),
                  ),
                if (gap != null && gap != 0)
                  Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Text(
                      'Écart avec la comptabilité : ${formatXof(gap)}. S’il reste au prochain relevé, comptez le GAB.',
                      style: const TextStyle(color: Brand.warning),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Figure extends StatelessWidget {
  const _Figure(this.label, this.value);
  final String label;
  final String value;
  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(label, style: const TextStyle(color: Brand.muted, fontSize: 12.5)),
      const SizedBox(height: 2),
      Text(value, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
    ],
  );
}

/// A machine in detail: cassettes, figures, timeline; commands for head office.
class AbmDetailScreen extends StatefulWidget {
  const AbmDetailScreen({super.key, required this.session, required this.id});
  final Session session;
  final String id;
  @override
  State<AbmDetailScreen> createState() => _AbmDetailScreenState();
}

class _AbmDetailScreenState extends State<AbmDetailScreen> {
  late Future<Map<String, dynamic>> _data = widget.session.api.abmDevice(widget.id);
  void _reload() => setState(() => _data = widget.session.api.abmDevice(widget.id));

  Future<void> _command(String type) async {
    final messenger = ScaffoldMessenger.of(context);
    try {
      await widget.session.api.abmCommand(widget.id, type);
      messenger.showSnackBar(
        SnackBar(
          content: Text('Commande envoyée : ${abmCommandLabel(type)}. Le GAB l’exécute à son prochain contact.'),
        ),
      );
    } on ApiException catch (e) {
      messenger.showSnackBar(SnackBar(content: Text(e.friendly)));
    }
    _reload();
  }

  @override
  Widget build(BuildContext context) {
    final admin = widget.session.isAdmin;
    return Scaffold(
      appBar: AppBar(
        title: const Text('GAB'),
        actions: [IconButton(tooltip: 'Actualiser', onPressed: _reload, icon: const Icon(Icons.refresh))],
      ),
      body: FutureBuilder(
        future: _data,
        builder: (context, snap) {
          if (snap.hasError) return Center(child: Text('${snap.error}'));
          if (!snap.hasData) return const Center(child: CircularProgressIndicator());
          final m = snap.data!;
          final cassettes = (m['cassettes'] as List).cast<Map<String, dynamic>>();
          final events = (m['events'] as List).cast<Map<String, dynamic>>();
          final commands = (m['commands'] as List).cast<Map<String, dynamic>>();
          final inService = m['state'] == 'IN_SERVICE';
          return ListView(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
            children: [
              Constrained(
                maxWidth: 720,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    AbmCard(machine: m, onTap: _reload),
                    const SizedBox(height: 12),
                    Section(
                      title: 'Comptes',
                      children: [
                        _row('Cash compté par le GAB', m['cashReported'] as int?),
                        _row('Cash attendu (comptabilité)', m['cashLedger'] as int?),
                        _row('Dû par la banque', m['owedByBank'] as int?),
                      ],
                    ),
                    const SizedBox(height: 12),
                    Section(
                      title: "Aujourd'hui",
                      children: [
                        _row('Dépôts mobile money', m['codeDepositsToday'] as int?),
                        _row('Retraits mobile money', m['codeWithdrawalsToday'] as int?),
                        _row('dont libre-service (sans agent)', m['selfServiceToday'] as int?),
                        _row('Retraits par carte bancaire', m['dispensedToday'] as int?),
                      ],
                    ),
                    const SizedBox(height: 12),
                    Section(
                      title: 'Cassettes',
                      children: [
                        for (final c in cassettes)
                          ListTile(
                            contentPadding: EdgeInsets.zero,
                            leading: CircleAvatar(
                              backgroundColor: const Color(0xFFEDF0F3),
                              child: Text('${c['position']}'),
                            ),
                            title: Text('Billets de ${formatXof(c['denomination'] as int)}'),
                            subtitle: Text('${c['count']} billets'),
                            trailing: Text(
                              formatXof((c['denomination'] as int) * (c['count'] as int)),
                              style: const TextStyle(fontWeight: FontWeight.w600),
                            ),
                          ),
                        if (cassettes.isEmpty) const Text('Pas encore de relevé.'),
                      ],
                    ),
                    if (admin) ...[
                      const SizedBox(height: 12),
                      Section(
                        title: 'Commandes à distance',
                        children: [
                          const SizedBox(height: 6),
                          if (inService)
                            OutlinedButton.icon(
                              icon: const Icon(Icons.pause_circle_outline),
                              label: const Text('Mettre hors service'),
                              onPressed: () => _command('OUT_OF_SERVICE'),
                            )
                          else
                            FilledButton.icon(
                              icon: const Icon(Icons.play_circle_outline),
                              label: const Text('Remettre en service'),
                              onPressed: () => _command('IN_SERVICE'),
                            ),
                          const SizedBox(height: 8),
                          OutlinedButton.icon(
                            icon: const Icon(Icons.sync),
                            label: const Text("Demander l'état"),
                            onPressed: () => _command('SEND_STATUS'),
                          ),
                          const SizedBox(height: 8),
                          for (final c in commands.take(3))
                            Text(
                              '${DateFormat.Hm('fr').format(DateTime.parse(c['issuedAt'] as String).toLocal())} · '
                              '${abmCommandLabel(c['type'] as String)} · ${_status(c['status'] as String)}',
                              style: const TextStyle(color: Brand.muted, fontSize: 12.5),
                            ),
                          const SizedBox(height: 8),
                        ],
                      ),
                    ],
                    const SizedBox(height: 12),
                    Section(
                      title: 'Historique',
                      children: [
                        for (final e in events)
                          ListTile(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            leading: Text(
                              DateFormat.Hm('fr').format(DateTime.parse(e['at'] as String).toLocal()),
                              style: const TextStyle(color: Brand.muted),
                            ),
                            title: Text(abmEventLabel(e['kind'] as String)),
                            trailing: e['amount'] == null ? null : Text(formatXof(e['amount'] as int)),
                          ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Text(
                      '${m['model']} · n° ${m['serial']}',
                      textAlign: TextAlign.center,
                      style: const TextStyle(color: Brand.muted, fontSize: 12),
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

  String _status(String s) => switch (s) {
    'PENDING' => 'en attente',
    'SENT' => 'envoyée',
    'DONE' => 'exécutée',
    _ => 'refusée',
  };

  Widget _row(String label, int? v) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 6),
    child: Row(
      children: [
        Expanded(child: Text(label)),
        Text(v == null ? '—' : formatXof(v), style: const TextStyle(fontWeight: FontWeight.w600)),
      ],
    ),
  );
}

/// Head office connects a machine to a point; its key is shown once.
class _RegisterDialog extends StatefulWidget {
  const _RegisterDialog({required this.session});
  final Session session;
  @override
  State<_RegisterDialog> createState() => _RegisterDialogState();
}

class _RegisterDialogState extends State<_RegisterDialog> {
  String? _kioskId;
  final _serial = TextEditingController();
  final _model = TextEditingController();
  String? _error;
  String? _key;

  Future<void> _save() async {
    final abm = Platforms.active.where((p) => p.isAbm).firstOrNull;
    if (_kioskId == null || abm == null) {
      setState(() => _error = abm == null ? 'Activez d’abord une plateforme GAB' : 'Choisissez le point de vente');
      return;
    }
    try {
      final r = await widget.session.api.registerAbm({
        'kioskId': _kioskId,
        'platformCode': abm.code,
        'serial': _serial.text.trim().toUpperCase(),
        'model': _model.text.trim(),
      });
      setState(() => _key = r['key'] as String);
    } on ApiException catch (e) {
      setState(() => _error = e.statusCode == 400 ? 'Numéro de série : 4 à 40 lettres ou chiffres' : e.friendly);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_key != null) {
      return AlertDialog(
        title: const Text('GAB connecté'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Saisissez cette clé dans la passerelle du GAB. Elle ne sera plus affichée : '
              'en cas de perte, générez-en une nouvelle.',
            ),
            const SizedBox(height: 12),
            SelectableText(
              _key!,
              style: const TextStyle(fontFamily: 'monospace', fontWeight: FontWeight.w600),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Clipboard.setData(ClipboardData(text: _key!)),
            child: const Text('Copier'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(minimumSize: const Size(88, 44)),
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Terminé'),
          ),
        ],
      );
    }
    return AlertDialog(
      title: const Text('Connecter un GAB'),
      content: SizedBox(
        width: 380,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            DropdownButtonFormField<String>(
              initialValue: _kioskId,
              decoration: const InputDecoration(labelText: 'Point de vente'),
              items: [
                for (final k in widget.session.kiosks)
                  DropdownMenuItem(value: k['id'] as String, child: Text('${k['code']} · ${k['name']}')),
              ],
              onChanged: (v) => setState(() => _kioskId = v),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _serial,
              decoration: const InputDecoration(labelText: 'Numéro de série'),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _model,
              decoration: const InputDecoration(labelText: 'Modèle'),
            ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(_error!, style: const TextStyle(color: Brand.danger)),
              ),
          ],
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Annuler')),
        FilledButton(
          style: FilledButton.styleFrom(minimumSize: const Size(88, 44)),
          onPressed: _save,
          child: const Text('Connecter'),
        ),
      ],
    );
  }
}

/// Notes the machine took in or paid out today: agents' codes and bank cards.
int servedToday(Map<String, dynamic> m) =>
    (m['dispensedToday'] as int? ?? 0) +
    (m['codeDepositsToday'] as int? ?? 0) +
    (m['codeWithdrawalsToday'] as int? ?? 0);
