import 'package:civmm_agent/api.dart';
import 'package:civmm_agent/models.dart';
import 'package:civmm_agent/offline_queue.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

class FakeApi implements KioskApi {
  FakeApi({this.fail = false, this.reject = const {}});
  final bool fail;
  final Set<String> reject;
  final received = <Operation>[];

  @override
  Future<Map<String, int>> balances() async => {'CASH': 0};

  @override
  Future<Map<String, dynamic>> reconcile(
    Map<String, int> counted, {
    bool post = false,
  }) async => {};

  @override
  Future<List<SyncResult>> sync(List<Operation> ops) async {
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

Operation op(
  String id, {
  OperationType type = OperationType.cashIn,
  int amount = 10000,
}) => Operation(
  clientId: id,
  type: type,
  amount: amount,
  operator: Operator.wave,
  customerPhone: '0707070707',
  occurredAt: DateTime.utc(2026, 12, 14, 9),
  recordedBy: 'agent-1',
);

void main() {
  late OfflineQueue queue;

  setUp(() async {
    SharedPreferences.setMockInitialValues({});
    queue = OfflineQueue(await SharedPreferences.getInstance());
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
    expect(queue.pending.map((o) => o.clientId), ['b']);
    expect(queue.rejected, {'b': 'insufficient balance'});

    await queue.discard('b');
    expect(queue.pending, isEmpty);
    expect(queue.rejected, isEmpty);
  });

  test('formats francs without decimals', () {
    expect(formatXof(25000).replaceAll(RegExp(r'\s'), ' '), '25 000 F CFA');
  });
}
