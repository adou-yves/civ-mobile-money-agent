import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../session.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key, required this.session});
  final Session session;

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _phone = TextEditingController();
  final _pin = TextEditingController();
  String? _error;
  bool _busy = false;

  Future<void> _submit() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.session.signIn(_phone.text.trim(), _pin.text.trim());
    } on ApiException catch (e) {
      setState(() => _error = e.statusCode == 400 ? 'Numéro ou code PIN incorrect' : e.friendly);
    } catch (_) {
      setState(() => _error = 'Serveur injoignable. Vérifiez la connexion internet.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 380),
          child: ListView(
            shrinkWrap: true,
            padding: const EdgeInsets.all(24),
            children: [
              Icon(Icons.storefront, size: 56, color: theme.colorScheme.primary),
              const SizedBox(height: 12),
              Text('Kiosque Mobile Money', textAlign: TextAlign.center, style: theme.textTheme.headlineSmall),
              const SizedBox(height: 4),
              Text('Mobile money · GAB / ABM', textAlign: TextAlign.center, style: theme.textTheme.bodySmall),
              if (widget.session.notice != null) ...[
                const SizedBox(height: 16),
                Card(
                  child: ListTile(leading: const Icon(Icons.lock_clock), title: Text(widget.session.notice!)),
                ),
              ],
              const SizedBox(height: 32),
              TextField(
                key: const Key('phone'),
                controller: _phone,
                keyboardType: TextInputType.phone,
                decoration: const InputDecoration(labelText: 'Numéro de téléphone', prefixText: '+225 '),
              ),
              const SizedBox(height: 16),
              TextField(
                key: const Key('pin'),
                controller: _pin,
                obscureText: true,
                keyboardType: TextInputType.number,
                maxLength: 6,
                decoration: const InputDecoration(labelText: 'Code PIN'),
                onSubmitted: (_) => _submit(),
              ),
              if (_error != null) Text(_error!, style: TextStyle(color: theme.colorScheme.error)),
              const SizedBox(height: 16),
              FilledButton(
                style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
                onPressed: _busy ? null : _submit,
                child: const Text('Se connecter'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
