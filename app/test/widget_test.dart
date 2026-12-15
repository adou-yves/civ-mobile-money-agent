import 'package:civmm_agent/api.dart';
import 'package:civmm_agent/main.dart' show apiUrlProblem;
import 'package:civmm_agent/models.dart';
import 'package:civmm_agent/offline_queue.dart';
import 'package:civmm_agent/ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

class FakeApi implements SyncApi {
  FakeApi({this.fail = false, this.reject = const {}});
  final bool fail;
  final Set<String> reject;
  final received = <Operation>[];

  @override
  Future<List<SyncResult>> sync(String kioskId, List<Operation> ops) async {
    if (fail) throw Exception('offline');
    received.addAll(ops);
    return [
      for (final o in ops)
        reject.contains(o.clientId)
            ? SyncResult(o.clientId, 'rejected', 'insufficient balance')
            : SyncResult(o.clientId, 'recorded'),
    ];
  }
}

Operation op(String id, {OperationType type = OperationType.cashIn, int amount = 10000}) => Operation(
  clientId: id,
  type: type,
  amount: amount,
  operator: 'WAVE',
  customerPhone: '0707070707',
  occurredAt: DateTime.utc(2026, 12, 14, 9),
  recordedBy: 'agent-1',
);

void main() {
  test('release builds refuse an API without HTTPS, except on this computer', () {
    expect(apiUrlProblem('https://api.kiosque.ci', release: true), isNull);
    expect(apiUrlProblem('http://localhost:3000', release: true), isNull);
    expect(apiUrlProblem('http://api.kiosque.ci', release: true), isNotNull);
    expect(apiUrlProblem('http://192.168.1.20:3000', release: false), isNull);
    expect(apiUrlProblem('nonsense', release: false), isNotNull);
  });

  late OfflineQueue queue;

  setUp(() async {
    SharedPreferences.setMockInitialValues({});
    queue = OfflineQueue(await SharedPreferences.getInstance(), 'kiosk-1');
  });

  test('operation JSON matches the backend contract', () {
    final j = op('a').toJson();
    expect(j['type'], 'CASH_IN');
    expect(j['operator'], 'WAVE');
    expect(j['customer'], {'phone': '0707070707'});
    expect(j['occurredAt'], '2026-12-14T09:00:00.000Z');
    expect(Operation.fromJson(j).toJson(), j);
  });

  test('queue survives a network failure and empties once synced', () async {
    await queue.add(op('a'));
    await queue.add(op('b'));
    await expectLater(queue.flush(FakeApi(fail: true)), throwsException);
    expect(queue.pending.length, 2);

    final api = FakeApi(reject: {'b'});
    expect(await queue.flush(api), 1);
    expect(queue.pending, isEmpty); // rejected items leave the queue but stay listed
    expect(queue.rejected, {'b': 'insufficient balance'});

    await queue.discard('b');
    expect(queue.pending, isEmpty);
    expect(queue.rejected, isEmpty);
  });

  test('platforms come from the server, including an ABM', () {
    Platforms.all = [
      Platform.fromJson({'code': 'ORANGE', 'name': 'Orange Money', 'color': '#FF7900', 'kind': 'MOBILE_MONEY'}),
      Platform.fromJson({'code': 'ABM', 'name': 'GAB / ABM', 'color': '#6A1B9A', 'kind': 'ABM', 'active': true}),
    ];
    final abm = Platforms.byCode('ABM')!;
    expect(abm.isAbm, isTrue);
    expect(abm.accounts, ['MACHINE_ABM', 'FLOAT_ABM']);
    expect(abm.colorHex, '#6A1B9A');
    expect(abm.agentTypes.first, OperationType.abmLoad);
    expect(accountLabel('MACHINE_ABM'), 'Cash dans le GAB');
    expect(accountLabel('FLOAT_ABM'), 'Dû par la banque');
    expect(accountLabel('FLOAT_ORANGE'), 'Orange Money');
    expect(accountColor('FLOAT_ORANGE'), 0xFFFF7900);
  });

  test('formats francs without decimals', () {
    expect(formatXof(25000).replaceAll(RegExp(r'\s'), ' '), '25 000 F CFA');
  });

  test('amounts are typed with thousands separators and read back', () {
    final v = ThousandsFormatter().formatEditUpdate(TextEditingValue.empty, const TextEditingValue(text: '1500000'));
    expect(v.text, '1 500 000');
    expect(parseAmount(v.text), 1500000);
    expect(parseAmount(''), 0);
  });

  test('ABM health and timeline read in plain French', () {
    expect(abmHealthLabel('FAULT').$1, 'En panne');
    expect(abmHealthLabel('LOW_CASH').$1, 'Cash bas');
    expect(abmHealthLabel('NOT_CONNECTED').$1, 'Non connecté');
    expect(abmEventLabel('FAULT:Bourrage cassette 2'), 'Panne : Bourrage cassette 2');
    expect(abmEventLabel('COMMAND_DONE_OUT_OF_SERVICE'), 'Commande exécutée : mettre hors service');
  });

  test('machine deposits and withdrawals read in plain French', () {
    expect(orderStatusLabel('DEPOSIT', 'TO_SEND').$1, 'Billets reçus : envoyez la monnaie');
    expect(orderStatusLabel('WITHDRAWAL', 'FAILED').$1, 'Retrait non abouti');
    expect(orderStatusLabel('WITHDRAWAL', 'AWAITING_PAYMENT').$1, 'Paiement du client en attente');
    expect(orderStatusLabel('WITHDRAWAL', 'CANCELLED').$1, 'Annulé, client remboursé');
    expect(machineReasonLabel('FAULT'), 'Le GAB est en panne');
    expect(abmEventLabel('CODE_WITHDRAWAL'), 'Retrait avec code agent');
    expect(
      ApiException(422, '{"message":"the machine pays multiples of 5000 XOF"}').message,
      'Le GAB paie des multiples de ${formatXof(5000)}',
    );
    expect(
      ApiException(422, '{"message":"the ABM at this point serves this operation: give the customer a code"}').message,
      'Le GAB du point sert cette opération : donnez un code au client',
    );
  });

  test('reads the customer number from a wallet app QR', () {
    expect(phoneFromQr('tel:+2250707070707'), '0707070707');
    expect(phoneFromQr('momo://pay?to=%2B2250102030405'), '0102030405');
    expect(phoneFromQr('{"msisdn":"05 05 05 05 05"}'), '0505050505');
    expect(phoneFromQr('https://pay.wave.com/m/M_abc'), isNull);
  });

  testWidgets('a cash-free agent sees the nearest working GABs', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: appTheme(),
        home: const Scaffold(
          body: GabAlternatives(
            alternatives: [
              {'name': 'Plateau Cité Administrative', 'commune': 'Plateau', 'km': 4.8},
              {'name': 'Cocody Riviera 2', 'commune': 'Cocody', 'km': 5.4},
            ],
          ),
        ),
      ),
    );
    expect(find.text('Plateau Cité Administrative'), findsOneWidget);
    expect(find.text('Plateau · 4,8 km'), findsOneWidget);
    expect(find.text('En service'), findsNWidgets(2));
    expect(
      ApiException(422, '{"message":"agents do not handle cash: send the customer to a working GAB"}').message,
      'Pas d’espèces au guichet : orientez le client vers un GAB en service',
    );
  });
}
