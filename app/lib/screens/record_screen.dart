import 'package:material_ui/material_ui.dart';
import 'package:uuid/uuid.dart';

import '../app_state.dart';
import '../models.dart';

/// Amount from which the form asks for the customer's ID. Keep in line with the
/// backend's KYC policy, which is the authority (it rejects missing ID anyway).
const idRequiredFromXof = int.fromEnvironment(
  'KYC_ID_REQUIRED_FROM_XOF',
  defaultValue: 100000,
);

class RecordScreen extends StatefulWidget {
  const RecordScreen({super.key, required this.state});
  final AppState state;

  @override
  State<RecordScreen> createState() => _RecordScreenState();
}

class _RecordScreenState extends State<RecordScreen> {
  final _form = GlobalKey<FormState>();
  OperationType _type = OperationType.cashIn;
  Operator? _operator = Operator.orange;
  final _amount = TextEditingController();
  final _phone = TextEditingController();
  final _ref = TextEditingController();
  final _idNumber = TextEditingController();
  String? _idType;

  int get _amountValue =>
      int.tryParse(_amount.text.replaceAll(RegExp(r'\s'), '')) ?? 0;
  bool get _needsOperator =>
      _type != OperationType.capitalDeposit &&
      _type != OperationType.capitalWithdrawal;
  bool get _needsId =>
      _type.involvesCustomer && _amountValue >= idRequiredFromXof;

  @override
  void dispose() {
    for (final c in [_amount, _phone, _ref, _idNumber]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    final op = Operation(
      clientId: const Uuid().v4(),
      type: _type,
      amount: _amountValue,
      operator: _needsOperator ? _operator : null,
      operatorRef: _ref.text.trim(),
      customerPhone: _type.involvesCustomer ? _phone.text.trim() : null,
      customerIdType: _needsId ? _idType : null,
      customerIdNumber: _needsId ? _idNumber.text.trim() : null,
      occurredAt: DateTime.now(),
      recordedBy: widget.state.agentId,
    );
    final messenger = ScaffoldMessenger.of(context);
    Navigator.pop(context);
    await widget.state.record(op);
    messenger.showSnackBar(
      SnackBar(
        content: Text('${op.type.label} ${formatXof(op.amount)} enregistré'),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Nouvelle opération')),
      body: Form(
        key: _form,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            SegmentedButton<OperationType>(
              segments: const [
                ButtonSegment(
                  value: OperationType.cashIn,
                  label: Text('Dépôt'),
                  icon: Icon(Icons.south_west),
                ),
                ButtonSegment(
                  value: OperationType.cashOut,
                  label: Text('Retrait'),
                  icon: Icon(Icons.north_east),
                ),
              ],
              selected: {_type},
              emptySelectionAllowed: true,
              onSelectionChanged: (s) =>
                  setState(() => _type = s.isEmpty ? _type : s.first),
            ),
            const SizedBox(height: 8),
            DropdownButtonFormField<OperationType>(
              initialValue: _type,
              decoration: const InputDecoration(labelText: 'Type'),
              items: [
                for (final t in OperationType.values)
                  DropdownMenuItem(value: t, child: Text(t.label)),
              ],
              onChanged: (t) => setState(() => _type = t!),
            ),
            if (_needsOperator) ...[
              const SizedBox(height: 16),
              Wrap(
                spacing: 8,
                children: [
                  for (final o in Operator.values)
                    ChoiceChip(
                      label: Text(o.label),
                      avatar: CircleAvatar(backgroundColor: Color(o.color)),
                      selected: _operator == o,
                      onSelected: (_) => setState(() => _operator = o),
                    ),
                ],
              ),
            ],
            const SizedBox(height: 16),
            TextFormField(
              key: const Key('amount'),
              controller: _amount,
              autofocus: true,
              keyboardType: TextInputType.number,
              style: Theme.of(context).textTheme.headlineSmall,
              decoration: const InputDecoration(
                labelText: 'Montant',
                suffixText: 'F CFA',
              ),
              onChanged: (_) => setState(() {}),
              validator: (_) => _amountValue > 0 ? null : 'Saisir un montant',
            ),
            if (_type.involvesCustomer) ...[
              const SizedBox(height: 16),
              TextFormField(
                key: const Key('phone'),
                controller: _phone,
                keyboardType: TextInputType.phone,
                decoration: const InputDecoration(
                  labelText: 'Téléphone du client',
                  prefixText: '+225 ',
                ),
                validator: (v) => RegExp(r'^\d{10}$').hasMatch(v?.trim() ?? '')
                    ? null
                    : '10 chiffres',
              ),
            ],
            if (_needsId) ...[
              const SizedBox(height: 16),
              DropdownButtonFormField<String>(
                initialValue: _idType,
                decoration: const InputDecoration(
                  labelText: "Pièce d'identité",
                ),
                items: const [
                  DropdownMenuItem(
                    value: 'CNI',
                    child: Text("Carte nationale d'identité"),
                  ),
                  DropdownMenuItem(value: 'PASSPORT', child: Text('Passeport')),
                  DropdownMenuItem(
                    value: 'ATTESTATION',
                    child: Text("Attestation d'identité"),
                  ),
                  DropdownMenuItem(
                    value: 'CONSULAR_CARD',
                    child: Text('Carte consulaire'),
                  ),
                  DropdownMenuItem(value: 'OTHER', child: Text('Autre')),
                ],
                onChanged: (v) => setState(() => _idType = v),
                validator: (v) => v == null
                    ? 'Obligatoire à partir de ${formatXof(idRequiredFromXof)}'
                    : null,
              ),
              const SizedBox(height: 16),
              TextFormField(
                controller: _idNumber,
                decoration: const InputDecoration(
                  labelText: 'Numéro de la pièce',
                ),
                validator: (v) =>
                    (v?.trim().isEmpty ?? true) ? 'Obligatoire' : null,
              ),
            ],
            const SizedBox(height: 16),
            TextFormField(
              controller: _ref,
              decoration: const InputDecoration(
                labelText: 'Référence opérateur (SMS)',
                helperText: 'Facultatif',
              ),
            ),
            const SizedBox(height: 24),
            FilledButton(
              style: FilledButton.styleFrom(
                minimumSize: const Size.fromHeight(56),
              ),
              onPressed: _save,
              child: const Text('Enregistrer'),
            ),
          ],
        ),
      ),
    );
  }
}
