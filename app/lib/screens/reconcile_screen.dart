import 'package:material_ui/material_ui.dart';

import '../kiosk_state.dart';
import '../models.dart';
import '../ui.dart';

/// End-of-day close: the agent counts the drawer, reads each wallet balance and
/// counts the ABM cassettes; the server compares with what the ledger expects.
/// Expected figures are shown only after counting, so the count stays blind.
class ReconcileScreen extends StatefulWidget {
  const ReconcileScreen({super.key, required this.state});
  final KioskState state;

  @override
  State<ReconcileScreen> createState() => _ReconcileScreenState();
}

class _ReconcileScreenState extends State<ReconcileScreen> {
  /// What can be counted or read: the drawer, wallet floats, cash in machines.
  /// What the bank owes for an ABM is settled by the bank, not counted.
  late final _accounts = widget.state.balances.keys.where((a) {
    // No drawer at a cash-free point: nothing to count unless cash is on the books.
    if (a == 'CASH') return widget.state.machine['cashPolicy'] != 'none' || widget.state.balances[a] != 0;
    if (a.startsWith('MACHINE_')) return true;
    return Platforms.byCode(a.substring(a.indexOf('_') + 1))?.isAbm != true;
  }).toList();
  late final _controllers = {for (final a in _accounts) a: TextEditingController()};
  Map<String, dynamic>? _result;
  String? _error;
  bool _busy = false;

  Map<String, int> get _counted => {
    for (final e in _controllers.entries)
      if (e.value.text.trim().isNotEmpty) e.key: parseAmount(e.value.text),
  };

  Future<void> _submit({required bool post}) async {
    setState(() => _busy = true);
    try {
      await widget.state.refresh(); // send pending operations first
      final r = await widget.state.api.reconcile(widget.state.kioskId, _counted, post: post);
      setState(() {
        _result = r;
        _error = null;
      });
      if (post) await widget.state.refresh();
    } catch (e) {
      setState(() => _error = 'Connexion requise pour la clôture ($e)');
    } finally {
      setState(() => _busy = false);
    }
  }

  @override
  void dispose() {
    for (final c in _controllers.values) {
      c.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final lines = ((_result?['lines'] as List?) ?? []).cast<Map<String, dynamic>>();
    final total = _result?['totalVariance'] as int? ?? 0;
    return Scaffold(
      appBar: AppBar(title: const Text('Clôture du jour')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
        children: [
          Constrained(
            maxWidth: 560,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text(
                  'Comptez la caisse, lisez le solde de chaque compte mobile money et comptez le cash des '
                  'cassettes du GAB. Laissez vide ce que vous ne comptez pas.',
                  style: TextStyle(color: Brand.muted),
                ),
                const SizedBox(height: 16),
                Section(
                  title: 'Montants comptés',
                  children: [
                    for (final a in _accounts)
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 6),
                        child: Row(
                          children: [
                            AccountAvatar(account: a, size: 36),
                            const SizedBox(width: 12),
                            Expanded(
                              child: TextField(
                                controller: _controllers[a],
                                keyboardType: TextInputType.number,
                                inputFormatters: [ThousandsFormatter()],
                                decoration: InputDecoration(labelText: accountLabel(a), suffixText: 'F CFA'),
                              ),
                            ),
                          ],
                        ),
                      ),
                    const SizedBox(height: 8),
                  ],
                ),
                const SizedBox(height: 16),
                FilledButton(onPressed: _busy ? null : () => _submit(post: false), child: const Text('Comparer')),
                if (_error != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 16),
                    child: Text(_error!, style: const TextStyle(color: Brand.danger)),
                  ),
                if (_result != null) ...[
                  const SizedBox(height: 16),
                  Section(
                    title: total == 0 ? 'Tout est juste' : 'Écart total ${formatXof(total)}',
                    trailing: Icon(
                      total == 0 ? Icons.check_circle : Icons.warning_amber,
                      color: total == 0 ? Brand.accent : Brand.warning,
                    ),
                    children: [
                      for (final l in lines)
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 8),
                          child: Row(
                            children: [
                              AccountAvatar(account: l['account'] as String, size: 32),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(accountLabel(l['account'] as String)),
                                    Text(
                                      'Attendu ${formatXof(l['expected'] as int)}',
                                      style: const TextStyle(color: Brand.muted, fontSize: 12.5),
                                    ),
                                  ],
                                ),
                              ),
                              Pill(
                                (l['variance'] as int) == 0 ? 'Juste' : formatXof(l['variance'] as int),
                                (l['variance'] as int) == 0 ? Brand.accent : Brand.danger,
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  if (_result!['closed'] == true)
                    const Text('Clôture enregistrée.', textAlign: TextAlign.center)
                  else
                    OutlinedButton(
                      onPressed: _busy ? null : () => _submit(post: true),
                      child: Text(total == 0 ? 'Clôturer la journée' : 'Clôturer et enregistrer les écarts'),
                    ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}
