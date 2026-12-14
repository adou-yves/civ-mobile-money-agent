import 'package:material_ui/material_ui.dart';
import 'package:uuid/uuid.dart';

import '../kiosk_state.dart';
import '../models.dart';

/// Amount from which the form asks for the customer's ID. Keep in line with the
/// backend's KYC policy, which is the authority (it rejects missing ID anyway).
const idRequiredFromXof = int.fromEnvironment('KYC_ID_REQUIRED_FROM_XOF', defaultValue: 100000);

/// Records one operation in three taps: platform, type, amount.
class RecordScreen extends StatefulWidget {
  const RecordScreen({super.key, required this.state, this.isAdmin = false});
  final KioskState state;

  /// Only head office may add or withdraw the company's own funds.
  final bool isAdmin;

  @override
  State<RecordScreen> createState() => _RecordScreenState();
}

class _RecordScreenState extends State<RecordScreen> {
  final _form = GlobalKey<FormState>();

  /// null = the cash drawer itself (head office capital movements).
  Platform? _platform = Platforms.active.firstOrNull;
  late OperationType _type = _types.first;
  final _amount = TextEditingController();
  final _phone = TextEditingController();
  final _ref = TextEditingController();
  final _idNumber = TextEditingController();
  String? _idType;

  List<OperationType> get _types {
    final p = _platform;
    if (p == null) return [OperationType.capitalDeposit, OperationType.capitalWithdrawal];
    return [
      ...p.agentTypes,
      if (widget.isAdmin) ...[OperationType.capitalDeposit, OperationType.capitalWithdrawal],
    ];
  }

  int get _amountValue => int.tryParse(_amount.text.replaceAll(RegExp(r'\s'), '')) ?? 0;
  bool get _needsId => _type.involvesCustomer && _amountValue >= idRequiredFromXof;

  String _help(OperationType t) => switch (t) {
    OperationType.abmLoad => 'Espèces de la caisse mises dans les cassettes du GAB.',
    OperationType.abmUnload => 'Espèces retirées du GAB (déchargement, rejets) et remises en caisse.',
    OperationType.abmDispensed => 'Total payé aux clients par le GAB depuis le dernier relevé (compteur ou journal).',
    OperationType.floatPurchase => 'Float électronique acheté au distributeur, payé en espèces.',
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
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: const Text('Nouvelle opération')),
      body: Form(
        key: _form,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text('1. Plateforme', style: theme.textTheme.titleSmall),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final p in Platforms.active)
                  ChoiceChip(
                    label: Text(p.name),
                    avatar: Icon(p.isAbm ? Icons.atm : Icons.phone_android, color: Color(p.color)),
                    selected: _platform?.code == p.code,
                    onSelected: (_) => _pick(p),
                  ),
                if (widget.isAdmin)
                  ChoiceChip(
                    label: const Text('Caisse (fonds)'),
                    avatar: const Icon(Icons.account_balance_wallet_outlined),
                    selected: _platform == null,
                    onSelected: (_) => _pick(null),
                  ),
              ],
            ),
            const SizedBox(height: 16),
            Text('2. Opération', style: theme.textTheme.titleSmall),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final t in _types)
                  ChoiceChip(label: Text(t.label), selected: _type == t, onSelected: (_) => setState(() => _type = t)),
              ],
            ),
            if (_help(_type).isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(_help(_type), style: theme.textTheme.bodySmall),
              ),
            const SizedBox(height: 16),
            Text('3. Montant', style: theme.textTheme.titleSmall),
            const SizedBox(height: 8),
            TextFormField(
              key: const Key('amount'),
              controller: _amount,
              autofocus: true,
              keyboardType: TextInputType.number,
              style: theme.textTheme.headlineSmall,
              decoration: const InputDecoration(labelText: 'Montant', suffixText: 'F CFA'),
              onChanged: (_) => setState(() {}),
              validator: (_) => _amountValue > 0 ? null : 'Saisir un montant',
            ),
            if (_type.involvesCustomer) ...[
              const SizedBox(height: 16),
              TextFormField(
                key: const Key('phone'),
                controller: _phone,
                keyboardType: TextInputType.phone,
                decoration: const InputDecoration(labelText: 'Téléphone du client', prefixText: '+225 '),
                validator: (v) => RegExp(r'^\d{10}$').hasMatch(v?.trim() ?? '') ? null : '10 chiffres',
              ),
            ],
            if (_needsId) ...[
              const SizedBox(height: 16),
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
              const SizedBox(height: 16),
              TextFormField(
                controller: _idNumber,
                decoration: const InputDecoration(labelText: 'Numéro de la pièce'),
                validator: (v) => (v?.trim().isEmpty ?? true) ? 'Obligatoire' : null,
              ),
            ],
            if (_platform != null && !_platform!.isAbm) ...[
              const SizedBox(height: 16),
              TextFormField(
                controller: _ref,
                decoration: const InputDecoration(labelText: 'Référence opérateur (SMS)', helperText: 'Facultatif'),
              ),
            ],
            const SizedBox(height: 24),
            FilledButton(
              style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(56)),
              onPressed: _save,
              child: const Text('Enregistrer'),
            ),
          ],
        ),
      ),
    );
  }
}
