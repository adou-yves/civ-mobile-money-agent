import 'dart:async';

import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:uuid/uuid.dart';

import '../api.dart';
import '../kiosk_state.dart';
import '../models.dart';
import '../ui.dart';
import 'record_screen.dart' show idRequiredFromXof;

/// Deposit or withdrawal served by the point's ABM: the agent prepares it and
/// gives the customer a code; the machine takes or pays the notes. The agent
/// only handles the e-money.
class MachineOrderScreen extends StatefulWidget {
  const MachineOrderScreen({super.key, required this.state, required this.kind});
  final KioskState state;

  /// DEPOSIT or WITHDRAWAL.
  final String kind;

  @override
  State<MachineOrderScreen> createState() => _MachineOrderScreenState();
}

class _MachineOrderScreenState extends State<MachineOrderScreen> {
  final _form = GlobalKey<FormState>();
  final _clientId = const Uuid().v4();
  late Platform? _wallet = Platforms.active.where((p) => !p.isAbm).firstOrNull;
  final _amount = TextEditingController();
  final _phone = TextEditingController();
  final _ref = TextEditingController();
  final _idNumber = TextEditingController();
  String? _idType;
  bool _busy = false;
  String? _error;

  bool get _deposit => widget.kind == 'DEPOSIT';
  int get _amountValue => parseAmount(_amount.text);
  bool get _needsId => _amountValue >= idRequiredFromXof;
  int get _note => (widget.state.machine['smallestNote'] as num?)?.toInt() ?? 5000;

