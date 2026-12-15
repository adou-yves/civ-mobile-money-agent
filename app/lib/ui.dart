import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import 'models.dart';

/// Kiosque Express brand: deep ocean ink for trust, mint for money in, coral
/// for money out, mango and lilac to keep it friendly. Our own palette.
class Brand {
  static const ink = Color(0xFF0B2A3C);
  static const primary = Color(0xFF0F3D57);
  static const primaryLight = Color(0xFF1B6F8A);
  static const accent = Color(0xFF16B98A);
  static const mint = Color(0xFF2BD9A0);
  static const mango = Color(0xFFFFB020);
  static const coral = Color(0xFFFF5C5C);
  static const lilac = Color(0xFF7C6CF2);
  static const sky = Color(0xFF3BA7F5);
  static const danger = Color(0xFFE5484D);
  static const warning = Color(0xFFF08C00);
  static const background = Color(0xFFF2F4F8);
  static const text = Color(0xFF0F1C2A);
  static const muted = Color(0xFF6B7785);
  static const font = 'Manrope';

  /// The hero gradient: night sea to lagoon.
  static const hero = [Color(0xFF0B2A3C), Color(0xFF12496A), Color(0xFF1D7C8F)];

  /// A soft shadow under cards.
  static const shadow = [BoxShadow(color: Color(0x140B2A3C), blurRadius: 18, offset: Offset(0, 6))];
}

