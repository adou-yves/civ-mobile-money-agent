import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../kiosk_state.dart';
import '../models.dart';
import '../offline_queue.dart';
import '../session.dart';
import 'change_pin_screen.dart';
import 'reconcile_screen.dart';
import 'record_screen.dart';

/// One point of sale: what the agent sees all day, and what a manager sees
/// when opening a point from the network view.
class KioskScreen extends StatefulWidget {
  const KioskScreen({super.key, required this.session, required this.prefs, required this.kiosk});
  final Session session;
  final SharedPreferences prefs;
  final Map<String, dynamic> kiosk;

  @override
  State<KioskScreen> createState() => _KioskScreenState();
}

class _KioskScreenState extends State<KioskScreen> {
  late final KioskState state = KioskState(
    api: widget.session.api,
    queue: OfflineQueue(widget.prefs, widget.kiosk['id'] as String),
    kiosk: widget.kiosk,
  );

  @override
  void initState() {
    super.initState();
    _refresh();
  }

  Future<void> _refresh() async {
    try {
      await state.refresh();
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
    }
  }

  @override
  Widget build(BuildContext context) {
    final k = widget.kiosk;
    final isAgent = !widget.session.isAdmin;
    return ListenableBuilder(
      listenable: state,
      builder: (context, _) => Scaffold(
        appBar: AppBar(
          title: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(k['name'] as String),
              Text('${k['code']} · ${k['commune']}', style: Theme.of(context).textTheme.bodySmall),
            ],
          ),
          actions: [
            if (state.pendingCount > 0)
              Padding(
                padding: const EdgeInsets.only(right: 4),
                child: Chip(label: Text('${state.pendingCount} en attente')),
              ),
            IconButton(
              tooltip: 'Synchroniser',
              icon: Icon(state.online ? Icons.cloud_done : Icons.cloud_off),
              onPressed: _refresh,
            ),
            if (isAgent)
              PopupMenuButton<String>(
                tooltip: 'Menu',
                onSelected: (v) => v == 'pin'
                    ? Navigator.push(
                        context,
                        MaterialPageRoute(builder: (_) => ChangePinScreen(session: widget.session)),
                      )
                    : widget.session.signOut(),
                itemBuilder: (_) => const [
                  PopupMenuItem(value: 'pin', child: Text('Changer mon code PIN')),
                  PopupMenuItem(value: 'out', child: Text('Déconnexion')),
                ],
              ),
          ],
        ),
        body: RefreshIndicator(
          onRefresh: _refresh,
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              if (isAgent) Text('Bonjour ${widget.session.userName}', style: Theme.of(context).textTheme.titleMedium),
              if (!state.online)
                const Card(
                  child: ListTile(
                    leading: Icon(Icons.wifi_off),
                    title: Text('Hors ligne'),
                    subtitle: Text('Les opérations sont gardées sur le téléphone et envoyées dès le retour du réseau.'),
                  ),
                ),
              const SizedBox(height: 8),
              _BalanceGrid(balances: state.balances),
              if (state.rejected.isNotEmpty) ...[
                const SizedBox(height: 16),
                Text('Opérations refusées', style: Theme.of(context).textTheme.titleMedium),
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
              const SizedBox(height: 16),
              Text(
                "Opérations d'aujourd'hui (${state.operations.length})",
                style: Theme.of(context).textTheme.titleMedium,
              ),
              for (final o in state.operations.take(30)) _OperationTile(op: o),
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
                    style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(56)),
                    icon: const Icon(Icons.add),
                    label: const Text('Nouvelle opération'),
                    onPressed: () => Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => RecordScreen(state: state, isAdmin: widget.session.isAdmin),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(56)),
                    icon: const Icon(Icons.fact_check_outlined),
                    label: const Text('Clôture du jour'),
                    onPressed: () =>
                        Navigator.push(context, MaterialPageRoute(builder: (_) => ReconcileScreen(state: state))),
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

class _BalanceGrid extends StatelessWidget {
  const _BalanceGrid({required this.balances});
  final Map<String, int> balances;

  @override
  Widget build(BuildContext context) {
    final items = [for (final a in balances.keys) (a, accountLabel(a), Color(accountColor(a)))];
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      children: [
        for (final (account, label, color) in items)
          SizedBox(
            width: 168,
            child: Card(
              margin: EdgeInsets.zero,
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        CircleAvatar(backgroundColor: color, radius: 6),
                        const SizedBox(width: 6),
                        Flexible(child: Text(label, overflow: TextOverflow.ellipsis)),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      balances[account] == null ? '—' : formatXof(balances[account]!),
                      style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w600),
                    ),
                  ],
                ),
              ),
            ),
          ),
      ],
    );
  }
}

class _OperationTile extends StatelessWidget {
  const _OperationTile({required this.op});
  final Map<String, dynamic> op;

  @override
  Widget build(BuildContext context) {
    final type = op['type'] as String;
    final operator = Platforms.byCode(op['operator'] as String?);
    final time = DateFormat.Hm('fr').format(DateTime.parse(op['occurredAt'] as String));
    final incoming = OperationType.values.where((t) => t.code == type).firstOrNull?.incoming ?? false;
    return ListTile(
      dense: true,
      leading: CircleAvatar(
        radius: 16,
        backgroundColor: operator == null ? Colors.grey : Color(operator.color),
        child: Icon(incoming ? Icons.south_west : Icons.north_east, size: 16, color: Colors.white),
      ),
      title: Text('${operationLabel(type)} · ${operator?.name ?? 'Espèces'}'),
      subtitle: Text('$time · ${op['recordedByName'] ?? ''}${op['kycRequired'] == true ? ' · pièce relevée' : ''}'),
      trailing: Text(formatXof(op['amount'] as int)),
    );
  }
}
