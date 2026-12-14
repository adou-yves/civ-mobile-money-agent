import 'package:intl/intl.dart';

/// A platform served at the points of sale, configured by head office:
/// a mobile money wallet (Orange Money, Wave...) or an ABM (cash machine).
class Platform {
  Platform({required this.code, required this.name, required this.color, required this.kind, this.active = true});

  factory Platform.fromJson(Map<String, dynamic> j) => Platform(
    code: j['code'] as String,
    name: j['name'] as String,
    color: int.parse((j['color'] as String).substring(1), radix: 16) | 0xFF000000,
    kind: j['kind'] as String? ?? 'MOBILE_MONEY',
    active: j['active'] as bool? ?? true,
  );

  final String code;
  final String name;
  final int color;

  /// MOBILE_MONEY or ABM.
  final String kind;
  final bool active;

  bool get isAbm => kind == 'ABM';
  String get floatAccount => 'FLOAT_$code';
  String get machineAccount => 'MACHINE_$code';

  /// Accounts the point holds for this platform.
  List<String> get accounts => isAbm ? [machineAccount, floatAccount] : [floatAccount];

  /// Operation types an agent can record on this platform.
  List<OperationType> get agentTypes => isAbm
      ? [OperationType.abmLoad, OperationType.abmUnload, OperationType.abmDispensed, OperationType.commissionReceived]
      : [OperationType.cashIn, OperationType.cashOut, OperationType.floatPurchase, OperationType.commissionReceived];

  String get colorHex => '#${(color & 0xFFFFFF).toRadixString(16).padLeft(6, '0').toUpperCase()}';
}

/// The company's platforms, loaded at sign-in from the server.
class Platforms {
  static List<Platform> all = [];
  static List<Platform> get active => all.where((p) => p.active).toList();
  static Platform? byCode(String? code) => all.where((p) => p.code == code).firstOrNull;
}

enum OperationType {
  cashIn('CASH_IN', 'Dépôt'),
  cashOut('CASH_OUT', 'Retrait'),
  floatPurchase('FLOAT_PURCHASE', 'Achat de float'),
  capitalDeposit('CAPITAL_DEPOSIT', 'Apport de fonds'),
  capitalWithdrawal('CAPITAL_WITHDRAWAL', 'Retrait de fonds'),
  commissionReceived('COMMISSION_RECEIVED', 'Commission reçue'),
  abmLoad('ABM_LOAD', 'Chargement du GAB'),
  abmUnload('ABM_UNLOAD', 'Déchargement du GAB'),
  abmDispensed('ABM_DISPENSED', 'Retraits GAB');

  const OperationType(this.code, this.label);
  final String code;
  final String label;

  bool get involvesCustomer => this == cashIn || this == cashOut;
  bool get isCapital => this == capitalDeposit || this == capitalWithdrawal;

  /// Money coming into the drawer or the company.
  bool get incoming => this == cashIn || this == capitalDeposit || this == abmUnload || this == commissionReceived;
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

  /// Platform code (ORANGE, WAVE, ABM...), or null for the cash drawer.
  final String? operator;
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
    if (operator != null) 'operator': operator,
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
      operator: j['operator'] as String?,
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

/// Label for a ledger account such as CASH, FLOAT_ORANGE or MACHINE_ABM.
String accountLabel(String account) {
  if (account == 'CASH') return 'Espèces en caisse';
  final code = account.substring(account.indexOf('_') + 1);
  final p = Platforms.byCode(code);
  if (p == null) return account;
  if (!p.isAbm) return p.name;
  // Short labels fit the balance tiles; name the machine only when there are several.
  final which = Platforms.all.where((x) => x.isAbm).length > 1 ? ' ${p.name}' : '';
  return account.startsWith('MACHINE_') ? 'Cash dans le GAB$which' : 'Dû par la banque$which';
}

/// Colour of a ledger account's platform (green for the cash drawer).
int accountColor(String account) {
  if (account == 'CASH') return 0xFF2E7D32;
  return Platforms.byCode(account.substring(account.indexOf('_') + 1))?.color ?? 0xFF9E9E9E;
}

String roleLabel(String role) => role == 'ADMIN' ? 'Siège (administrateur)' : 'Agent';

String operationLabel(String code) =>
    OperationType.values.where((t) => t.code == code).map((t) => t.label).firstOrNull ?? code;

/// Formats a whole-franc amount, e.g. "25 000 F CFA".
String formatXof(int amount) => '${_xof.format(amount)} F CFA';

/// Machine health as computed by the server, in the agent's words, with its colour.
(String, int) abmHealthLabel(String health) => switch (health) {
  'OK' => ('En service', 0xFF12B886),
  'LOW_CASH' => ('Cash bas', 0xFFF08C00),
  'OUT_OF_SERVICE' => ('Hors service', 0xFF6B7785),
  'FAULT' => ('En panne', 0xFFE03131),
  'OFFLINE' => ('Hors ligne', 0xFFE03131),
  _ => ('Non connecté', 0xFF6B7785),
};

/// A line of a machine's timeline.
String abmEventLabel(String kind) {
  if (kind.startsWith('FAULT_CLEARED:')) return 'Panne résolue : ${kind.substring(14)}';
  if (kind.startsWith('FAULT:')) return 'Panne : ${kind.substring(6)}';
  return switch (kind) {
    'CONNECTED' => 'GAB connecté',
    'DISPENSED' => 'Retraits clients',
    'COUNTER_RESET' => 'Compteur remis à zéro (rechargement)',
    'STATE_IN_SERVICE' => 'Remis en service',
    'STATE_OUT_OF_SERVICE' => 'Mis hors service',
    'STATE_FAULT' => 'Passé en panne',
    'DOOR_OPENED' => 'Coffre ouvert',
    'DOOR_CLOSED' => 'Coffre fermé',
    _ when kind.startsWith('COMMAND_DONE_') => 'Commande exécutée : ${abmCommandLabel(kind.substring(13))}',
    _ when kind.startsWith('COMMAND_FAILED_') => 'Commande refusée : ${abmCommandLabel(kind.substring(15))}',
    _ when kind.startsWith('COMMAND_') => 'Commande envoyée : ${abmCommandLabel(kind.substring(8))}',
    _ => kind,
  };
}

String abmCommandLabel(String type) => switch (type) {
  'OUT_OF_SERVICE' => 'mettre hors service',
  'IN_SERVICE' => 'remettre en service',
  'SEND_STATUS' => "demander l'état",
  _ => type,
};
