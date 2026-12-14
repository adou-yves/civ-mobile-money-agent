import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../kiosk_state.dart';
import '../models.dart';
import '../offline_queue.dart';
import '../session.dart';
import '../ui.dart';
import 'abm_screen.dart';
import 'change_pin_screen.dart';
import 'machine_order_screen.dart';
import 'reconcile_screen.dart';
import 'record_screen.dart';

/// One point of sale: what the agent sees all day, and what head office sees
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

  void _record({OperationType? type, Platform? platform}) => Navigator.push(
    context,
    MaterialPageRoute(
      builder: (_) => RecordScreen(state: state, isAdmin: widget.session.isAdmin, type: type, platform: platform),
    ),
  );

  /// Deposits and withdrawals go through the point's ABM when it can serve:
  /// the agent never touches the notes. Otherwise, counter cash as before.
  void _customer(String kind) {
    if (state.machineServes && state.machineFirst) {
      Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => MachineOrderScreen(state: state, kind: kind),
        ),
      ).then((_) => _refresh());
    } else {
      _record(type: kind == 'DEPOSIT' ? OperationType.cashIn : OperationType.cashOut);
    }
  }

  void _openOrder(Map<String, dynamic> o) => Navigator.push(
    context,
    MaterialPageRoute(
      builder: (_) => OrderScreen(state: state, order: o),
    ),
  ).then((_) => _refresh());

  @override
  Widget build(BuildContext context) {
    final k = widget.kiosk;
    final isAgent = !widget.session.isAdmin;
    return ListenableBuilder(
      listenable: state,
      builder: (context, _) {
        final b = state.balances;
        int sum(bool Function(String) f) => b.entries.where((e) => f(e.key)).fold(0, (a, e) => a + e.value);
        final wallets = sum((a) => a.startsWith('FLOAT_') && Platforms.byCode(a.substring(6))?.isAbm != true);
        final inMachines = sum((a) => a.startsWith('MACHINE_'));
        final hasAbm = state.machines.isNotEmpty || (b.keys.any((a) => a.startsWith('MACHINE_')) && inMachines > 0);
        return Scaffold(
          appBar: AppBar(
            toolbarHeight: 64,
            title: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(isAgent ? 'Bonjour ${widget.session.userName.split(' ').first}' : k['name'] as String),
                Text(
                  isAgent ? '${k['name']} · ${k['code']}' : '${k['code']} · ${k['commune']}',
                  style: const TextStyle(fontSize: 13, color: Brand.muted, fontWeight: FontWeight.w400),
                ),
              ],
            ),
            actions: [
              IconButton(
                tooltip: state.online ? 'Synchronisé' : 'Hors ligne, réessayer',
                icon: Icon(state.online ? Icons.cloud_done_outlined : Icons.cloud_off, color: Brand.primary),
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
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
              children: [
                Constrained(
                  maxWidth: 720,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      HeroCard(
                        label: 'Valeur du point',
                        amount: state.total,
                        badge: state.pendingCount > 0 ? Pill('${state.pendingCount} en attente', Colors.white) : null,
                        lines: [
                          ('Espèces', b['CASH'] ?? 0),
                          ('Mobile money', wallets),
                          if (hasAbm) ('Dans le GAB', inMachines),
                        ],
                      ),
                      const SizedBox(height: 16),
                      Row(
                        children: [
                          QuickAction(
                            icon: Icons.south_west,
                            label: 'Dépôt',
                            color: Brand.accent,
                            onTap: () => _customer('DEPOSIT'),
                          ),
                          QuickAction(
                            icon: Icons.north_east,
                            label: 'Retrait',
                            color: Brand.danger,
                            onTap: () => _customer('WITHDRAWAL'),
                          ),
                          QuickAction(icon: Icons.add, label: 'Autre', onTap: () => _record()),
                          QuickAction(
                            icon: Icons.fact_check_outlined,
                            label: 'Clôture',
                            onTap: () => Navigator.push(
                              context,
                              MaterialPageRoute(builder: (_) => ReconcileScreen(state: state)),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),
                      if (state.machines.isNotEmpty)
                        _MachineBanner(serves: state.machineServes, reason: state.machine['reason'] as String?),
                      const SizedBox(height: 12),
                      if (state.openOrders.isNotEmpty) ...[
                        Section(
                          title: 'Au GAB',
                          trailing: Text(
                            '${state.openOrders.length} en cours',
                            style: const TextStyle(color: Brand.muted),
                          ),
                          children: [for (final o in state.openOrders) _OrderRow(order: o, onTap: () => _openOrder(o))],
                        ),
                        const SizedBox(height: 12),
                      ],
                      if (!state.online) ...[
                        const Card(
                          child: ListTile(
                            leading: Icon(Icons.wifi_off, color: Brand.warning),
                            title: Text('Hors ligne'),
                            subtitle: Text('Les opérations restent sur le téléphone et partent au retour du réseau.'),
                          ),
                        ),
                        const SizedBox(height: 12),
                      ],
                      if (state.rejected.isNotEmpty) ...[
                        Section(
                          title: 'Opérations refusées',
                          children: [
                            for (final e in state.rejected.entries)
                              ListTile(
                                contentPadding: EdgeInsets.zero,
                                leading: const Icon(Icons.error_outline, color: Brand.danger),
                                title: Text(e.value),
                                trailing: IconButton(
                                  tooltip: 'Supprimer',
                                  icon: const Icon(Icons.delete_outline),
                                  onPressed: () => state.discard(e.key),
                                ),
                              ),
                          ],
                        ),
                        const SizedBox(height: 12),
                      ],
                      for (final m in state.machines) ...[
                        AbmCard(
                          machine: m,
                          onTap: () => Navigator.push(
                            context,
                            MaterialPageRoute(
                              builder: (_) => AbmDetailScreen(session: widget.session, id: m['id'] as String),
                            ),
                          ).then((_) => _refresh()),
                        ),
                        const SizedBox(height: 12),
                      ],
                      Section(
                        title: 'Mes comptes',
                        children: [
                          for (final e in b.entries)
                            if (e.key == 'CASH' || e.value != 0 || state.low.contains(e.key))
                              _AccountRow(account: e.key, amount: e.value, low: state.low.contains(e.key)),
                        ],
                      ),
                      const SizedBox(height: 12),
                      Section(
                        title: "Aujourd'hui",
                        trailing: Text(
                          '${state.operations.length} opérations',
                          style: const TextStyle(color: Brand.muted),
                        ),
                        children: [
                          if (state.operations.isEmpty)
                            const Padding(
                              padding: EdgeInsets.symmetric(vertical: 12),
                              child: Text('Aucune opération pour le moment.'),
                            ),
                          for (final o in state.operations.take(40)) _OperationRow(op: o),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

class _AccountRow extends StatelessWidget {
  const _AccountRow({required this.account, required this.amount, required this.low});
  final String account;
  final int amount;
  final bool low;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 8),
    child: Row(
      children: [
        AccountAvatar(account: account),
        const SizedBox(width: 12),
        Expanded(child: Text(accountLabel(account), style: const TextStyle(fontSize: 15))),
        if (low) const Padding(padding: EdgeInsets.only(right: 8), child: Pill('Bas', Brand.warning)),
        Text(formatXof(amount), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
      ],
    ),
  );
}

class _OperationRow extends StatelessWidget {
  const _OperationRow({required this.op});
  final Map<String, dynamic> op;

  @override
  Widget build(BuildContext context) {
    final type = op['type'] as String;
    final operator = Platforms.byCode(op['operator'] as String?);
    final time = DateFormat.Hm('fr').format(DateTime.parse(op['occurredAt'] as String).toLocal());
    final t = OperationType.values.where((x) => x.code == type).firstOrNull;
    // From the drawer's point of view: a deposit brings cash in, a withdrawal takes it out.
    final incoming = t?.incoming ?? false;
    final account = operator == null
        ? 'CASH'
        : operator.isAbm
        ? operator.machineAccount
        : operator.floatAccount;
    final viaMachine = op['viaMachine'] != null;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(
        children: [
          AccountAvatar(account: account),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '${operationLabel(type)} · ${operator?.name ?? 'Caisse'}',
                  style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w500),
                ),
                Text(
                  '$time · ${viaMachine ? 'au GAB · ' : ''}${op['recordedByName'] ?? ''}'
                  '${op['kycRequired'] == true ? ' · pièce relevée' : ''}',
                  style: const TextStyle(color: Brand.muted, fontSize: 12.5),
                ),
              ],
            ),
          ),
          Text(
            signedXof(op['amount'] as int, incoming),
            style: TextStyle(fontWeight: FontWeight.w600, color: incoming ? Brand.accent : const Color(0xFF14202B)),
          ),
        ],
      ),
    );
  }
}

/// Tells the agent where the customer's notes go today.
class _MachineBanner extends StatelessWidget {
  const _MachineBanner({required this.serves, required this.reason});
  final bool serves;
  final String? reason;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(12),
    decoration: BoxDecoration(
      color: serves ? const Color(0xFFE6F8F1) : const Color(0xFFFFF4E6),
      borderRadius: BorderRadius.circular(14),
    ),
    child: Row(
      children: [
        Icon(serves ? Icons.atm : Icons.warning_amber_rounded, color: serves ? Brand.accent : Brand.warning),
        const SizedBox(width: 10),
        Expanded(
          child: Text(
            serves
                ? 'Dépôts et retraits par le GAB : le client met ou retire ses billets avec un code, vous ne touchez pas aux espèces.'
                : '${machineReasonLabel(reason)} : dépôts et retraits au guichet en attendant.',
            style: const TextStyle(fontSize: 13.5),
          ),
        ),
      ],
    ),
  );
}

/// A deposit or withdrawal at the machine that still needs someone.
class _OrderRow extends StatelessWidget {
  const _OrderRow({required this.order, required this.onTap});
  final Map<String, dynamic> order;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final kind = order['kind'] as String;
    final wallet = Platforms.byCode(order['operator'] as String?);
    final (label, color) = orderStatusLabel(kind, order['status'] as String);
    final self = order['channel'] == 'SELF';
    final title =
        '${kind == 'DEPOSIT' ? 'Dépôt' : 'Retrait'} ${formatXof((order['amount'] as num).toInt())}'
        '${self ? ' · libre-service' : ''}';
    return Semantics(
      button: true,
      label: '$title, $label',
      excludeSemantics: true,
      onTap: onTap,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Row(
            children: [
              AccountAvatar(account: wallet?.floatAccount ?? 'CASH'),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title, style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w600)),
                    Text(
                      label,
                      style: TextStyle(color: Color(color), fontSize: 12.5, fontWeight: FontWeight.w600),
                    ),
                  ],
                ),
              ),
              if (order['code'] != null)
                Text(
                  order['code'] as String,
                  style: const TextStyle(fontWeight: FontWeight.w800, letterSpacing: 2, color: Brand.primary),
                ),
              const Icon(Icons.chevron_right, color: Brand.muted),
            ],
          ),
        ),
      ),
    );
  }
}
