import 'package:material_ui/material_ui.dart';

import '../models.dart';
import '../session.dart';

/// The day across the network: activity, holdings per platform (including ABMs), alerts and regions.
class DashboardScreen extends StatefulWidget {
  const DashboardScreen({super.key, required this.session});
  final Session session;

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  late Future<Map<String, dynamic>> _data = widget.session.api.dashboard(today());

  @override
  Widget build(BuildContext context) {
    return FutureBuilder(
      future: _data,
      builder: (context, snap) {
        if (snap.hasError) return Center(child: Text('${snap.error}'));
        if (!snap.hasData) return const Center(child: CircularProgressIndicator());
        final d = snap.data!;
        final total = (d['total'] as Map).cast<String, dynamic>();
        final holdings = (d['holdings'] as Map).cast<String, dynamic>();
        final byOperator = (d['byOperator'] as Map).cast<String, dynamic>();
        // Points are in Abidjan for now, so the breakdown is by commune.
        final byArea = ((d['byCommune'] ?? d['byRegion']) as Map).cast<String, dynamic>();
        final alerts = (d['alerts'] as List).cast<Map<String, dynamic>>();
        final inactive = (d['inactivePoints'] as List).cast<String>();
        final points = d['points'] as List;
        final theme = Theme.of(context);
        return RefreshIndicator(
          onRefresh: () async => setState(() => _data = widget.session.api.dashboard(today())),
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Text("Aujourd'hui · ${points.length} points de vente", style: theme.textTheme.titleMedium),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  _Kpi('Opérations', '${total['operations']}', Icons.receipt_long),
                  _Kpi('Dépôts', formatXof(total['cashIn'] as int), Icons.south_west),
                  _Kpi('Retraits', formatXof(total['cashOut'] as int), Icons.north_east),
                  if (Platforms.active.any((p) => p.isAbm))
                    _Kpi('Retraits GAB', formatXof(total['abmDispensed'] as int? ?? 0), Icons.atm),
                  _Kpi('Commissions estimées', formatXof(total['commission'] as int), Icons.payments_outlined),
                ],
              ),
              const SizedBox(height: 20),
              Text('Alertes (${alerts.length})', style: theme.textTheme.titleMedium),
              if (alerts.isEmpty)
                const ListTile(leading: Icon(Icons.check_circle_outline), title: Text('Aucune alerte')),
              for (final a in alerts)
                ListTile(
                  dense: true,
                  leading: Icon(Icons.warning_amber, color: theme.colorScheme.error),
                  title: Text('${a['code']} · ${accountLabel(a['account'] as String)} bas'),
                  subtitle: Text('${formatXof(a['balance'] as int)} (seuil ${formatXof(a['threshold'] as int)})'),
                ),
              if (inactive.isNotEmpty)
                ListTile(
                  dense: true,
                  leading: const Icon(Icons.schedule),
                  title: const Text("Sans activité aujourd'hui"),
                  subtitle: Text(inactive.join(', ')),
                ),
              const SizedBox(height: 20),
              Text('Par plateforme', style: theme.textTheme.titleMedium),
              _Table(
                header: const ['Plateforme', 'Solde total', 'Opérations', 'Dépôts', 'Retraits'],
                rows: [
                  for (final p in Platforms.active.where((p) => !p.isAbm))
                    [
                      p.name,
                      formatXof(holdings[p.floatAccount] as int? ?? 0),
                      '${byOperator[p.code]?['operations'] ?? 0}',
                      formatXof(byOperator[p.code]?['cashIn'] as int? ?? 0),
                      formatXof(byOperator[p.code]?['cashOut'] as int? ?? 0),
                    ],
                  ['Espèces (toutes caisses)', formatXof(holdings['CASH'] as int), '', '', ''],
                ],
              ),
              for (final p in Platforms.active.where((p) => p.isAbm)) ...[
                const SizedBox(height: 20),
                Text('${p.name} (guichets automatiques)', style: theme.textTheme.titleMedium),
                _Table(
                  header: const ['Cash dans les GAB', 'Distribué aujourd\'hui', 'À recevoir de la banque'],
                  rows: [
                    [
                      formatXof(holdings[p.machineAccount] as int? ?? 0),
                      formatXof(byOperator[p.code]?['abmDispensed'] as int? ?? 0),
                      formatXof(holdings[p.floatAccount] as int? ?? 0),
                    ],
                  ],
                ),
              ],
              const SizedBox(height: 20),
              Text('Par commune', style: theme.textTheme.titleMedium),
              _Table(
                header: const ['Commune', 'Points', 'Opérations', 'Dépôts', 'Retraits'],
                rows: [
                  for (final e in byArea.entries)
                    [
                      e.key,
                      '${e.value['points']}',
                      '${e.value['operations']}',
                      formatXof(e.value['cashIn'] as int),
                      formatXof(e.value['cashOut'] as int),
                    ],
                ],
              ),
            ],
          ),
        );
      },
    );
  }
}

class _Kpi extends StatelessWidget {
  const _Kpi(this.label, this.value, this.icon);
  final String label;
  final String value;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return SizedBox(
      width: 200,
      child: Card(
        margin: EdgeInsets.zero,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Icon(icon, size: 16, color: theme.colorScheme.primary),
                  const SizedBox(width: 6),
                  Text(label, style: theme.textTheme.bodySmall),
                ],
              ),
              const SizedBox(height: 6),
              Text(value, style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w600)),
            ],
          ),
        ),
      ),
    );
  }
}

class _Table extends StatelessWidget {
  const _Table({required this.header, required this.rows});
  final List<String> header;
  final List<List<String>> rows;

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: DataTable(
        columnSpacing: 20,
        columns: [for (final (i, h) in header.indexed) DataColumn(label: Text(h), numeric: i > 0)],
        rows: [
          for (final r in rows) DataRow(cells: [for (final c in r) DataCell(Text(c))]),
        ],
      ),
    );
  }
}
