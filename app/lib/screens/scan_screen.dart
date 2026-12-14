import 'package:material_ui/material_ui.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../models.dart';
import '../ui.dart';

/// Scans the QR shown in the customer's wallet app (Orange Money, MTN MoMo,
/// Moov Money, Wave) and returns their number. Without a camera (or if the
/// QR cannot be read), the content can be pasted or the number typed.
class ScanScreen extends StatefulWidget {
  const ScanScreen({super.key});

  @override
  State<ScanScreen> createState() => _ScanScreenState();
}

class _ScanScreenState extends State<ScanScreen> {
  final _manual = TextEditingController();
  bool _done = false;
  String? _error;

  @override
  void dispose() {
    _manual.dispose();
    super.dispose();
  }

  void _use(String payload) {
    if (_done) return;
    final phone = phoneFromQr(payload);
    if (phone == null) {
      setState(() => _error = 'Ce QR ne contient pas de numéro ivoirien. Saisissez le numéro.');
      return;
    }
    _done = true;
    Navigator.pop(context, phone);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Scanner le QR du client')),
    body: ListView(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
      children: [
        Constrained(
          maxWidth: 560,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text(
                'Le client ouvre son application (Orange Money, MoMo, Moov Money ou Wave) '
                'et affiche son QR « Recevoir » ou « Mon code ».',
                style: TextStyle(color: Brand.muted),
              ),
              const SizedBox(height: 12),
              ClipRRect(
                borderRadius: BorderRadius.circular(20),
                child: AspectRatio(
                  aspectRatio: 1,
                  child: ColoredBox(
                    color: Colors.black,
                    child: MobileScanner(
                      onDetect: (capture) {
                        final raw = capture.barcodes.map((b) => b.rawValue).nonNulls.firstOrNull;
                        if (raw != null) _use(raw);
                      },
                      errorBuilder: (context, error) => const Center(
                        child: Padding(
                          padding: EdgeInsets.all(24),
                          child: Text(
                            'Caméra indisponible : saisissez le numéro ou collez le contenu du QR ci-dessous.',
                            textAlign: TextAlign.center,
                            style: TextStyle(color: Colors.white70),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 16),
              TextField(
                controller: _manual,
                decoration: const InputDecoration(labelText: 'Numéro ou contenu du QR'),
                onSubmitted: _use,
              ),
              if (_error != null) ...[
                const SizedBox(height: 8),
                Text(
                  _error!,
                  style: const TextStyle(color: Brand.danger, fontWeight: FontWeight.w600),
                ),
              ],
              const SizedBox(height: 12),
              FilledButton(onPressed: () => _use(_manual.text), child: const Text('Utiliser')),
            ],
          ),
        ),
      ],
    ),
  );
}
