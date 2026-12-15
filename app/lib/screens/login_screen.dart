import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../session.dart';
import '../ui.dart';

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
    final gab = widget.session.gabOnly;
    Widget blob(double size, Color color) => Container(
      width: size,
      height: size,
      decoration: BoxDecoration(color: color, shape: BoxShape.circle),
    );
    return Scaffold(
      body: ListView(
        padding: EdgeInsets.zero,
        children: [
          // The brand band: night sea gradient, a few playful shapes.
          Container(
            height: 250,
            clipBehavior: Clip.antiAlias,
            decoration: const BoxDecoration(
              gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: Brand.hero),
              borderRadius: BorderRadius.vertical(bottom: Radius.circular(36)),
            ),
            child: Stack(
              children: [
                Positioned(left: -60, top: -40, child: blob(200, Colors.white.withValues(alpha: 0.05))),
                Positioned(right: -30, bottom: -50, child: blob(180, Brand.mint.withValues(alpha: 0.18))),
                Positioned(right: 70, top: 60, child: blob(22, Brand.mango)),
                Positioned(left: 34, top: 40, child: blob(12, Brand.coral)),
                Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Container(
                        width: 76,
                        height: 76,
                        decoration: BoxDecoration(
                          color: Colors.white,
                          borderRadius: BorderRadius.circular(24),
                          boxShadow: const [BoxShadow(color: Color(0x33000000), blurRadius: 20, offset: Offset(0, 8))],
                        ),
                        child: Icon(gab ? Icons.atm : Icons.bolt_rounded, size: 40, color: Brand.primary),
                      ),
                      const SizedBox(height: 14),
                      const Text(
                        'Kiosque Express',
                        style: TextStyle(
                          color: Colors.white,
                          fontSize: 26,
                          fontWeight: FontWeight.w800,
                          letterSpacing: -0.4,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        gab ? 'Réseau 100 % GAB · console du siège' : 'Mobile money · GAB · zéro espèces au guichet',
                        style: const TextStyle(color: Colors.white70, fontWeight: FontWeight.w600),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 400),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(24, 24, 24, 24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (widget.session.notice != null) ...[
                      Card(
                        child: ListTile(leading: const Icon(Icons.lock_clock), title: Text(widget.session.notice!)),
                      ),
                      const SizedBox(height: 16),
                    ],
                    const Text('Bon retour\u00a0!', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 4),
                    Text(
                      gab ? 'Siège : suivez vos GAB et leurs clients.' : 'Connectez-vous à votre point.',
                      style: const TextStyle(color: Brand.muted),
                    ),
                    const SizedBox(height: 20),
                    TextField(
                      key: const Key('phone'),
                      controller: _phone,
                      keyboardType: TextInputType.phone,
                      decoration: const InputDecoration(
                        labelText: 'Numéro de téléphone',
                        prefixText: '+225 ',
                        prefixIcon: Icon(Icons.phone_iphone),
                      ),
                    ),
                    const SizedBox(height: 14),
                    TextField(
                      key: const Key('pin'),
                      controller: _pin,
                      obscureText: true,
                      keyboardType: TextInputType.number,
                      maxLength: 6,
                      decoration: const InputDecoration(labelText: 'Code PIN', prefixIcon: Icon(Icons.lock_outline)),
                      onSubmitted: (_) => _submit(),
                    ),
                    if (_error != null) Text(_error!, style: TextStyle(color: theme.colorScheme.error)),
                    const SizedBox(height: 12),
                    FilledButton(onPressed: _busy ? null : _submit, child: const Text('Se connecter')),
                    const SizedBox(height: 22),
                    const Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Icon(Icons.verified_user_outlined, size: 14, color: Brand.muted),
                        SizedBox(width: 6),
                        Flexible(
                          child: Text(
                            'Connexion chiffrée · session fermée après 30 min',
                            style: TextStyle(color: Brand.muted, fontSize: 12),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
