import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:uuid/uuid.dart';

import '../models.dart';
import '../session.dart';
import '../ui.dart';

/// Rebalancing: move cash or an operator's float from one point to another.
class TransfersScreen extends StatefulWidget {
  const TransfersScreen({super.key, required this.session});
  final Session session;

  @override
  State<TransfersScreen> createState() => _TransfersScreenState();
}

class _TransfersScreenState extends State<TransfersScreen> {
  late Future<List<Map<String, dynamic>>> _data = widget.session.api.transfers(today());

  String _code(String id) =>
      widget.session.kiosks.where((k) => k['id'] == id).map((k) => k['code'] as String).firstOrNull ?? '?';

  Future<void> _new() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => _TransferDialog(session: widget.session),
    );
    if (ok == true) setState(() => _data = widget.session.api.transfers(today()));
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _new,
        icon: const Icon(Icons.swap_horiz),
        label: const Text('Nouveau transfert'),
      ),
      body: FutureBuilder(
        future: _data,
        builder: (context, snap) {
          if (snap.hasError) return Center(child: Text('${snap.error}'));
          if (!snap.hasData) return const Center(child: CircularProgressIndicator());
          final list = snap.data!;
          if (list.isEmpty) {
            return const Center(
              child: Padding(
                padding: EdgeInsets.all(24),
                child: Text(
                  "Aucun transfert aujourd'hui.\nUtilisez « Nouveau transfert » pour réapprovisionner un point.",
                  textAlign: TextAlign.center,
                ),
              ),
            );
          }
          return ListView(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 96),
            children: [
              Constrained(
                child: Section(
                  title: "Transferts d'aujourd'hui",
                  children: [
                    for (final t in list.reversed)
                      ListTile(
                        contentPadding: EdgeInsets.zero,
                        leading: AccountAvatar(account: t['account'] as String),
                        title: Text('${_code(t['fromKioskId'] as String)} → ${_code(t['toKioskId'] as String)}'),
                        subtitle: Text(
                          '${accountLabel(t['account'] as String)} · ${DateFormat.Hm('fr').format(DateTime.parse(t['createdAt'] as String).toLocal())}${t['note'] != null ? ' · ${t['note']}' : ''}',
                        ),
                        trailing: Text(
                          formatXof(t['amount'] as int),
                          style: const TextStyle(fontWeight: FontWeight.w700),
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

class _TransferDialog extends StatefulWidget {
  const _TransferDialog({required this.session});
  final Session session;
  @override
  State<_TransferDialog> createState() => _TransferDialogState();
}

class _TransferDialogState extends State<_TransferDialog> {
  String? _from;
  String? _to;
  String _account = 'FLOAT_ORANGE';
  final _amount = TextEditingController();
  final _note = TextEditingController();
  String? _error;

  Future<void> _save() async {
    final amount = int.tryParse(_amount.text.replaceAll(RegExp(r'\s'), ''));
    if (_from == null || _to == null || amount == null || amount <= 0) {
      setState(() => _error = 'Choisissez deux points et un montant');
      return;
    }
    try {
      await widget.session.api.transfer({
        'clientId': const Uuid().v4(),
        'fromKioskId': _from,
        'toKioskId': _to,
        'account': _account,
        'amount': amount,
        if (_note.text.trim().isNotEmpty) 'note': _note.text.trim(),
      });
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      setState(() => _error = '$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final points = [
      for (final k in widget.session.kiosks)
        DropdownMenuItem(value: k['id'] as String, child: Text('${k['code']} · ${k['commune']}')),
    ];
    return AlertDialog(
      title: const Text('Transfert entre points'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            DropdownButtonFormField<String>(
              initialValue: _from,
              decoration: const InputDecoration(labelText: 'Depuis'),
              items: points,
              onChanged: (v) => setState(() => _from = v),
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              initialValue: _to,
              decoration: const InputDecoration(labelText: 'Vers'),
              items: points,
              onChanged: (v) => setState(() => _to = v),
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              initialValue: _account,
              decoration: const InputDecoration(labelText: 'Compte'),
              items: [
                for (final a in ['CASH', for (final p in Platforms.active) ...p.accounts])
                  DropdownMenuItem(value: a, child: Text(accountLabel(a))),
              ],
              onChanged: (v) => setState(() => _account = v!),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _amount,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(labelText: 'Montant', suffixText: 'F CFA'),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _note,
              decoration: const InputDecoration(labelText: 'Motif (facultatif)'),
            ),
            if (_error != null) Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
          ],
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Annuler')),
        FilledButton(onPressed: _save, child: const Text('Transférer')),
      ],
    );
  }
}
