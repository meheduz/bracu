// This is a basic Flutter widget test.
//
// To perform an interaction with a widget in your test, use the WidgetTester
// utility in the flutter_test package. For example, you can send tap and scroll
// gestures. You can also use WidgetTester to find child widgets in the widget
// tree, read text, and verify that the values of widget properties are correct.

import 'package:flutter_test/flutter_test.dart';

import 'package:krishi_surokkha/main.dart';

void main() {
  testWidgets('web officer dashboard loads', (WidgetTester tester) async {
    await tester.pumpWidget(const KrishiSurokkhaApp());

    expect(find.text('কৃষি সুরক্ষা'), findsOneWidget);
    expect(find.text('সুপ্রভাত, সালমা 👋'), findsOneWidget);
    expect(find.text('নিবন্ধিত কৃষক'), findsOneWidget);
  });
}
