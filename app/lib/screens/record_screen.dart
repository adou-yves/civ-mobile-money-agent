import 'package:material_ui/material_ui.dart';
import 'package:uuid/uuid.dart';

import '../kiosk_state.dart';
import '../models.dart';
import '../ui.dart';

/// Amount from which the form asks for the customer's ID. Keep in line with the
/// backend's KYC policy, which is the authority (it rejects missing ID anyway).
const idRequiredFromXof = int.fromEnvironment('KYC_ID_REQUIRED_FROM_XOF', defaultValue: 100000);

/// Records one operation in three taps: platform, type, amount.
class RecordScreen extends StatefulWidget {
  const RecordScreen({
    super.key,
    required this.state,
    this.isAdmin = false,
    this.cashFree = false,
    this.type,
    this.platform,
  });
  final KioskState state;

  /// Nobody at the point handles cash: no counter deposit or withdrawal, no
  /// float bought with cash, no loading the machine from a drawer.
  final bool cashFree;

  /// Preselected by the home screen's shortcuts (Dépôt, Retrait, GAB).
  final OperationType? type;
  final Platform? platform;

  /// Only head office may add or withdraw the company's own funds.
  final bool isAdmin;

  @override
  State<RecordScreen> createState() => _RecordScreenState();
}

class _RecordScreenState extends State<RecordScreen> {
  final _form = GlobalKey<FormState>();

  /// null = the cash drawer itself (head office capital movements).
  late Platform? _platform =
      widget.platform ?? Platforms.active.where((p) => !p.isAbm).firstOrNull ?? Platforms.active.firstOrNull;
  late OperationType _type = _types.contains(widget.type) ? widget.type! : _types.first;
  final _amount = TextEditingController();
  final _phone = TextEditingController();
  final _ref = TextEditingController();
  final _idNumber = TextEditingController();
  String? _idType;

  List<OperationType> get _types {
    final p = _platform;
    if (p == null) return [OperationType.capitalDeposit, OperationType.capitalWithdrawal];
    return [
      // A connected ABM reports its withdrawals by itself.
      ...p.agentTypes.where(
        (t) =>
            (t != OperationType.abmDispensed || !widget.state.isConnected(p.code)) &&
            !(widget.cashFree && _cashTypes.contains(t)),
      ),
      // Head office (or its cash-in-transit company) loads and collects the machine.
      if (widget.isAdmin && p.isAbm) ...[OperationType.abmReplenish, OperationType.abmCollect],
      if (widget.isAdmin) ...[OperationType.capitalDeposit, OperationType.capitalWithdrawal],
    ];
  }

  static const _cashTypes = {
    OperationType.cashIn,
    OperationType.cashOut,
    OperationType.floatPurchase,
    OperationType.abmLoad,
    OperationType.abmUnload,
  };

  int get _amountValue => parseAmount(_amount.text);

  /// The point's machine serves this customer: the agent should not take the notes.
  bool get _useMachine => _type.involvesCustomer && widget.state.machineServes && widget.state.machineFirst;
  bool get _needsId => _type.involvesCustomer && _amountValue >= idRequiredFromXof;

  String _help(OperationType t) => switch (t) {
    OperationType.abmLoad => 'Espèces de la caisse mises dans les cassettes du GAB.',
    OperationType.abmUnload => 'Espèces retirées du GAB (déchargement, rejets) et remises en caisse.',
    OperationType.abmDispensed => 'Total payé aux clients par le GAB depuis le dernier relevé (compteur ou journal).',
    OperationType.floatPurchase => 'Float électronique acheté au distributeur, payé en espèces.',
    OperationType.abmReplenish => 'Billets apportés au GAB par le siège ou le convoyeur de fonds.',
    OperationType.abmCollect => 'Billets en trop retirés du GAB par le convoyeur de fonds pour le siège.',
    _ => '',
  };

  @override
  void dispose() {
    for (final c in [_amount, _phone, _ref, _idNumber]) {
      c.dispose();
    }
    super.dispose();
  }

