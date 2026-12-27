import 'package:flutter/material.dart';

abstract final class AppColors {
  static const ink = Color(0xff182044);
  static const muted = Color(0xff59647c);
  static const paper = Color(0xfff4f5f9);
  static const line = Color(0xffdde1e9);
  static const teal = Color(0xff087f79);
  static const peach = Color(0xfff6b77e);
  static const berry = Color(0xffae365c);
  static const violet = Color(0xff5042c6);
  static const paleTeal = Color(0xffeaf3f2);
  static const palePeach = Color(0xfffff1e3);
  static const paleBerry = Color(0xfff8edf1);
}

Color readableAccent(BuildContext context, Color color) =>
    Theme.of(context).brightness == Brightness.dark
    ? Color.lerp(color, Colors.white, .35)!
    : color;

ThemeData technicianTheme({Brightness brightness = Brightness.light}) {
  final dark = brightness == Brightness.dark;
  final ink = dark ? const Color(0xffedf0ee) : AppColors.ink;
  final muted = dark ? const Color(0xffb3bcb9) : AppColors.muted;
  final surface = dark ? const Color(0xff14151c) : Colors.white;
  final paper = dark ? const Color(0xff21232e) : AppColors.paper;
  final line = dark ? const Color(0xff393d54) : AppColors.line;
  final primary = dark ? const Color(0xffc1b7ff) : AppColors.violet;
  final teal = dark ? const Color(0xff9bd2d2) : AppColors.teal;
  return ThemeData(
    useMaterial3: true,
    brightness: brightness,
    scaffoldBackgroundColor: dark ? surface : const Color(0xfff5f7fc),
    colorScheme: ColorScheme.fromSeed(
      seedColor: AppColors.violet,
      brightness: brightness,
      primary: primary,
      secondary: teal,
      onPrimary: dark ? const Color(0xff25195c) : Colors.white,
      surface: surface,
      surfaceContainerLow: paper,
      onSurface: ink,
      onSurfaceVariant: muted,
      outlineVariant: line,
    ),
    textTheme: TextTheme(
      headlineLarge: TextStyle(
        fontSize: 28,
        fontWeight: FontWeight.w700,
        letterSpacing: -.8,
        color: ink,
      ),
      headlineMedium: TextStyle(
        fontSize: 28,
        fontWeight: FontWeight.w600,
        letterSpacing: -.9,
        color: ink,
      ),
      headlineSmall: TextStyle(
        fontSize: 23,
        fontWeight: FontWeight.w600,
        letterSpacing: -.6,
        color: ink,
      ),
      titleLarge: TextStyle(
        fontSize: 19,
        fontWeight: FontWeight.w600,
        letterSpacing: -.4,
        color: ink,
      ),
      titleMedium: TextStyle(
        fontSize: 16,
        fontWeight: FontWeight.w600,
        color: ink,
      ),
      bodyLarge: TextStyle(fontSize: 15, height: 1.5, color: ink),
      bodyMedium: TextStyle(fontSize: 14, height: 1.45, color: ink),
      bodySmall: TextStyle(fontSize: 12, height: 1.4, color: muted),
      labelLarge: TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
    ),
    appBarTheme: AppBarTheme(
      backgroundColor: surface,
      surfaceTintColor: Colors.transparent,
      foregroundColor: ink,
      elevation: 0,
      centerTitle: false,
      titleTextStyle: TextStyle(
        fontSize: 18,
        fontWeight: FontWeight.w700,
        color: ink,
      ),
    ),
    dividerTheme: DividerThemeData(color: line, space: 28),
    bottomSheetTheme: BottomSheetThemeData(
      backgroundColor: surface,
      surfaceTintColor: Colors.transparent,
      showDragHandle: true,
      dragHandleColor: primary,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(30)),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: dark ? paper : surface,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 15),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(15),
        borderSide: BorderSide.none,
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(15),
        borderSide: BorderSide(color: line),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(15),
        borderSide: BorderSide(color: primary, width: 1.6),
      ),
      errorBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(15),
        borderSide: const BorderSide(color: AppColors.berry),
      ),
      hintStyle: TextStyle(color: muted, fontSize: 14),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: primary,
        foregroundColor: dark ? const Color(0xff25195c) : Colors.white,
        minimumSize: const Size(0, 52),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        textStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: ink,
        minimumSize: const Size(0, 50),
        side: BorderSide(color: line),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(foregroundColor: primary),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: surface,
      surfaceTintColor: Colors.transparent,
      indicatorColor: primary,
      elevation: 5,
      shadowColor: ink.withValues(alpha: .15),
      height: 70,
      labelTextStyle: WidgetStateProperty.resolveWith(
        (states) => TextStyle(
          fontSize: 11,
          fontWeight: states.contains(WidgetState.selected)
              ? FontWeight.w700
              : FontWeight.w400,
          color: states.contains(WidgetState.selected) ? primary : muted,
        ),
      ),
      iconTheme: WidgetStateProperty.resolveWith(
        (states) => IconThemeData(
          size: 24,
          color: states.contains(WidgetState.selected)
              ? (dark ? const Color(0xff25195c) : Colors.white)
              : muted,
        ),
      ),
    ),
  );
}
