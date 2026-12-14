import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import 'models.dart';

/// Brand colours: deep petrol blue for trust, emerald for money in, coral for money out.
class Brand {
  static const primary = Color(0xFF0E4D64);
  static const primaryLight = Color(0xFF15768C);
  static const accent = Color(0xFF12B886);
  static const danger = Color(0xFFE03131);
  static const warning = Color(0xFFF08C00);
  static const background = Color(0xFFF3F5F8);
  static const muted = Color(0xFF6B7785);
}

ThemeData appTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: Brand.primary,
    primary: Brand.primary,
    surface: Colors.white,
    error: Brand.danger,
  );
  final rounded = RoundedRectangleBorder(borderRadius: BorderRadius.circular(14));
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: Brand.background,
    appBarTheme: const AppBarTheme(
      backgroundColor: Brand.background,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      scrolledUnderElevation: 0,
      titleTextStyle: TextStyle(fontSize: 20, fontWeight: FontWeight.w700, color: Color(0xFF14202B)),
    ),
    cardTheme: CardThemeData(
      color: Colors.white,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size.fromHeight(54),
        shape: rounded,
        textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(50), shape: rounded),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: const BorderSide(color: Color(0xFFE2E6EB)),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: const BorderSide(color: Brand.primary, width: 1.6),
      ),
    ),
    chipTheme: const ChipThemeData(side: BorderSide.none, backgroundColor: Colors.white),
    navigationBarTheme: const NavigationBarThemeData(
      backgroundColor: Colors.white,
      surfaceTintColor: Colors.transparent,
      indicatorColor: Color(0xFFDCEBF0),
    ),
    dividerTheme: const DividerThemeData(color: Color(0xFFEDF0F3), space: 1),
  );
}

/// Keeps content readable on a wide screen (web, tablet).
class Constrained extends StatelessWidget {
  const Constrained({super.key, required this.child, this.maxWidth = 960});
  final Widget child;
  final double maxWidth;
  @override
  Widget build(BuildContext context) => Align(
    alignment: Alignment.topCenter,
    child: ConstrainedBox(
      constraints: BoxConstraints(maxWidth: maxWidth),
      child: child,
    ),
  );
}

/// The large card at the top of a home screen: one total and what it is made of.
class HeroCard extends StatelessWidget {
  const HeroCard({super.key, required this.label, required this.amount, this.lines = const [], this.badge});
  final String label;
  final int amount;
  final List<(String, int)> lines;
  final Widget? badge;

  @override
  Widget build(BuildContext context) {
    const white70 = TextStyle(color: Colors.white70, fontSize: 13);
    return Container(
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 18),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(24),
        gradient: const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [Brand.primary, Brand.primaryLight],
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(child: Text(label, style: white70)),
              ?badge,
            ],
          ),
          const SizedBox(height: 6),
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text(
              formatXof(amount),
              style: const TextStyle(color: Colors.white, fontSize: 32, fontWeight: FontWeight.w700),
            ),
          ),
          if (lines.isNotEmpty) ...[
            const SizedBox(height: 14),
            Wrap(
              spacing: 24,
              runSpacing: 8,
              children: [
                for (final (l, v) in lines)
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(l, style: white70),
                      Text(
                        formatXof(v),
                        style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600, fontSize: 15),
                      ),
                    ],
                  ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

/// A round shortcut with its label, as in a banking app's action row. Place in a Row.
class QuickAction extends StatelessWidget {
  const QuickAction({super.key, required this.icon, required this.label, required this.onTap, this.color});
  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final Color? color;

  @override
  Widget build(BuildContext context) => Expanded(
    child: Semantics(
      button: true,
      label: label,
      excludeSemantics: true,
      onTap: onTap,
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Column(
            children: [
              Container(
                width: 54,
                height: 54,
                decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(18)),
                child: Icon(icon, color: color ?? Brand.primary, size: 26),
              ),
              const SizedBox(height: 6),
              Text(label, textAlign: TextAlign.center, style: const TextStyle(fontSize: 12.5)),
            ],
          ),
        ),
      ),
    ),
  );
}

/// A white rounded block with a title, holding a list or a form.
class Section extends StatelessWidget {
  const Section({super.key, required this.title, required this.children, this.trailing, this.padding});
  final String title;
  final List<Widget> children;
  final Widget? trailing;
  final EdgeInsets? padding;

  @override
  Widget build(BuildContext context) => Card(
    child: Padding(
      padding: padding ?? const EdgeInsets.fromLTRB(16, 14, 16, 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
              ),
              ?trailing,
            ],
          ),
          const SizedBox(height: 6),
          ...children,
        ],
      ),
    ),
  );
}

/// Coloured round icon for a platform or ledger account.
class AccountAvatar extends StatelessWidget {
  const AccountAvatar({super.key, required this.account, this.size = 40});
  final String account;
  final double size;
  @override
  Widget build(BuildContext context) {
    final code = account.contains('_') ? account.substring(account.indexOf('_') + 1) : account;
    final p = Platforms.byCode(code);
    final icon = account == 'CASH'
        ? Icons.payments_outlined
        : account.startsWith('MACHINE_')
        ? Icons.atm
        : p?.isAbm == true
        ? Icons.account_balance_outlined
        : Icons.phone_android;
    final color = Color(accountColor(account));
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(color: color.withValues(alpha: 0.14), shape: BoxShape.circle),
      child: Icon(icon, color: color, size: size * 0.5),
    );
  }
}

/// A short coloured status label.
class Pill extends StatelessWidget {
  const Pill(this.text, this.color, {super.key});
  final String text;
  final Color color;
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
    decoration: BoxDecoration(color: color.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(20)),
    child: Text(
      text,
      style: TextStyle(color: color, fontWeight: FontWeight.w600, fontSize: 12),
    ),
  );
}

/// "45 000" while typing an amount.
class ThousandsFormatter extends TextInputFormatter {
  static final _f = NumberFormat.decimalPattern('fr');
  @override
  TextEditingValue formatEditUpdate(TextEditingValue oldValue, TextEditingValue newValue) {
    final digits = newValue.text.replaceAll(RegExp(r'\D'), '');
    if (digits.isEmpty) return const TextEditingValue();
    final text = _f.format(int.parse(digits)).replaceAll(' ', ' ').replaceAll(' ', ' ');
    return TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: text.length),
    );
  }
}

/// Reads an amount typed with spaces.
int parseAmount(String text) => int.tryParse(text.replaceAll(RegExp(r'\D'), '')) ?? 0;

/// The signed amount of an operation as the point sees it (+ money in, − money out).
String signedXof(int amount, bool incoming) => '${incoming ? '+' : '−'} ${formatXof(amount)}';

/// "à l'instant", "il y a 3 min", "il y a 2 h".
String ago(String? iso) {
  if (iso == null) return 'jamais';
  final d = DateTime.now().difference(DateTime.parse(iso));
  if (d.inMinutes < 1) return "à l'instant";
  if (d.inHours < 1) return 'il y a ${d.inMinutes} min';
  if (d.inDays < 1) return 'il y a ${d.inHours} h';
  return 'il y a ${d.inDays} j';
}
