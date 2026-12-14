import 'package:intl/intl.dart';

/// Mobile money operators. Values match the backend's enum.
enum Operator {
  orange('ORANGE', 'Orange Money', 0xFFFF7900),
  mtn('MTN', 'MTN MoMo', 0xFFFFCC00),
  moov('MOOV', 'Moov Money', 0xFF0066B3),
  wave('WAVE', 'Wave', 0xFF1DC8F2);

  const Operator(this.code, this.label, this.color);
  final String code;
  final String label;
  final int color;

  String get floatAccount => 'FLOAT_$code';
}

enum OperationType {
  cashIn('CASH_IN', 'Dépôt'),
  cashOut('CASH_OUT', 'Retrait'),
  floatPurchase('FLOAT_PURCHASE', 'Achat de float'),
  capitalDeposit('CAPITAL_DEPOSIT', 'Apport de fonds'),
  capitalWithdrawal('CAPITAL_WITHDRAWAL', 'Retrait de fonds'),
  commissionReceived('COMMISSION_RECEIVED', 'Commission reçue');

  const OperationType(this.code, this.label);
  final String code;
  final String label;

  bool get involvesCustomer => this == cashIn || this == cashOut;
}

/// An operation recorded at the counter. [clientId] is generated on the device
/// so that resending the offline queue never records it twice.
class Operation {
  Operation({
    required this.clientId,
    required this.type,
    required this.amount,
    required this.occurredAt,
    required this.recordedBy,
    this.operator,
    this.operatorRef,
    this.customerPhone,
    this.customerIdType,
    this.customerIdNumber,
  });

  final String clientId;
  final OperationType type;
  final int amount;
  final Operator? operator;
  final String? operatorRef;
  final String? customerPhone;
  final String? customerIdType;
  final String? customerIdNumber;
  final DateTime occurredAt;

  /// Kept for older queued items; the server records the signed-in user.
  final String recordedBy;

  Map<String, dynamic> toJson() => {
    'clientId': clientId,
    'type': type.code,
    'amount': amount,
    if (operator != null) 'operator': operator!.code,
    if (operatorRef != null && operatorRef!.isNotEmpty) 'operatorRef': operatorRef,
    if (customerPhone != null || customerIdType != null)
      'customer': {
        if (customerPhone != null && customerPhone!.isNotEmpty) 'phone': customerPhone,
        if (customerIdType != null) 'idType': customerIdType,
        if (customerIdNumber != null && customerIdNumber!.isNotEmpty) 'idNumber': customerIdNumber,
      },
    'occurredAt': occurredAt.toUtc().toIso8601String(),
    'recordedBy': recordedBy,
  };

  factory Operation.fromJson(Map<String, dynamic> j) {
    final customer = (j['customer'] as Map?)?.cast<String, dynamic>();
    return Operation(
      clientId: j['clientId'] as String,
      type: OperationType.values.firstWhere((t) => t.code == j['type']),
      amount: j['amount'] as int,
      operator: j['operator'] == null ? null : Operator.values.firstWhere((o) => o.code == j['operator']),
      operatorRef: j['operatorRef'] as String?,
      customerPhone: customer?['phone'] as String?,
      customerIdType: customer?['idType'] as String?,
      customerIdNumber: customer?['idNumber'] as String?,
      occurredAt: DateTime.parse(j['occurredAt'] as String),
      recordedBy: j['recordedBy'] as String,
    );
  }
}

final _xof = NumberFormat.decimalPattern('fr');

/// Today's date in Côte d'Ivoire (UTC+0), as the API expects it.
String today() => DateTime.now().toUtc().toIso8601String().substring(0, 10);

/// Label for a ledger account such as CASH or FLOAT_ORANGE.
String accountLabel(String account) => account == 'CASH'
    ? 'Espèces'
    : Operator.values.where((o) => o.floatAccount == account).map((o) => o.label).firstOrNull ?? account;

String roleLabel(String role) => switch (role) {
  'ADMIN' => 'Administrateur',
  'SUPERVISOR' => 'Superviseur',
  _ => 'Agent',
};

String operationLabel(String code) =>
    OperationType.values.where((t) => t.code == code).map((t) => t.label).firstOrNull ?? code;

/// Formats a whole-franc amount, e.g. "25 000 F CFA".
String formatXof(int amount) => '${_xof.format(amount)} F CFA';