  @override
  void dispose() {
    for (final c in [_amount, _phone, _ref, _idNumber]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _create() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final order = await widget.state.api.createMachineOrder(widget.state.kioskId, {
        'clientId': _clientId,
        'kind': widget.kind,
        'operator': _wallet!.code,
        'amount': _amountValue,
        if (!_deposit) 'operatorRef': _ref.text.trim(),
        'customer': {
          'phone': _phone.text.trim(),
          if (_needsId) 'idType': _idType,
          if (_needsId) 'idNumber': _idNumber.text.trim(),
        },
      });
      if (!mounted) return;
      unawaited(widget.state.refresh());
      await Navigator.pushReplacement(
        context,
        MaterialPageRoute(
          builder: (_) => OrderScreen(state: widget.state, order: order),
        ),
      );
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    } catch (_) {
      setState(() => _error = 'Pas de réseau : le code ne peut être créé qu’en ligne.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    const label = TextStyle(fontSize: 13, color: Brand.muted, fontWeight: FontWeight.w600);
    final quick = _deposit ? const [5000, 10000, 25000, 50000, 100000] : const [10000, 20000, 50000, 100000];
    return Scaffold(
      appBar: AppBar(title: Text(_deposit ? 'Dépôt au GAB' : 'Retrait au GAB')),
      body: Form(
        key: _form,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
          children: [
            Constrained(
              maxWidth: 560,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _Steps(
                    steps: _deposit
                        ? const [
                            'Vous générez un code',
                            'Le client met ses billets dans le GAB',
                            'Vous envoyez la monnaie électronique',
                          ]
                        : const [
                            'Le client vous envoie la monnaie électronique',
                            'Vous saisissez la référence du SMS et générez un code',
                            'Le GAB remet les billets au client',
                          ],
                  ),
                  const SizedBox(height: 20),
                  const Text('PORTEFEUILLE', style: label),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      for (final p in Platforms.active.where((p) => !p.isAbm))
                        ChoiceChip(
                          avatar: AccountAvatar(account: p.floatAccount, size: 22),
                          label: Text(p.name),
                          showCheckmark: false,
                          selected: _wallet?.code == p.code,
                          onSelected: (_) => setState(() => _wallet = p),
                        ),
                    ],
                  ),
                  const SizedBox(height: 20),
                  const Text('MONTANT', style: label),
                  const SizedBox(height: 8),
                  TextFormField(
                    controller: _amount,
                    autofocus: true,
                    keyboardType: TextInputType.number,
                    inputFormatters: [ThousandsFormatter()],
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w700),
                    decoration: InputDecoration(
                      labelText: 'Montant',
                      suffixText: 'F CFA',
                      hintText: '0',
                      helperText: _deposit
                          ? 'Le GAB prend les billets (multiples de 1 000 F)'
                          : 'Le GAB paie des multiples de ${formatXof(_note)}',
                    ),
                    onChanged: (_) => setState(() {}),
                    validator: (_) {
                      if (_amountValue <= 0) return 'Saisir un montant';
                      if (!_deposit && _amountValue % _note != 0) return 'Multiple de ${formatXof(_note)}';
                      // The machine takes notes only (the smallest is 1 000 F).
                      if (_deposit && _amountValue % 1000 != 0) return 'Billets uniquement : multiple de 1 000 F';
                      return null;
                    },
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    children: [
                      for (final v in quick)
                        ActionChip(
                          label: Text(formatXof(v).replaceAll(' F CFA', '')),
                          onPressed: () => setState(() {
                            _amount.text = ThousandsFormatter()
                                .formatEditUpdate(TextEditingValue.empty, TextEditingValue(text: '$v'))
                                .text;
                          }),
                        ),
                    ],
                  ),
                  const SizedBox(height: 20),
                  const Text('CLIENT', style: label),
                  const SizedBox(height: 8),
                  TextFormField(
                    controller: _phone,
                    keyboardType: TextInputType.phone,
                    decoration: InputDecoration(
                      labelText: _deposit ? 'Numéro à créditer' : 'Téléphone du client',
                      prefixText: '+225 ',
                    ),
                    validator: (v) => RegExp(r'^\d{10}$').hasMatch(v?.trim() ?? '') ? null : '10 chiffres',
                  ),
                  if (!_deposit) ...[
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _ref,
                      decoration: const InputDecoration(
                        labelText: 'Référence du SMS reçu',
                        helperText: 'Le retrait du client sur votre numéro agent',
                      ),
                      validator: (v) => (v?.trim().length ?? 0) >= 4 ? null : 'Référence obligatoire',
                    ),
                  ],
                  if (_needsId) ...[
                    const SizedBox(height: 12),
                    DropdownButtonFormField<String>(
                      initialValue: _idType,
                      decoration: const InputDecoration(labelText: "Pièce d'identité"),
                      items: const [
                        DropdownMenuItem(value: 'CNI', child: Text("Carte nationale d'identité")),
                        DropdownMenuItem(value: 'PASSPORT', child: Text('Passeport')),
                        DropdownMenuItem(value: 'ATTESTATION', child: Text("Attestation d'identité")),
                        DropdownMenuItem(value: 'CONSULAR_CARD', child: Text('Carte consulaire')),
                        DropdownMenuItem(value: 'OTHER', child: Text('Autre')),
                      ],
                      onChanged: (v) => setState(() => _idType = v),
                      validator: (v) => v == null ? 'Obligatoire à partir de ${formatXof(idRequiredFromXof)}' : null,
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _idNumber,
                      decoration: const InputDecoration(labelText: 'Numéro de la pièce'),
                      validator: (v) => (v?.trim().isEmpty ?? true) ? 'Obligatoire' : null,
                    ),
                  ],
                  if (_error != null) ...[
                    const SizedBox(height: 16),
                    Text(
                      _error!,
                      style: const TextStyle(color: Brand.danger, fontWeight: FontWeight.w600),
                    ),
                  ],
                  const SizedBox(height: 24),
                  FilledButton.icon(
                    onPressed: _busy || _wallet == null ? null : _create,
                    icon: const Icon(Icons.pin_outlined),
                    label: Text(_amountValue > 0 ? 'Générer le code · ${formatXof(_amountValue)}' : 'Générer le code'),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// One deposit or withdrawal at the machine, followed live: the code to give,
/// then what the machine did, then what is left for the agent.
class OrderScreen extends StatefulWidget {
  const OrderScreen({super.key, required this.state, required this.order});
  final KioskState state;
  final Map<String, dynamic> order;

  @override
  State<OrderScreen> createState() => _OrderScreenState();
}

class _OrderScreenState extends State<OrderScreen> {
  late Map<String, dynamic> o = widget.order;
  Timer? _timer;
  final _sentRef = TextEditingController();
  bool _busy = false;
  String? _error;

  String get _id => o['id'] as String;
  String get _status => o['status'] as String;
  bool get _deposit => o['kind'] == 'DEPOSIT';

  @override
  void initState() {
    super.initState();
    _timer = Timer.periodic(const Duration(seconds: 3), (_) => _poll());
  }

  @override
  void dispose() {
    _timer?.cancel();
    _sentRef.dispose();
    widget.state.refresh().ignore();
    super.dispose();
  }

  Future<void> _poll() async {
    if (_status != 'WAITING' && _status != 'AT_MACHINE') return;
    try {
      final next = await widget.state.api.machineOrder(widget.state.kioskId, _id);
      if (mounted) setState(() => o = next);
    } catch (_) {
      // Keep the last known state; the next tick retries.
    }
  }

  Future<void> _act(String action, [Object body = const {}]) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final next = await widget.state.api.machineOrderAction(widget.state.kioskId, _id, action, body);
      if (mounted) setState(() => o = next);
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    } catch (_) {
      setState(() => _error = 'Pas de réseau. Réessayez.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final wallet = Platforms.byCode(o['operator'] as String?);
    final amount = (o['amount'] as num).toInt();
    final cash = (o['cashAmount'] as num?)?.toInt();
    final (statusText, statusColor) = orderStatusLabel(o['kind'] as String, _status);
    final phone = o['customerPhone'] as String?;
    final code = o['code'] as String?;
    final expires = DateFormat.Hm('fr').format(DateTime.parse(o['expiresAt'] as String).toLocal());
    final stepsDone = switch (_status) {
      'WAITING' => 1,
      'AT_MACHINE' => 1,
      'TO_SEND' => 2,
      'DONE' => 3,
      _ => 1,
    };
    return Scaffold(
      appBar: AppBar(title: Text(_deposit ? 'Dépôt au GAB' : 'Retrait au GAB')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
        children: [
          Constrained(
            maxWidth: 560,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Row(
                      children: [
                        if (wallet != null) AccountAvatar(account: wallet.floatAccount),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                formatXof(amount),
                                style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800),
                              ),
                              Text(
                                '${wallet?.name ?? o['operator']}${phone != null ? ' · ${_phoneFmt(phone)}' : ''}',
                                style: const TextStyle(color: Brand.muted),
                              ),
                              const SizedBox(height: 6),
                              Pill(statusText.split(' : ').first, Color(statusColor)),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                if (code != null) ...[
                  Container(
                    padding: const EdgeInsets.symmetric(vertical: 24, horizontal: 16),
                    decoration: BoxDecoration(
                      gradient: const LinearGradient(colors: [Brand.primary, Brand.primaryLight]),
                      borderRadius: BorderRadius.circular(20),
                    ),
                    child: Column(
                      children: [
                        const Text(
                          'CODE À SAISIR AU GAB',
                          style: TextStyle(color: Colors.white70, fontWeight: FontWeight.w600, letterSpacing: 1),
                        ),
                        const SizedBox(height: 8),
                        Semantics(
                          label: 'Code $code',
                          child: Text(
                            '${code.substring(0, 3)} ${code.substring(3)}',
                            style: const TextStyle(
                              color: Colors.white,
                              fontSize: 48,
                              fontWeight: FontWeight.w800,
                              letterSpacing: 6,
                            ),
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text('Valable jusqu’à $expires · usage unique', style: const TextStyle(color: Colors.white70)),
                      ],
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    _deposit
                        ? 'Le client choisit « Code agent » sur le GAB, tape ce code et insère ses billets.'
                        : 'Le client choisit « Code agent » sur le GAB et tape ce code : le GAB lui remet ses billets.',
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: Brand.muted),
                  ),
                  const SizedBox(height: 12),
                ],
                if (_status == 'TO_SEND')
                  Card(
                    color: const Color(0xFFFFF4E6),
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Text(
                            'Le GAB a reçu ${formatXof(cash ?? amount)}',
                            style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Envoyez ${formatXof(cash ?? amount)} ${wallet?.name ?? ''} au ${_phoneFmt(phone ?? '')}, '
                            'puis saisissez la référence de l’envoi.',
                          ),
                          if (cash != null && cash < amount)
                            Padding(
                              padding: const EdgeInsets.only(top: 6),
                              child: Text(
                                'Le client a déposé moins que prévu (${formatXof(amount)}).',
                                style: const TextStyle(color: Brand.warning, fontWeight: FontWeight.w600),
                              ),
                            ),
                          const SizedBox(height: 12),
                          TextField(
                            controller: _sentRef,
                            decoration: const InputDecoration(labelText: 'Référence de l’envoi (SMS)'),
                            onChanged: (_) => setState(() {}),
                          ),
                          const SizedBox(height: 12),
                          FilledButton(
                            onPressed: _busy || _sentRef.text.trim().length < 4
                                ? null
                                : () => _act('sent', {'sentRef': _sentRef.text.trim()}),
                            child: const Text('J’ai envoyé la monnaie'),
                          ),
                        ],
                      ),
                    ),
                  ),
                if (_status == 'DONE')
                  Card(
                    child: ListTile(
                      leading: const Icon(Icons.check_circle, color: Brand.accent, size: 36),
                      title: const Text('Opération terminée', style: TextStyle(fontWeight: FontWeight.w700)),
                      subtitle: Text(
                        _deposit
                            ? 'Billets dans le GAB, monnaie envoyée (réf. ${o['sentRef'] ?? '-'}).'
                            : 'Billets remis par le GAB (réf. client ${o['operatorRef'] ?? '-'}).',
                      ),
                    ),
                  ),
                if (!_deposit && (_status == 'EXPIRED' || _status == 'FAILED'))
                  Card(
                    color: const Color(0xFFFFF0F0),
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Text(statusText, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                          const SizedBox(height: 4),
                          Text(
                            'Le client vous a déjà envoyé ${formatXof(amount)}. Donnez-lui un nouveau code, '
                            'ou renvoyez-lui sa monnaie puis annulez.',
                          ),
                          if (o['message'] != null)
                            Text('GAB : ${o['message']}', style: const TextStyle(color: Brand.muted)),
                          const SizedBox(height: 12),
                          FilledButton(
                            onPressed: _busy ? null : () => _act('reissue'),
                            child: const Text('Nouveau code'),
                          ),
                          const SizedBox(height: 8),
                          OutlinedButton(
                            onPressed: _busy ? null : () => _act('cancel'),
                            child: const Text('Client remboursé : annuler'),
                          ),
                        ],
                      ),
                    ),
                  ),
                if (_deposit && (_status == 'EXPIRED' || _status == 'FAILED' || _status == 'CANCELLED'))
                  Card(
                    child: ListTile(
                      leading: const Icon(Icons.info_outline, color: Brand.muted),
                      title: Text(statusText),
                      subtitle: const Text('Aucun billet reçu, rien à envoyer. Générez un nouveau dépôt si besoin.'),
                    ),
                  ),
                const SizedBox(height: 12),
                Section(
                  title: 'Étapes',
                  children: [
                    _Steps(
                      done: stepsDone,
                      steps: _deposit
                          ? const [
                              'Code remis au client',
                              'Billets déposés dans le GAB',
                              'Monnaie électronique envoyée',
                            ]
                          : [
                              'Monnaie reçue (réf. ${o['operatorRef'] ?? '-'})',
                              'Code remis au client',
                              'Billets remis par le GAB',
                            ],
                      startAt: _deposit ? 0 : 1,
                    ),
                  ],
                ),
                if (_error != null) ...[
                  const SizedBox(height: 12),
                  Text(
                    _error!,
                    style: const TextStyle(color: Brand.danger, fontWeight: FontWeight.w600),
                  ),
                ],
                if (_status == 'WAITING') ...[
                  const SizedBox(height: 16),
                  OutlinedButton(
                    onPressed: _busy ? null : () => _act('cancel'),
                    child: Text(_deposit ? 'Annuler le code' : 'Annuler (renvoyer la monnaie au client)'),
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

String _phoneFmt(String p) => p.length == 10
    ? '${p.substring(0, 2)} ${p.substring(2, 4)} ${p.substring(4, 6)} ${p.substring(6, 8)} ${p.substring(8)}'
    : p;

/// A short numbered list of steps; with [done], the first steps get a tick.
class _Steps extends StatelessWidget {
  const _Steps({required this.steps, this.done, this.startAt = 0});
  final List<String> steps;
  final int? done;

  /// Steps already done before the order exists (withdrawal: the e-money came first).
  final int startAt;

  @override
  Widget build(BuildContext context) => Column(
    children: [
      for (final (i, s) in steps.indexed)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Row(
            children: [
              _dot(i),
              const SizedBox(width: 12),
              Expanded(child: Text(s, style: const TextStyle(fontSize: 14.5))),
            ],
          ),
        ),
    ],
  );

  Widget _dot(int i) {
    final d = done;
    final isDone = d != null && i < d + startAt;
    return CircleAvatar(
      radius: 13,
      backgroundColor: isDone ? Brand.accent : const Color(0xFFE6EDF2),
      child: isDone
          ? const Icon(Icons.check, size: 16, color: Colors.white)
          : Text(
              '${i + 1}',
              style: const TextStyle(fontSize: 12.5, color: Brand.primary, fontWeight: FontWeight.w700),
            ),
    );
  }
}