ThemeData appTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: Brand.primary,
    primary: Brand.primary,
    secondary: Brand.accent,
    tertiary: Brand.mango,
    surface: Colors.white,
    error: Brand.danger,
  );
  final rounded = RoundedRectangleBorder(borderRadius: BorderRadius.circular(16));
  return ThemeData(
    useMaterial3: true,
    fontFamily: Brand.font,
    colorScheme: scheme,
    scaffoldBackgroundColor: Brand.background,
    appBarTheme: const AppBarTheme(
      backgroundColor: Brand.background,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      scrolledUnderElevation: 0,
      titleTextStyle: TextStyle(
        fontFamily: Brand.font,
        fontSize: 20,
        fontWeight: FontWeight.w800,
        color: Brand.text,
        letterSpacing: -0.3,
      ),
    ),
    cardTheme: CardThemeData(
      color: Colors.white,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(22)),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size.fromHeight(54),
        shape: rounded,
        textStyle: const TextStyle(fontFamily: Brand.font, fontSize: 16, fontWeight: FontWeight.w700),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size.fromHeight(50),
        shape: rounded,
        side: const BorderSide(color: Color(0xFFD5DCE4)),
        textStyle: const TextStyle(fontFamily: Brand.font, fontWeight: FontWeight.w700),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: BorderSide.none),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: Color(0xFFE2E6EB)),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: Brand.primary, width: 1.6),
      ),
    ),
    chipTheme: const ChipThemeData(
      side: BorderSide.none,
      backgroundColor: Colors.white,
      selectedColor: Color(0xFFD7F5EA),
      shape: StadiumBorder(),
      labelStyle: TextStyle(fontFamily: Brand.font, fontWeight: FontWeight.w600),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: Colors.white,
      surfaceTintColor: Colors.transparent,
      indicatorColor: const Color(0xFFD7F5EA),
      labelTextStyle: WidgetStateProperty.all(
        const TextStyle(fontFamily: Brand.font, fontSize: 12, fontWeight: FontWeight.w700),
      ),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: Brand.ink,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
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

/// The large card at the top of a home screen: one total and what it is made of,
/// on the brand gradient with a few soft shapes.
class HeroCard extends StatelessWidget {
  const HeroCard({
    super.key,
    required this.label,
    required this.amount,
    this.lines = const [],
    this.badge,
    this.footer,
  });
  final String label;
  final int amount;
  final List<(String, int)> lines;
  final Widget? badge;

  /// A short line under the figures, e.g. "Zéro espèces au guichet".
  final Widget? footer;

  @override
  Widget build(BuildContext context) {
    const white70 = TextStyle(color: Colors.white70, fontSize: 13, fontWeight: FontWeight.w500);
    Widget blob(double size, Color color) => Container(
      width: size,
      height: size,
      decoration: BoxDecoration(color: color, shape: BoxShape.circle),
    );
    return Container(
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(28),
        gradient: const LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: Brand.hero),
        boxShadow: const [BoxShadow(color: Color(0x330B2A3C), blurRadius: 24, offset: Offset(0, 10))],
      ),
      child: Stack(
        children: [
          Positioned(right: -40, top: -50, child: blob(170, Colors.white.withValues(alpha: 0.06))),
          Positioned(right: 60, bottom: -70, child: blob(140, Brand.mint.withValues(alpha: 0.16))),
          Positioned(right: 22, top: 58, child: blob(18, Brand.mango.withValues(alpha: 0.9))),
          Padding(
            padding: const EdgeInsets.fromLTRB(22, 20, 22, 20),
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
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 34,
                      fontWeight: FontWeight.w800,
                      letterSpacing: -0.6,
                    ),
                  ),
                ),
                if (lines.isNotEmpty) ...[
                  const SizedBox(height: 14),
                  Wrap(
                    spacing: 10,
                    runSpacing: 8,
                    children: [
                      for (final (l, v) in lines)
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                          decoration: BoxDecoration(
                            color: Colors.white.withValues(alpha: 0.1),
                            borderRadius: BorderRadius.circular(14),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(l, style: white70.copyWith(fontSize: 12)),
                              Text(
                                formatXof(v),
                                style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 15),
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
                ],
                if (footer != null) ...[const SizedBox(height: 12), footer!],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// A small label on the hero card ("Zéro espèces", "4 GAB en service").
class HeroTag extends StatelessWidget {
  const HeroTag({super.key, required this.icon, required this.text, this.color = Brand.mint});
  final IconData icon;
  final String text;
  final Color color;
  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Container(
        padding: const EdgeInsets.all(4),
        decoration: BoxDecoration(color: color, shape: BoxShape.circle),
        child: Icon(icon, size: 12, color: Brand.ink),
      ),
      const SizedBox(width: 8),
      Flexible(
        child: Text(
          text,
          style: const TextStyle(color: Colors.white, fontSize: 12.5, fontWeight: FontWeight.w600),
        ),
      ),
    ],
  );
}

/// A coloured shortcut tile with its label, as in a banking app's action row. Place in a Row.
class QuickAction extends StatelessWidget {
  const QuickAction({super.key, required this.icon, required this.label, required this.onTap, this.color});
  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final c = color ?? Brand.primary;
    return Expanded(
      child: Semantics(
        button: true,
        label: label,
        excludeSemantics: true,
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 4),
          child: Material(
            color: Colors.white,
            borderRadius: BorderRadius.circular(20),
            child: InkWell(
              borderRadius: BorderRadius.circular(20),
              onTap: onTap,
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 4),
                child: Column(
                  children: [
                    Container(
                      width: 44,
                      height: 44,
                      decoration: BoxDecoration(
                        gradient: LinearGradient(
                          begin: Alignment.topLeft,
                          end: Alignment.bottomRight,
                          colors: [c.withValues(alpha: 0.18), c.withValues(alpha: 0.08)],
                        ),
                        borderRadius: BorderRadius.circular(14),
                      ),
                      child: Icon(icon, color: c, size: 24),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      label,
                      textAlign: TextAlign.center,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: Brand.text),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// One tip in the stories row: a short title on a bright tile, more on tap.
class Tip {
  const Tip(this.title, this.body, this.icon, this.colors);
  final String title;
  final String body;
  final IconData icon;
  final List<Color> colors;
}

/// A row of bright tiles with tips, like the stories in a banking app.
class TipStories extends StatelessWidget {
  const TipStories({super.key, required this.tips});
  final List<Tip> tips;

  void _open(BuildContext context, Tip t) => showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    backgroundColor: Colors.white,
    builder: (_) => Padding(
      padding: const EdgeInsets.fromLTRB(24, 0, 24, 32),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 52,
            height: 52,
            decoration: BoxDecoration(
              gradient: LinearGradient(colors: t.colors),
              borderRadius: BorderRadius.circular(16),
            ),
            child: Icon(t.icon, color: Colors.white, size: 28),
          ),
          const SizedBox(height: 14),
          Text(t.title.replaceAll('\n', ' '), style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
          const SizedBox(height: 8),
          Text(t.body, style: const TextStyle(fontSize: 15, height: 1.45)),
        ],
      ),
    ),
  );

  @override
  Widget build(BuildContext context) => SizedBox(
    height: 112,
    child: ListView.separated(
      scrollDirection: Axis.horizontal,
      itemCount: tips.length,
      separatorBuilder: (_, _) => const SizedBox(width: 10),
      itemBuilder: (context, i) {
        final t = tips[i];
        return Semantics(
          button: true,
          label: t.title.replaceAll('\n', ' '),
          excludeSemantics: true,
          onTap: () => _open(context, t),
          child: GestureDetector(
            onTap: () => _open(context, t),
            child: Container(
              width: 96,
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(20),
                gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: t.colors),
                border: Border.all(color: Colors.white, width: 2),
                boxShadow: Brand.shadow,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(t.icon, color: Colors.white, size: 26),
                  const Spacer(),
                  Text(
                    t.title,
                    maxLines: 3,
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 12,
                      fontWeight: FontWeight.w800,
                      height: 1.15,
                    ),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    ),
  );
}

/// Working GABs elsewhere, nearest first: where to send a customer the point cannot serve.
class GabAlternatives extends StatelessWidget {
  const GabAlternatives({super.key, required this.alternatives, this.max = 3});
  final List<dynamic> alternatives;
  final int max;
  @override
  Widget build(BuildContext context) {
    if (alternatives.isEmpty) {
      return const Padding(
        padding: EdgeInsets.symmetric(vertical: 8),
        child: Text('Aucun autre GAB en service pour le moment : prévenez le siège.'),
      );
    }
    return Column(
      children: [
        for (final a in alternatives.take(max).cast<Map>())
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Row(
              children: [
                Container(
                  width: 40,
                  height: 40,
                  decoration: BoxDecoration(
                    color: Brand.accent.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: const Icon(Icons.atm, color: Brand.accent),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('${a['name']}', style: const TextStyle(fontWeight: FontWeight.w700)),
                      Text(
                        '${a['commune'] ?? ''}${a['km'] != null ? ' · ${(a['km'] as num).toStringAsFixed(1).replaceAll('.', ',')} km' : ''}',
                        style: const TextStyle(color: Brand.muted, fontSize: 12.5),
                      ),
                    ],
                  ),
                ),
                const Pill('En service', Brand.accent),
              ],
            ),
          ),
      ],
    );
  }
}

/// A white rounded block with a title, holding a list or a form.
class Section extends StatelessWidget {
  const Section({super.key, required this.title, required this.children, this.trailing, this.padding});
  final String title;
  final List<Widget> children;
  final Widget? trailing;
  final EdgeInsets? padding;

  @override
  Widget build(BuildContext context) => DecoratedBox(
    decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(22), boxShadow: Brand.shadow),
    child: Padding(
      padding: padding ?? const EdgeInsets.fromLTRB(18, 16, 18, 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  title,
                  style: const TextStyle(fontSize: 16.5, fontWeight: FontWeight.w800, letterSpacing: -0.2),
                ),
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
