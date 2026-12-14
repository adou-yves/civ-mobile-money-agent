import 'package:material_ui/material_ui.dart';

import '../app_state.dart';
import '../models.dart';

/// End-of-day close: the agent counts the drawer and reads each operator's
/// balance; the backend compares with what the ledger expects.
class ReconcileScreen extends StatefulWidget {
  const ReconcileScreen({super.key, required this.state});
  final AppState state;

  @override
  State<ReconcileScreen> createState() => _ReconcileScreenState();
}

class _ReconcileScreenState extends State<ReconcileScreen> {
  final _controllers = <String, TextEditingController>{
    'CASH': TextEditingController(),
    for (final o in Operator.values) o.floatAccount: TextEditingController(),
  };
  Map<String, dynamic>? _result;
  String? _error;
  bool _busy = false;

  String _label(String account) => account == 'CASH'
      ? 'Caisse (espèces)'
      : Operator.values.firstWhere((o) => o.floatAccount == account).label;

  Map<String, int> get _counted => {
    for (final e in _controllers.entries)
      if (int.tryParse(e.value.text.replaceAll(RegExp(r'\s'), '')) != null)
        e.key: int.parse(e.value.text.replaceAll(RegExp(r'\s'), '')),
  };

  Future<void> _submit({required bool post}) async {
    setState(() => _busy = true);
    try {
      await widget.state.refresh(); // send pending operations first
      final r = await widget.state.api.reconcile(_counted, post: post);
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
    final lines = (_result?['lines'] as List?) ?? [];
    return Scaffold(
      appBar: AppBar(title: const Text('Clôture du jour')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          const Text(
            'Saisissez les montants comptés en caisse et lus sur chaque compte opérateur.',
          ),
          const SizedBox(height: 16),
          for (final e in _controllers.entries)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: TextField(
                controller: e.value,
                keyboardType: TextInputType.number,
                decoration: InputDecoration(
                  labelText: _label(e.key),
                  suffixText: 'F CFA',
                ),
              ),
            ),
          FilledButton(
            onPressed: _busy ? null : () => _submit(post: false),
            child: const Text('Comparer'),
          ),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(top: 16),
              child: Text(_error!),
            ),
          if (_result != null) ...[
            const SizedBox(height: 16),
            for (final l in lines)
              ListTile(
                title: Text(_label(l['account'] as String)),
                subtitle: Text(
                  'Attendu ${formatXof(l['expected'] as int)} · compté ${formatXof(l['counted'] as int)}',
                ),
                trailing: Text(
                  formatXof(l['variance'] as int),
                  style: TextStyle(
                    color: (l['variance'] as int) == 0
                        ? Colors.green
                        : Colors.red,
                  ),
                ),
              ),
            if (_result!['balanced'] != true && _result!['posted'] != true)
              OutlinedButton(
                onPressed: _busy ? null : () => _submit(post: true),
                child: const Text('Valider les écarts'),
              ),
            if (_result!['posted'] == true) const Text('Écarts enregistrés.'),
          ],
        ],
      ),
    );
  }
}