  void _pick(Platform? p) => setState(() {
    _platform = p;
    if (!_types.contains(_type)) _type = _types.first;
  });

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    final op = Operation(
      clientId: const Uuid().v4(),
      type: _type,
      amount: _amountValue,
      operator: _platform?.code,
      operatorRef: _ref.text.trim(),
      customerPhone: _type.involvesCustomer ? _phone.text.trim() : null,
      customerIdType: _needsId ? _idType : null,
      customerIdNumber: _needsId ? _idNumber.text.trim() : null,
      occurredAt: DateTime.now(),
      recordedBy: '',
    );
    final messenger = ScaffoldMessenger.of(context);
    Navigator.pop(context);
    await widget.state.record(op);
    messenger.showSnackBar(SnackBar(content: Text('${op.type.label} ${formatXof(op.amount)} enregistré')));
  }

  @override
  Widget build(BuildContext context) {
    const label = TextStyle(fontSize: 13, color: Brand.muted, fontWeight: FontWeight.w600);
    return Scaffold(
      appBar: AppBar(title: Text(_type.label)),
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
                  const Text('PLATEFORME', style: label),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      for (final p in Platforms.active)
                        _PlatformTile(
                          name: p.name,
                          account: p.isAbm ? p.machineAccount : p.floatAccount,
                          selected: _platform?.code == p.code,
                          onTap: () => _pick(p),
                        ),
                      if (widget.isAdmin)
                        _PlatformTile(
                          name: 'Caisse (fonds)',
                          account: 'CASH',
                          selected: _platform == null,
                          onTap: () => _pick(null),
                        ),
                    ],
                  ),
                  const SizedBox(height: 20),
                  const Text('OPÉRATION', style: label),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      for (final t in _types)
                        ChoiceChip(
                          label: Text(t.label),
                          showCheckmark: false,
                          selected: _type == t,
                          onSelected: (_) => setState(() => _type = t),
                        ),
                    ],
                  ),
                  if (_help(_type).isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: Text(_help(_type), style: const TextStyle(color: Brand.muted, fontSize: 13)),
                    ),
                  if (_useMachine) ...[
                    const SizedBox(height: 16),
                    Card(
                      color: const Color(0xFFE6F8F1),
                      child: ListTile(
                        leading: const Icon(Icons.atm, color: Brand.accent),
                        title: const Text('Le GAB du point sert ce client'),
                        subtitle: const Text(
                          'Revenez à l’accueil et utilisez Dépôt ou Retrait : le client passe au GAB avec un code.',
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(height: 20),
                  const Text('MONTANT', style: label),
                  const SizedBox(height: 8),
                  TextFormField(
                    key: const Key('amount'),
                    controller: _amount,
                    autofocus: true,
                    keyboardType: TextInputType.number,
                    inputFormatters: [ThousandsFormatter()],
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w700),
                    decoration: const InputDecoration(labelText: 'Montant', suffixText: 'F CFA', hintText: '0'),
                    onChanged: (_) => setState(() {}),
                    validator: (_) => _amountValue > 0 ? null : 'Saisir un montant',
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    children: [
                      for (final v in const [5000, 10000, 25000, 50000, 100000])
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
                  if (_type.involvesCustomer) ...[
                    const SizedBox(height: 20),
                    const Text('CLIENT', style: label),
                    const SizedBox(height: 8),
                    TextFormField(
                      key: const Key('phone'),
                      controller: _phone,
                      keyboardType: TextInputType.phone,
                      decoration: const InputDecoration(labelText: 'Téléphone du client', prefixText: '+225 '),
                      validator: (v) => RegExp(r'^\d{10}$').hasMatch(v?.trim() ?? '') ? null : '10 chiffres',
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
                  if (_platform != null && !_platform!.isAbm) ...[
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _ref,
                      decoration: const InputDecoration(
                        labelText: 'Référence opérateur (SMS)',
                        helperText: 'Facultatif, évite les doublons',
                      ),
                    ),
                  ],
                  const SizedBox(height: 24),
                  FilledButton(
                    onPressed: _useMachine ? null : _save,
                    child: Text(_amountValue > 0 ? 'Enregistrer ${formatXof(_amountValue)}' : 'Enregistrer'),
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

class _PlatformTile extends StatelessWidget {
  const _PlatformTile({required this.name, required this.account, required this.selected, required this.onTap});
  final String name;
  final String account;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    selected: selected,
    label: name,
    excludeSemantics: true,
    onTap: onTap,
    child: InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(16),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 150),
        width: 104,
        padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 6),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: selected ? Brand.primary : const Color(0xFFE2E6EB), width: selected ? 2 : 1),
        ),
        child: Column(
          children: [
            AccountAvatar(account: account, size: 36),
            const SizedBox(height: 6),
            Text(
              name,
              textAlign: TextAlign.center,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(fontSize: 12.5, fontWeight: selected ? FontWeight.w700 : FontWeight.w500),
            ),
          ],
        ),
      ),
    ),
  );
}
