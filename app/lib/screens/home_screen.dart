import 'package:material_ui/material_ui.dart';

import '../app_state.dart';
import '../models.dart';
import 'reconcile_screen.dart';
import 'record_screen.dart';

class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key, required this.state});
  final AppState state;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: state,
      builder: (context, _) => Scaffold(
        appBar: AppBar(
          title: const Text('Mon kiosque'),
          actions: [
            if (state.pendingCount > 0)
              Padding(
                padding: const EdgeInsets.only(right: 8),
                child: Chip(label: Text('${state.pendingCount} en attente')),
              ),
            IconButton(
              tooltip: 'Synchroniser',
              icon: Icon(state.online ? Icons.cloud_done : Icons.cloud_off),
              onPressed: state.refresh,
            ),
          ],
        ),
        body: RefreshIndicator(
          onRefresh: state.refresh,
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              if (!state.online)
                const Card(
                  child: ListTile(
                    leading: Icon(Icons.wifi_off),
                    title: Text('Hors ligne'),
                    subtitle: Text(
                      'Les opérations sont enregistrées et seront envoyées plus tard.',
                    ),
                  ),
                ),
              _BalanceTile(
                label: 'Caisse (espèces)',
                amount: state.balances['CASH'],
                color: Colors.green,
              ),
              for (final op in Operator.values)
                _BalanceTile(
                  label: op.label,
                  amount: state.balances[op.floatAccount],
                  color: Color(op.color),
                ),
              if (state.rejected.isNotEmpty) ...[
                const SizedBox(height: 16),
                Text(
                  'Opérations refusées',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                for (final e in state.rejected.entries)
                  ListTile(
                    leading: const Icon(Icons.error_outline, color: Colors.red),
                    title: Text(e.value),
                    trailing: IconButton(
                      tooltip: 'Supprimer',
                      icon: const Icon(Icons.delete_outline),
                      onPressed: () => state.discard(e.key),
                    ),
                  ),
              ],
            ],
          ),
        ),
        bottomNavigationBar: SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Row(
              children: [
                Expanded(
                  child: FilledButton.icon(
                    style: FilledButton.styleFrom(
                      minimumSize: const Size.fromHeight(56),
                    ),
                    icon: const Icon(Icons.add),
                    label: const Text('Nouvelle opération'),
                    onPressed: () => Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => RecordScreen(state: state),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                      minimumSize: const Size.fromHeight(56),
                    ),
                    icon: const Icon(Icons.fact_check_outlined),
                    label: const Text('Clôture du jour'),
                    onPressed: () => Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => ReconcileScreen(state: state),
                      ),
                    ),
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

class _BalanceTile extends StatelessWidget {
  const _BalanceTile({
    required this.label,
    required this.amount,
    required this.color,
  });
  final String label;
  final int? amount;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: ListTile(
        leading: CircleAvatar(backgroundColor: color, radius: 10),
        title: Text(label),
        trailing: Text(
          amount == null ? '—' : formatXof(amount!),
          style: Theme.of(context).textTheme.titleMedium,
        ),
      ),
    );
  }
}
