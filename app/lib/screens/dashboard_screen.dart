import 'package:material_ui/material_ui.dart';

import '../models.dart';
import '../session.dart';
import '../ui.dart';
import 'abm_screen.dart';
import 'settings_screen.dart';
import 'transfers_screen.dart';

/// Head office home: what the network holds, the day's activity, what needs attention.
class DashboardScreen extends StatefulWidget {
  const DashboardScreen({super.key, required this.session, this.onOpenTab});
  final Session session;

  /// Switches the shell to another tab (points, ABMs...).
  final void Function(int tab)? onOpenTab;

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  late Future<(Map<String, dynamic>, List<Map<String, dynamic>>)> _data = _load();

  Future<(Map<String, dynamic>, List<Map<String, dynamic>>)> _load() async =>
      (await widget.session.api.dashboard(today()), await widget.session.api.abmDevices());

  void _push(Widget page) => Navigator.push(context, MaterialPageRoute(builder: (_) => page));

  @override
  Widget build(BuildContext context) {
    return FutureBuilder(
      future: _data,
      builder: (context, snap) {
        if (snap.hasError) return Center(child: Text('${snap.error}'));
        if (!snap.hasData) return const Center(child: CircularProgressIndicator());
        final (d, machines) = snap.data!;
        final total = (d['total'] as Map).cast<String, dynamic>();
        final holdings = (d['holdings'] as Map).cast<String, int>();
        final byOperator = (d['byOperator'] as Map).cast<String, dynamic>();
        final byArea = ((d['byCommune'] ?? d['byRegion']) as Map).cast<String, dynamic>();
        // Machine cash alerts come from the machines themselves, below.
        final alerts = (d['alerts'] as List)
            .cast<Map<String, dynamic>>()
            .where((a) => !(a['account'] as String).startsWith('MACHINE_'))
            .toList();
        final machineAlerts = machines.where((m) => m['health'] != 'OK').toList();
        final inactive = (d['inactivePoints'] as List).cast<String>();
        final points = d['points'] as List;
        int sum(bool Function(String) f) => holdings.entries.where((e) => f(e.key)).fold(0, (a, e) => a + e.value);
        final wallets = sum((a) => a.startsWith('FLOAT_') && Platforms.byCode(a.substring(6))?.isAbm != true);
        final owed = sum((a) => a.startsWith('FLOAT_') && Platforms.byCode(a.substring(6))?.isAbm == true);
        final attention = alerts.length + machineAlerts.length;

        return RefreshIndicator(
          onRefresh: () async => setState(() => _data = _load()),
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
            children: [
              Constrained(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    HeroCard(
                      label: 'Valeur du réseau · ${points.length} points de vente',
                      amount: holdings.values.fold(0, (a, b) => a + b),
                      lines: [
                        ('Espèces', holdings['CASH'] ?? 0),
                        ('Mobile money', wallets),
                        if (machines.isNotEmpty) ('Dans les GAB', sum((a) => a.startsWith('MACHINE_'))),
                        if (machines.isNotEmpty) ('Dû par la banque', owed),
                      ],
                    ),
                    const SizedBox(height: 16),
                    Row(
                      children: [
                        QuickAction(
                          icon: Icons.swap_horiz,
                          label: 'Transfert',
                          onTap: () => _push(
                            Scaffold(
                              appBar: AppBar(title: const Text('Transferts')),
                              body: TransfersScreen(session: widget.session),
                            ),
                          ),
                        ),
                        QuickAction(
                          icon: Icons.storefront_outlined,
                          label: 'Points',
                          onTap: () => widget.onOpenTab?.call(1),
                        ),
                        QuickAction(icon: Icons.atm, label: 'GAB', onTap: () => widget.onOpenTab?.call(2)),
                        QuickAction(
                          icon: Icons.policy_outlined,
                          label: 'Journal',
                          onTap: () => _push(AuditScreen(session: widget.session)),
                        ),
                      ],
                    ),
                    const SizedBox(height: 16),
                    Section(
                      title: "Aujourd'hui",
                      children: [
                        Wrap(
                          spacing: 12,
                          runSpacing: 12,
                          children: [
                            _Kpi('Opérations', '${total['operations']}'),
                            _Kpi('Dépôts', formatXof(total['cashIn'] as int)),
                            _Kpi('Retraits', formatXof(total['cashOut'] as int)),
                            if (machines.isNotEmpty) ...[
                              _Kpi(
                                'Dépôts et retraits via GAB',
                                _share(
                                  total['viaMachine'] as int? ?? 0,
                                  (total['cashIn'] as int) + (total['cashOut'] as int),
                                ),
                              ),
                              _Kpi('Retraits carte GAB', formatXof(total['abmDispensed'] as int? ?? 0)),
                            ],
                            _Kpi('Commissions estimées', formatXof(total['commission'] as int)),
                          ],
                        ),
                        const SizedBox(height: 10),
                      ],
                    ),
                    const SizedBox(height: 12),
                    Section(
                      title: 'À surveiller',
                      trailing: attention == 0
                          ? const Pill('Tout va bien', Brand.accent)
                          : Pill('$attention', Brand.danger),
                      children: [
                        for (final m in machineAlerts)
                          _AlertRow(
                            icon: Icons.atm,
                            color: Color(abmHealthLabel(m['health'] as String).$2),
                            title: '${m['kioskName']} · GAB ${abmHealthLabel(m['health'] as String).$1.toLowerCase()}',
                            subtitle: [
                              ...(m['faults'] as List).cast<String>(),
                              'Cash ${formatXof((m['cashReported'] ?? m['cashLedger']) as int? ?? 0)}',
                            ].join(' · '),
                            onTap: () => _push(AbmDetailScreen(session: widget.session, id: m['id'] as String)),
                          ),
                        for (final a in alerts)
                          _AlertRow(
                            icon: Icons.account_balance_wallet_outlined,
                            color: Brand.warning,
                            title: '${a['code']} · ${accountLabel(a['account'] as String)} bas',
                            subtitle: '${formatXof(a['balance'] as int)} (seuil ${formatXof(a['threshold'] as int)})',
                            onTap: () => widget.onOpenTab?.call(1),
                          ),
                        if (inactive.isNotEmpty)
                          _AlertRow(
                            icon: Icons.schedule,
                            color: Brand.muted,
                            title: "Sans activité aujourd'hui",
                            subtitle: inactive.join(', '),
                          ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    Section(
                      title: 'Par plateforme',
                      children: [
                        for (final p in Platforms.active)
                          _Row(
                            leading: AccountAvatar(account: p.isAbm ? p.machineAccount : p.floatAccount),
                            title: p.name,
                            subtitle: p.isAbm
                                ? "${formatXof(byOperator[p.code]?['abmDispensed'] as int? ?? 0)} en retraits carte aujourd'hui"
                                : '${byOperator[p.code]?['operations'] ?? 0} opérations',
                            value: formatXof(holdings[p.isAbm ? p.machineAccount : p.floatAccount] ?? 0),
                          ),
                        _Row(
                          leading: const AccountAvatar(account: 'CASH'),
                          title: 'Espèces (toutes caisses)',
                          value: formatXof(holdings['CASH'] ?? 0),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    Section(
                      title: 'Par commune',
                      children: [
                        for (final e in byArea.entries)
                          _Row(
                            leading: CircleAvatar(
                              backgroundColor: const Color(0xFFE7F0F3),
                              child: Text(
                                e.key.substring(0, 2).toUpperCase(),
                                style: const TextStyle(color: Brand.primary, fontWeight: FontWeight.w700, fontSize: 13),
                              ),
                            ),
                            title: e.key,
                            subtitle: '${e.value['points']} point(s) · ${e.value['operations']} opérations',
                            value: formatXof((e.value['cashIn'] as int) + (e.value['cashOut'] as int)),
                            valueLabel: 'volume',
                          ),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

class _Kpi extends StatelessWidget {
  const _Kpi(this.label, this.value);
  final String label;
  final String value;
  @override
  Widget build(BuildContext context) => Container(
    width: 168,
    padding: const EdgeInsets.all(12),
    decoration: BoxDecoration(color: Brand.background, borderRadius: BorderRadius.circular(14)),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: const TextStyle(color: Brand.muted, fontSize: 12.5)),
        const SizedBox(height: 4),
        FittedBox(
          fit: BoxFit.scaleDown,
          child: Text(value, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 17)),
        ),
      ],
    ),
  );
}

class _AlertRow extends StatelessWidget {
  const _AlertRow({required this.icon, required this.color, required this.title, required this.subtitle, this.onTap});
  final IconData icon;
  final Color color;
  final String title;
  final String subtitle;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) => ListTile(
    contentPadding: EdgeInsets.zero,
    onTap: onTap,
    leading: Container(
      width: 40,
      height: 40,
      decoration: BoxDecoration(color: color.withValues(alpha: 0.14), shape: BoxShape.circle),
      child: Icon(icon, color: color, size: 20),
    ),
    title: Text(title, style: const TextStyle(fontWeight: FontWeight.w600)),
    subtitle: Text(subtitle),
    trailing: onTap == null ? null : const Icon(Icons.chevron_right),
  );
}

class _Row extends StatelessWidget {
  const _Row({required this.leading, required this.title, required this.value, this.subtitle, this.valueLabel});
  final Widget leading;
  final String title;
  final String? subtitle;
  final String value;
  final String? valueLabel;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 8),
    child: Row(
      children: [
        leading,
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(title, style: const TextStyle(fontWeight: FontWeight.w500)),
              if (subtitle != null) Text(subtitle!, style: const TextStyle(color: Brand.muted, fontSize: 12.5)),
            ],
          ),
        ),
        Column(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Text(value, style: const TextStyle(fontWeight: FontWeight.w700)),
            if (valueLabel != null) Text(valueLabel!, style: const TextStyle(color: Brand.muted, fontSize: 12)),
          ],
        ),
      ],
    ),
  );
}

String _share(int part, int whole) => whole == 0 ? '0 %' : '${(part * 100 / whole).round()} %';
