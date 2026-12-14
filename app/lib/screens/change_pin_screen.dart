import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../session.dart';

/// Choose a personal 6-digit PIN. Shown at first sign-in (or after head office
/// issued a temporary PIN) and from the menu.
class ChangePinScreen extends StatefulWidget {
  const ChangePinScreen({super.key, required this.session, this.firstTime = false});
  final Session session;
  final bool firstTime;

  @override
  State<ChangePinScreen> createState() => _ChangePinScreenState();
}

/// Same rules as the server, checked here first so the agent gets an instant answer.
String? pinProblem(String pin) {
  if (!RegExp(r'^\d{6}$').hasMatch(pin)) return '6 chiffres exactement';
  if (RegExp(r'^(\d)\1{5}$').hasMatch(pin)) return 'Pas six fois le même chiffre';
  final d = pin.split('').map(int.parse).toList();
  final steps = [for (var i = 1; i < 6; i++) d[i] - d[i - 1]];
  if (steps.every((s) => s == 1) || steps.every((s) => s == -1)) return 'Pas de suite comme 123456';
  return null;
}

class _ChangePinScreenState extends State<ChangePinScreen> {
  final _form = GlobalKey<FormState>();
  final _current = TextEditingController();
  final _new = TextEditingController();
  final _confirm = TextEditingController();
  String? _error;
  bool _busy = false;

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.session.changePin(_current.text, _new.text);
      if (!widget.firstTime && mounted) {
        Navigator.pop(context);
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Code PIN modifié')));
      }
    } on ApiException catch (e) {
      setState(() => _error = e.statusCode == 401 ? 'Code PIN actuel incorrect' : e.message);
    } catch (_) {
      setState(() => _error = 'Serveur injoignable.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    InputDecoration deco(String label) => InputDecoration(labelText: label, counterText: '');
    return Scaffold(
      appBar: AppBar(
        title: const Text('Choisir mon code PIN'),
        automaticallyImplyLeading: !widget.firstTime,
        actions: [
          if (widget.firstTime)
            IconButton(
              tooltip: 'Déconnexion',
              icon: const Icon(Icons.logout),
              onPressed: () => widget.session.signOut(),
            ),
        ],
      ),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 380),
          child: Form(
            key: _form,
            child: ListView(
              shrinkWrap: true,
              padding: const EdgeInsets.all(24),
              children: [
                Icon(Icons.lock_reset, size: 48, color: theme.colorScheme.primary),
                const SizedBox(height: 12),
                Text(
                  widget.firstTime
                      ? 'Bienvenue ${widget.session.userName}. Le code reçu du siège est provisoire : choisissez votre code personnel.'
                      : 'Les autres appareils seront déconnectés.',
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 8),
                Text(
                  '6 chiffres, pas de suite (123456), pas de chiffre répété, pas votre numéro.',
                  textAlign: TextAlign.center,
                  style: theme.textTheme.bodySmall,
                ),
                const SizedBox(height: 24),
                TextFormField(
                  key: const Key('current'),
                  controller: _current,
                  obscureText: true,
                  maxLength: 6,
                  keyboardType: TextInputType.number,
                  decoration: deco(widget.firstTime ? 'Code provisoire' : 'Code actuel'),
                  validator: (v) => (v ?? '').length < 4 ? 'Obligatoire' : null,
                ),
                const SizedBox(height: 12),
                TextFormField(
                  key: const Key('new'),
                  controller: _new,
                  obscureText: true,
                  maxLength: 6,
                  keyboardType: TextInputType.number,
                  decoration: deco('Nouveau code'),
                  validator: (v) => pinProblem(v ?? ''),
                ),
                const SizedBox(height: 12),
                TextFormField(
                  key: const Key('confirm'),
                  controller: _confirm,
                  obscureText: true,
                  maxLength: 6,
                  keyboardType: TextInputType.number,
                  decoration: deco('Confirmer le nouveau code'),
                  validator: (v) => v == _new.text ? null : 'Les deux codes diffèrent',
                ),
                if (_error != null) Text(_error!, style: TextStyle(color: theme.colorScheme.error)),
                const SizedBox(height: 16),
                FilledButton(
                  style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
                  onPressed: _busy ? null : _save,
                  child: const Text('Enregistrer mon code'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
