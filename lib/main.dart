import 'package:flutter/material.dart';

void main() => runApp(const KrishiSurokkhaApp());

const ink = Color(0xFF14251D);
const green = Color(0xFF1F6B45);
const lime = Color(0xFFDCEB9C);
const paper = Color(0xFFF6F7F2);
const muted = Color(0xFF758079);

class KrishiSurokkhaApp extends StatelessWidget {
  const KrishiSurokkhaApp({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'Krishi Surokkha',
        debugShowCheckedModeBanner: false,
        theme: ThemeData(
          useMaterial3: true,
          scaffoldBackgroundColor: paper,
          colorScheme: ColorScheme.fromSeed(seedColor: green, primary: green, surface: Colors.white),
          fontFamily: 'Roboto',
          cardTheme: CardThemeData(color: Colors.white, elevation: 0, margin: EdgeInsets.zero, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18))),
          inputDecorationTheme: InputDecorationTheme(
            filled: true, fillColor: const Color(0xFFF7F8F5), contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
            enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Color(0xFFE8ECE7))),
            focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: green, width: 1.5)),
            labelStyle: const TextStyle(color: muted),
          ),
        ),
        home: const OfficerShell(),
      );
}

class Farmer {
  Farmer({required this.id, required this.name, required this.phone, required this.village, required this.crop, required this.stage, required this.land, this.consent = true});
  final String id, name, phone, village, crop, stage, land;
  final bool consent;
}

class FarmCase {
  FarmCase({required this.id, required this.farmer, required this.issue, required this.priority, required this.status, required this.date, this.prescription = ''});
  final String id, farmer, issue, priority, date;
  String status, prescription;
}

class OfficerShell extends StatefulWidget {
  const OfficerShell({super.key});
  @override
  State<OfficerShell> createState() => _OfficerShellState();
}

class _OfficerShellState extends State<OfficerShell> {
  int index = 0;
  final farmers = <Farmer>[
    Farmer(id: 'KS-00001', name: 'লক্ষ্মী বেগম', phone: '01712-345678', village: 'চরপাড়া', crop: 'ধান · BRRI dhan28', stage: 'পরিপক্বতা', land: '৫০ শতক'),
    Farmer(id: 'KS-00002', name: 'আব্দুল করিম', phone: '01819-445522', village: 'নয়াবাজার', crop: 'ভুট্টা · বারি ভুট্টা-৯', stage: 'ফুল আসা', land: '১২০ শতক'),
    Farmer(id: 'KS-00003', name: 'রহিমা খাতুন', phone: '01922-703344', village: 'চরপাড়া', crop: 'ধান · BRRI dhan89', stage: 'কুশি', land: '৭৫ শতক'),
  ];
  final cases = <FarmCase>[
    FarmCase(id: 'KC-0018', farmer: 'লক্ষ্মী বেগম', issue: 'ধানের পাতায় বাদামি দাগ', priority: 'উচ্চ', status: 'পরীক্ষাধীন', date: 'আজ, ১০:২০'),
    FarmCase(id: 'KC-0017', farmer: 'আব্দুল করিম', issue: 'সেচ ও মাটির আর্দ্রতা', priority: 'সাধারণ', status: 'ফলো-আপ বাকি', date: 'গতকাল'),
  ];
  final campaigns = <String>['আগাম বন্যা সতর্কতা · ২৮ জন'];
  final pages = const ['Overview', 'Farmers', 'Climate', 'IVR campaigns', 'Clinic cases', 'Follow-ups'];
  final icons = const [Icons.grid_view_rounded, Icons.people_alt_outlined, Icons.cloud_outlined, Icons.call_outlined, Icons.medical_services_outlined, Icons.event_repeat_outlined];

  void addFarmer(Farmer f) => setState(() => farmers.insert(0, f));
  void addCase(FarmCase c) => setState(() => cases.insert(0, c));
  void addCampaign(String name, int count) => setState(() => campaigns.insert(0, '$name · $count জন'));

  @override
  Widget build(BuildContext context) {
    final wide = MediaQuery.sizeOf(context).width >= 900;
    return Scaffold(
      body: Row(children: [
        if (wide) _sidebar(),
        Expanded(child: Column(children: [
          _topBar(wide),
          Expanded(child: IndexedStack(index: index, children: [
            OverviewPage(farmers: farmers, cases: cases, campaigns: campaigns, onAddFarmer: () => _farmerForm(context), onOpen: (i) => setState(() => index = i)),
            FarmersPage(farmers: farmers, onAdd: () => _farmerForm(context)),
            const ClimatePage(),
            CampaignsPage(campaigns: campaigns, onCreate: () => _campaignForm(context)),
            ClinicPage(cases: cases, farmers: farmers, onCreate: () => _caseForm(context), onPrescription: (c) => _prescription(context, c)),
            FollowupsPage(cases: cases),
          ])),
        ])),
      ]),
      bottomNavigationBar: wide ? null : NavigationBar(selectedIndex: index, onDestinationSelected: (v) => setState(() => index = v), destinations: List.generate(pages.length, (i) => NavigationDestination(icon: Icon(icons[i]), label: pages[i].split(' ').first))),
    );
  }

  Widget _sidebar() => Container(width: 244, color: const Color(0xFF163D2B), padding: const EdgeInsets.fromLTRB(18, 26, 12, 20), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [Container(width: 38, height: 38, decoration: BoxDecoration(color: lime, borderRadius: BorderRadius.circular(12)), child: const Icon(Icons.spa_rounded, color: green)), const SizedBox(width: 10), const Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text('কৃষি সুরক্ষা', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 16)), Text('KRISHI SUROKKHA', style: TextStyle(color: Color(0xFFB7CBBE), fontSize: 9, letterSpacing: 1.5))])]),
        const SizedBox(height: 36), const Text('কর্মক্ষেত্র', style: TextStyle(color: Color(0xFF9DB4A5), fontSize: 11, fontWeight: FontWeight.w600)), const SizedBox(height: 10),
        ...List.generate(pages.length, (i) => Padding(padding: const EdgeInsets.only(bottom: 5), child: _navItem(i))),
        const Spacer(), Container(padding: const EdgeInsets.all(12), decoration: BoxDecoration(color: const Color(0xFF23523A), borderRadius: BorderRadius.circular(14)), child: const Row(children: [CircleAvatar(radius: 18, backgroundColor: lime, child: Text('SA', style: TextStyle(color: green, fontWeight: FontWeight.bold))), SizedBox(width: 10), Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text('সালমা আক্তার', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w600)), Text('উপসহকারী কৃষি কর্মকর্তা', style: TextStyle(color: Color(0xFFB7CBBE), fontSize: 10))])), Icon(Icons.more_horiz, color: Colors.white70)])),
      ]));

  Widget _navItem(int i) => InkWell(onTap: () => setState(() => index = i), borderRadius: BorderRadius.circular(11), child: Container(padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11), decoration: BoxDecoration(color: index == i ? const Color(0xFF2F6247) : Colors.transparent, borderRadius: BorderRadius.circular(11)), child: Row(children: [Icon(icons[i], color: index == i ? lime : const Color(0xFFC0CEC5), size: 19), const SizedBox(width: 12), Text(pages[i], style: TextStyle(color: index == i ? Colors.white : const Color(0xFFD2DDD6), fontSize: 13, fontWeight: index == i ? FontWeight.w600 : FontWeight.w400))])));

  Widget _topBar(bool wide) => Container(height: 76, padding: EdgeInsets.symmetric(horizontal: wide ? 30 : 18), decoration: const BoxDecoration(color: Colors.white, border: Border(bottom: BorderSide(color: Color(0xFFEAEEE9)))), child: Row(children: [if (!wide) const Icon(Icons.spa_rounded, color: green), if (!wide) const SizedBox(width: 8), Text(pages[index], style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w700, color: ink)), const Spacer(), if (wide) Container(width: 250, height: 38, padding: const EdgeInsets.symmetric(horizontal: 12), decoration: BoxDecoration(color: paper, borderRadius: BorderRadius.circular(10)), child: const Row(children: [Icon(Icons.search, color: muted, size: 19), SizedBox(width: 8), Text('কৃষক বা কেস খুঁজুন', style: TextStyle(color: muted, fontSize: 12))])), const SizedBox(width: 13), Stack(children: [IconButton(onPressed: () => setState(() => index = 2), icon: const Icon(Icons.notifications_none_rounded, color: ink)), Positioned(right: 10, top: 9, child: Container(width: 7, height: 7, decoration: const BoxDecoration(color: Color(0xFFE27E4B), shape: BoxShape.circle)))]), if (wide) const SizedBox(width: 8), if (wide) const CircleAvatar(radius: 17, backgroundColor: Color(0xFFE6EFE8), child: Text('SA', style: TextStyle(color: green, fontSize: 11, fontWeight: FontWeight.bold)))]));

  Future<void> _farmerForm(BuildContext context) async {
    final name = TextEditingController(), phone = TextEditingController(), village = TextEditingController(), crop = TextEditingController(text: 'ধান · BRRI dhan28'), land = TextEditingController();
    final result = await showDialog<Farmer>(context: context, builder: (ctx) => _FormDialog(title: 'নতুন কৃষক নিবন্ধন', subtitle: 'কৃষকের মৌলিক তথ্য ও জমির বিবরণ যোগ করুন', action: 'কৃষক সংরক্ষণ', fields: [
      _Field(label: 'কৃষকের নাম', controller: name, hint: 'পূর্ণ নাম লিখুন'), _Field(label: 'মোবাইল নম্বর', controller: phone, hint: '01XXXXXXXXX', keyboard: TextInputType.phone), _Field(label: 'গ্রাম', controller: village, hint: 'গ্রামের নাম'), _Field(label: 'ফসল ও জাত', controller: crop, hint: 'যেমন: ধান · BRRI dhan28'), _Field(label: 'জমির পরিমাণ', controller: land, hint: 'যেমন: ৫০ শতক'),
    ], onSave: () { if (name.text.trim().isEmpty || phone.text.trim().isEmpty) return null; return Farmer(id: 'KS-${(farmers.length + 1).toString().padLeft(5, '0')}', name: name.text.trim(), phone: phone.text.trim(), village: village.text.trim().isEmpty ? 'তথ্য নেই' : village.text.trim(), crop: crop.text.trim(), stage: 'নির্ধারণ বাকি', land: land.text.trim().isEmpty ? '—' : land.text.trim()); }));
    if (result != null) addFarmer(result);
  }

  Future<void> _campaignForm(BuildContext context) async {
    final title = TextEditingController(), script = TextEditingController();
    var recipients = 'সব কৃষক';
    final result = await showDialog<(String, int)>(context: context, builder: (ctx) => _FormDialog(title: 'নতুন IVR ক্যাম্পেইন', subtitle: 'বাংলায় রেকর্ড করা সতর্কবার্তা কৃষকের ফোনে পাঠান', action: 'ক্যাম্পেইন তৈরি', fields: [
      _Field(label: 'ক্যাম্পেইনের নাম', controller: title, hint: 'যেমন: আগাম বন্যা সতর্কতা'), _Field(label: 'ভয়েস বার্তার খসড়া', controller: script, hint: 'কৃষককে যে বার্তা শোনানো হবে', maxLines: 4),
      _ChoiceField(label: 'প্রাপক নির্বাচন', value: recipients, options: const ['সব কৃষক', 'চরপাড়া · ধান', 'ফুল আসা পর্যায় · ভুট্টা'], onChanged: (v) => recipients = v),
    ], onSave: () { if (title.text.trim().isEmpty) return null; return (title.text.trim(), recipients == 'চরপাড়া · ধান' ? 18 : recipients.startsWith('ফুল') ? 10 : farmers.length); }));
    if (result != null) addCampaign(result.$1, result.$2);
  }

  Future<void> _caseForm(BuildContext context) async {
    final issue = TextEditingController(), farmer = TextEditingController(text: farmers.first.name), symptoms = TextEditingController();
    var priority = 'সাধারণ';
    final result = await showDialog<FarmCase>(context: context, builder: (ctx) => _FormDialog(title: 'নতুন ক্লিনিক কেস', subtitle: 'সমস্যা নথিভুক্ত করে রোগ নির্ণয় ও চিকিৎসা শুরু করুন', action: 'কেস তৈরি', fields: [
      _ChoiceField(label: 'কৃষক', value: farmer.text, options: farmers.map((f) => f.name).toList(), onChanged: (v) => farmer.text = v), _Field(label: 'সমস্যার শিরোনাম', controller: issue, hint: 'যেমন: পাতায় বাদামি দাগ'), _Field(label: 'লক্ষণ ও পর্যবেক্ষণ', controller: symptoms, hint: 'লক্ষণ, সময়কাল, পূর্বের চিকিৎসা', maxLines: 3), _ChoiceField(label: 'অগ্রাধিকার', value: priority, options: const ['সাধারণ', 'উচ্চ', 'জরুরি'], onChanged: (v) => priority = v),
    ], onSave: () { if (issue.text.trim().isEmpty) return null; return FarmCase(id: 'KC-${(cases.length + 19).toString().padLeft(4, '0')}', farmer: farmer.text, issue: issue.text.trim(), priority: priority, status: 'পরীক্ষাধীন', date: 'এখন'); }));
    if (result != null) addCase(result);
  }

  Future<void> _prescription(BuildContext context, FarmCase c) async {
    final controller = TextEditingController(text: c.prescription);
    final saved = await showDialog<String>(context: context, builder: (ctx) => _FormDialog(title: 'কৃষি প্রেসক্রিপশন', subtitle: '${c.farmer} · ${c.id}', action: 'প্রেসক্রিপশন সংরক্ষণ', fields: [_Field(label: 'পরামর্শ ও করণীয়', controller: controller, hint: 'বিশেষজ্ঞ অনুমোদিত, সাশ্রয়ী চিকিৎসা লিখুন', maxLines: 5), _InfoNote(text: 'সংরক্ষণের পর প্রেসক্রিপশনটি কৃষকের ডিজিটাল রেকর্ডে থাকবে। বাংলা ভয়েসে জানাতে IVR ক্যাম্পেইন তৈরি করুন।')], onSave: () => controller.text.trim().isEmpty ? null : controller.text.trim()));
    if (saved != null) setState(() { c.prescription = saved; c.status = 'ফলো-আপ বাকি'; });
  }
}

class OverviewPage extends StatelessWidget {
  const OverviewPage({super.key, required this.farmers, required this.cases, required this.campaigns, required this.onAddFarmer, required this.onOpen});
  final List<Farmer> farmers; final List<FarmCase> cases; final List<String> campaigns; final VoidCallback onAddFarmer; final ValueChanged<int> onOpen;
  @override
  Widget build(BuildContext context) => _PageBody(children: [
    Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [const Text('সুপ্রভাত, সালমা 👋', style: TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: ink)), const SizedBox(height: 5), Text('আপনার এলাকার কৃষি সেবার আজকের চিত্র', style: TextStyle(color: muted, fontSize: 13))])), if (MediaQuery.sizeOf(context).width > 650) _PrimaryButton(label: 'নতুন কৃষক', icon: Icons.person_add_alt_1, onPressed: onAddFarmer)]),
    const SizedBox(height: 22), const _WeatherBanner(), const SizedBox(height: 18),
    LayoutBuilder(builder: (context, box) { final cols = box.maxWidth > 800 ? 4 : box.maxWidth > 500 ? 2 : 2; return GridView.count(shrinkWrap: true, physics: const NeverScrollableScrollPhysics(), crossAxisCount: cols, crossAxisSpacing: 12, mainAxisSpacing: 12, childAspectRatio: box.maxWidth < 400 ? 1.55 : 1.9, children: [
      _MetricCard(icon: Icons.people_alt_outlined, label: 'নিবন্ধিত কৃষক', value: '${farmers.length}', note: 'এই সেবা এলাকায়', tint: const Color(0xFFE7F1E8)), _MetricCard(icon: Icons.assignment_late_outlined, label: 'সক্রিয় কেস', value: '${cases.where((c) => c.status != 'সমাধান হয়েছে').length}', note: '২টি উচ্চ অগ্রাধিকার', tint: const Color(0xFFFFEEE5)), _MetricCard(icon: Icons.call_outlined, label: 'IVR পৌঁছেছে', value: '৮৬%', note: 'গত ৭ দিনে', tint: const Color(0xFFE8EFF8)), _MetricCard(icon: Icons.event_repeat_outlined, label: 'ফলো-আপ বাকি', value: '${cases.where((c) => c.status == 'ফলো-আপ বাকি').length + 6}', note: 'এই সপ্তাহে', tint: const Color(0xFFF4EAF5)),
    ]); }),
    const SizedBox(height: 20), LayoutBuilder(builder: (context, box) { if (box.maxWidth < 760) return Column(children: [_ClimatePanel(onTap: () => onOpen(2)), const SizedBox(height: 16), _QuickPanel(onOpen: onOpen)]); return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(flex: 6, child: _ClimatePanel(onTap: () => onOpen(2))), const SizedBox(width: 16), Expanded(flex: 4, child: _QuickPanel(onOpen: onOpen))]); }),
    const SizedBox(height: 20), _SectionHeader(title: 'সাম্প্রতিক ক্লিনিক কেস', action: 'সব কেস দেখুন', onTap: () => onOpen(4)), const SizedBox(height: 10), _CaseList(cases: cases.take(3).toList()),
  ]);
}

class _PageBody extends StatelessWidget { const _PageBody({required this.children}); final List<Widget> children; @override Widget build(BuildContext context) => SingleChildScrollView(padding: EdgeInsets.fromLTRB(MediaQuery.sizeOf(context).width > 900 ? 30 : 16, 24, MediaQuery.sizeOf(context).width > 900 ? 30 : 16, 30), child: Center(child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 1300), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children)))); }

class _WeatherBanner extends StatelessWidget { const _WeatherBanner(); @override Widget build(BuildContext context) => Container(padding: const EdgeInsets.all(18), decoration: BoxDecoration(gradient: const LinearGradient(colors: [Color(0xFF24543A), Color(0xFF34764F)]), borderRadius: BorderRadius.circular(18)), child: Row(children: [Container(width: 48, height: 48, decoration: BoxDecoration(color: Colors.white.withValues(alpha: .13), borderRadius: BorderRadius.circular(15)), child: const Icon(Icons.water_drop_outlined, color: Color(0xFFDCEB9C), size: 27)), const SizedBox(width: 14), const Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text('ভারী বৃষ্টি ও বন্যার ঝুঁকি', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 16)), SizedBox(height: 4), Text('চরপাড়া · আগামী ৪৮ ঘণ্টা · ১২টি ধানক্ষেত ঝুঁকিতে', style: TextStyle(color: Color(0xFFD6E4DA), fontSize: 11))])), Container(padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6), decoration: BoxDecoration(color: const Color(0xFFFFD79D), borderRadius: BorderRadius.circular(20)), child: const Text('উচ্চ ঝুঁকি', style: TextStyle(color: Color(0xFF734916), fontWeight: FontWeight.bold, fontSize: 10)))])); }

class _MetricCard extends StatelessWidget { const _MetricCard({required this.icon, required this.label, required this.value, required this.note, required this.tint}); final IconData icon; final String label, value, note; final Color tint; @override Widget build(BuildContext context) => Card(child: Padding(padding: const EdgeInsets.all(15), child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [Row(children: [Container(width: 30, height: 30, decoration: BoxDecoration(color: tint, borderRadius: BorderRadius.circular(9)), child: Icon(icon, color: green, size: 17)), const Spacer(), const Icon(Icons.more_horiz, color: Color(0xFFAFB8B1), size: 18)]), Text(value, style: const TextStyle(color: ink, fontWeight: FontWeight.w800, fontSize: 22)), Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(label, style: const TextStyle(color: ink, fontSize: 11, fontWeight: FontWeight.w600)), Text(note, style: const TextStyle(color: muted, fontSize: 9))])]))); }

class _ClimatePanel extends StatelessWidget { const _ClimatePanel({required this.onTap}); final VoidCallback onTap; @override Widget build(BuildContext context) => Card(child: Padding(padding: const EdgeInsets.all(18), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [const _SectionHeader(title: 'জলবায়ু পর্যবেক্ষণ', action: ''), const SizedBox(height: 14), Row(children: [const _WeatherIcon(icon: Icons.cloudy_snowing), const SizedBox(width: 12), const Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text('বৃষ্টি আসছে', style: TextStyle(color: ink, fontWeight: FontWeight.w700)), Text('মেঘলা · ২৮° · বৃষ্টির সম্ভাবনা ৮০%', style: TextStyle(color: muted, fontSize: 11))])), Text('২৮°', style: TextStyle(fontSize: 23, fontWeight: FontWeight.w700, color: ink))]), const SizedBox(height: 15), const Divider(height: 1), const SizedBox(height: 12), Row(children: [const Icon(Icons.tips_and_updates_outlined, color: green, size: 18), const SizedBox(width: 8), const Expanded(child: Text('পরিপক্ব ধানে নিরাপদ আগাম কাটাইয়ের প্রস্তুতি মূল্যায়ন করুন।', style: TextStyle(color: ink, fontSize: 11, height: 1.5))), TextButton(onPressed: onTap, child: const Text('বিস্তারিত'))])]))); }

class _QuickPanel extends StatelessWidget { const _QuickPanel({required this.onOpen}); final ValueChanged<int> onOpen; @override Widget build(BuildContext context) => Card(child: Padding(padding: const EdgeInsets.all(18), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [const _SectionHeader(title: 'দ্রুত কাজ', action: ''), const SizedBox(height: 12), _QuickAction(icon: Icons.person_add_alt_1, title: 'কৃষক নিবন্ধন', subtitle: 'নতুন কৃষক ও জমি যোগ করুন', onTap: () => onOpen(1)), const Divider(height: 18), _QuickAction(icon: Icons.call_outlined, title: 'IVR বার্তা পাঠান', subtitle: 'লক্ষ্যভিত্তিক কল ক্যাম্পেইন', onTap: () => onOpen(3)), const Divider(height: 18), _QuickAction(icon: Icons.medical_services_outlined, title: 'ক্লিনিক কেস খুলুন', subtitle: 'লক্ষণ ও চিকিৎসা নথিভুক্ত করুন', onTap: () => onOpen(4))]))); }

class _QuickAction extends StatelessWidget { const _QuickAction({required this.icon, required this.title, required this.subtitle, required this.onTap}); final IconData icon; final String title, subtitle; final VoidCallback onTap; @override Widget build(BuildContext context) => InkWell(onTap: onTap, child: Row(children: [Icon(icon, color: green, size: 20), const SizedBox(width: 10), Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(title, style: const TextStyle(color: ink, fontSize: 12, fontWeight: FontWeight.w600)), Text(subtitle, style: const TextStyle(color: muted, fontSize: 10))])), const Icon(Icons.chevron_right, size: 18, color: muted)])); }

class FarmersPage extends StatelessWidget { const FarmersPage({super.key, required this.farmers, required this.onAdd}); final List<Farmer> farmers; final VoidCallback onAdd; @override Widget build(BuildContext context) => _PageBody(children: [Row(children: [const Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text('কৃষক ও খামার', style: TextStyle(fontSize: 23, fontWeight: FontWeight.w800, color: ink)), SizedBox(height: 4), Text('ডিজিটাল কৃষক পরিচয় ও ফসলের প্রোফাইল', style: TextStyle(color: muted, fontSize: 12))])), _PrimaryButton(label: 'কৃষক যোগ করুন', icon: Icons.add, onPressed: onAdd)]), const SizedBox(height: 18), _SearchBox(hint: 'নাম, কৃষক ID বা গ্রাম দিয়ে খুঁজুন'), const SizedBox(height: 12), ...farmers.map((f) => Padding(padding: const EdgeInsets.only(bottom: 10), child: _FarmerCard(farmer: f)))]); }

class _FarmerCard extends StatelessWidget { const _FarmerCard({required this.farmer}); final Farmer farmer; @override Widget build(BuildContext context) => Card(child: Padding(padding: const EdgeInsets.all(15), child: Row(children: [CircleAvatar(backgroundColor: const Color(0xFFE6F0E8), child: Text(farmer.name.characters.first, style: const TextStyle(color: green, fontWeight: FontWeight.bold))), const SizedBox(width: 12), Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Row(children: [Flexible(child: Text(farmer.name, style: const TextStyle(fontWeight: FontWeight.w700, color: ink))), const SizedBox(width: 8), _Tag(text: farmer.id, color: const Color(0xFFEFF3EE), foreground: green)]), const SizedBox(height: 4), Text('${farmer.phone} · ${farmer.village}', style: const TextStyle(color: muted, fontSize: 11)), const SizedBox(height: 7), Wrap(spacing: 7, runSpacing: 6, children: [_Tag(text: farmer.crop, color: const Color(0xFFE7F1E8), foreground: green), _Tag(text: '${farmer.land} · ${farmer.stage}', color: const Color(0xFFF3F0E6), foreground: const Color(0xFF79622C))])])), IconButton(onPressed: () {}, icon: const Icon(Icons.chevron_right, color: muted))]))); }

class ClimatePage extends StatelessWidget { const ClimatePage({super.key}); @override Widget build(BuildContext context) => _PageBody(children: [const Text('আবহাওয়া ও ঝুঁকি', style: TextStyle(fontSize: 23, fontWeight: FontWeight.w800, color: ink)), const SizedBox(height: 4), const Text('আবহাওয়া সতর্কতা থেকে ফসলভিত্তিক করণীয়', style: TextStyle(color: muted, fontSize: 12)), const SizedBox(height: 18), const _WeatherBanner(), const SizedBox(height: 16), Card(child: Padding(padding: const EdgeInsets.all(18), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [const _SectionHeader(title: 'সতর্কতা থেকে করণীয়', action: 'খসড়া · কর্মকর্তা অনুমোদন প্রয়োজন'), const SizedBox(height: 14), _RuleRow(code: 'R01', title: 'বন্যা সতর্কতা + পরিপক্ব ধান', body: 'নিরাপদ আগাম কাটাইয়ের প্রস্তুতি মূল্যায়ন করুন', status: 'পর্যালোচনা করুন'), const Divider(height: 20), _RuleRow(code: 'R02', title: 'বন্যা সতর্কতা + অপরিপক্ব ধান', body: 'পানি নিষ্কাশন ও বন্যা সুরক্ষার ব্যবস্থা মূল্যায়ন করুন', status: 'খসড়া'), const Divider(height: 20), _RuleRow(code: 'R06', title: 'ভারী বৃষ্টি + জলাবদ্ধ মাটি', body: 'নিষ্কাশন পর্যালোচনা ও অপ্রয়োজনীয় সেচ বন্ধ রাখুন', status: 'খসড়া')]))), const SizedBox(height: 16), const Card(child: Padding(padding: EdgeInsets.all(18), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text('ডেটা সংযোগ', style: TextStyle(fontWeight: FontWeight.w700, color: ink)), SizedBox(height: 12), _SourceRow(name: 'BMD আবহাওয়া', state: 'প্রোটোটাইপ ডেটা'), _SourceRow(name: 'BAMIS পরামর্শ', state: 'ইন্টিগ্রেশন প্রয়োজন'), _SourceRow(name: 'FFWC বন্যা পূর্বাভাস', state: 'ইন্টিগ্রেশন প্রয়োজন'), _SourceRow(name: 'কর্মকর্তার মাঠ পর্যবেক্ষণ', state: 'ম্যানুয়াল এন্ট্রি')])))]); }

class CampaignsPage extends StatelessWidget { const CampaignsPage({super.key, required this.campaigns, required this.onCreate}); final List<String> campaigns; final VoidCallback onCreate; @override Widget build(BuildContext context) => _PageBody(children: [Row(children: [const Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text('IVR ক্যাম্পেইন', style: TextStyle(fontSize: 23, fontWeight: FontWeight.w800, color: ink)), SizedBox(height: 4), Text('স্মার্টফোন ছাড়াই কৃষকের কাছে বাংলা ভয়েস বার্তা', style: TextStyle(color: muted, fontSize: 12))])), _PrimaryButton(label: 'ক্যাম্পেইন তৈরি', icon: Icons.add, onPressed: onCreate)]), const SizedBox(height: 18), Container(padding: const EdgeInsets.all(18), decoration: BoxDecoration(color: const Color(0xFFE9F0E8), borderRadius: BorderRadius.circular(16)), child: const Row(children: [Icon(Icons.record_voice_over_outlined, color: green, size: 26), SizedBox(width: 12), Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text('কর্মকর্তা-অনুমোদিত বাংলা বার্তা', style: TextStyle(color: ink, fontWeight: FontWeight.w700)), Text('প্রাপক বাছুন, কলের সময় নির্ধারণ করুন এবং কলের ফল দেখুন।', style: TextStyle(color: muted, fontSize: 11))]))])), const SizedBox(height: 18), const _SectionHeader(title: 'সাম্প্রতিক ক্যাম্পেইন', action: ''), const SizedBox(height: 10), ...campaigns.map((c) => Padding(padding: const EdgeInsets.only(bottom: 10), child: Card(child: ListTile(leading: const _WeatherIcon(icon: Icons.call_outlined), title: Text(c, style: const TextStyle(fontWeight: FontWeight.w700, color: ink, fontSize: 13)), subtitle: const Text('বাংলা অডিও · কলের সময়: বিকেল ৪:০০', style: TextStyle(color: muted, fontSize: 10)), trailing: const _Tag(text: 'সম্পন্ন', color: Color(0xFFE7F1E8), foreground: green))))), const Card(child: Padding(padding: EdgeInsets.all(16), child: Row(children: [Icon(Icons.info_outline, color: muted, size: 18), SizedBox(width: 9), Expanded(child: Text('এই প্রোটোটাইপে ক্যাম্পেইন ও প্রাপক স্থানীয়ভাবে সংরক্ষিত হয়। বাস্তব কলের জন্য Asterisk ও লাইসেন্সপ্রাপ্ত টেলিকম সংযোগ প্রয়োজন।', style: TextStyle(color: muted, fontSize: 10, height: 1.5)))])))]); }

class ClinicPage extends StatelessWidget { const ClinicPage({super.key, required this.cases, required this.farmers, required this.onCreate, required this.onPrescription}); final List<FarmCase> cases; final List<Farmer> farmers; final VoidCallback onCreate; final ValueChanged<FarmCase> onPrescription; @override Widget build(BuildContext context) => _PageBody(children: [Row(children: [const Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text('কৃষি ক্লিনিক', style: TextStyle(fontSize: 23, fontWeight: FontWeight.w800, color: ink)), SizedBox(height: 4), Text('কেস, পরীক্ষা ও কৃষি প্রেসক্রিপশন', style: TextStyle(color: muted, fontSize: 12))])), _PrimaryButton(label: 'নতুন কেস', icon: Icons.add, onPressed: onCreate)]), const SizedBox(height: 18), Wrap(spacing: 8, runSpacing: 8, children: [const _Tag(text: 'সব কেস  ১৮', color: Color(0xFFEFF3EE), foreground: ink), const _Tag(text: 'পরীক্ষাধীন  ৫', color: Color(0xFFFFF1DD), foreground: Color(0xFF8A6426)), const _Tag(text: 'ফলো-আপ  ৭', color: Color(0xFFE8EFF8), foreground: const Color(0xFF3E608C))]), const SizedBox(height: 13), ...cases.map((c) => Padding(padding: const EdgeInsets.only(bottom: 10), child: _CaseCard(item: c, onPrescription: () => onPrescription(c))))]); }

class _CaseList extends StatelessWidget { const _CaseList({required this.cases}); final List<FarmCase> cases; @override Widget build(BuildContext context) => Column(children: cases.map((c) => Padding(padding: const EdgeInsets.only(bottom: 9), child: _CaseCard(item: c, onPrescription: () {}))).toList()); }
class _CaseCard extends StatelessWidget { const _CaseCard({required this.item, required this.onPrescription}); final FarmCase item; final VoidCallback onPrescription; @override Widget build(BuildContext context) => Card(child: Padding(padding: const EdgeInsets.all(14), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Container(width: 38, height: 38, decoration: BoxDecoration(color: item.priority == 'উচ্চ' || item.priority == 'জরুরি' ? const Color(0xFFFFEEE5) : const Color(0xFFE7F1E8), borderRadius: BorderRadius.circular(12)), child: Icon(Icons.eco_outlined, color: item.priority == 'উচ্চ' || item.priority == 'জরুরি' ? const Color(0xFFC16E3F) : green, size: 20)), const SizedBox(width: 12), Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(item.issue, style: const TextStyle(fontWeight: FontWeight.w700, color: ink, fontSize: 13)), const SizedBox(height: 3), Text('${item.farmer} · ${item.id} · ${item.date}', style: const TextStyle(color: muted, fontSize: 10)), const SizedBox(height: 8), Wrap(spacing: 7, children: [_Tag(text: item.status, color: item.status == 'ফলো-আপ বাকি' ? const Color(0xFFE8EFF8) : const Color(0xFFFFF1DD), foreground: item.status == 'ফলো-আপ বাকি' ? const Color(0xFF3E608C) : const Color(0xFF8A6426)), _Tag(text: item.priority, color: const Color(0xFFF4F1E8), foreground: const Color(0xFF786128))])])), TextButton(onPressed: onPrescription, child: Text(item.prescription.isEmpty ? 'করণীয়' : 'সম্পাদনা', style: const TextStyle(fontSize: 11)))]))); }

class FollowupsPage extends StatelessWidget { const FollowupsPage({super.key, required this.cases}); final List<FarmCase> cases; @override Widget build(BuildContext context) { final pending = cases.where((c) => c.status == 'ফলো-আপ বাকি').toList(); return _PageBody(children: [const Text('ফলো-আপ ও সুস্থতা', style: TextStyle(fontSize: 23, fontWeight: FontWeight.w800, color: ink)), const SizedBox(height: 4), const Text('চিকিৎসার পর ফসলের অবস্থা যাচাই করুন', style: TextStyle(color: muted, fontSize: 12)), const SizedBox(height: 18), Container(padding: const EdgeInsets.all(18), decoration: BoxDecoration(color: const Color(0xFFE9F0E8), borderRadius: BorderRadius.circular(16)), child: Row(children: [const Icon(Icons.event_available_outlined, color: green, size: 27), const SizedBox(width: 12), Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text('${pending.length + 6}টি ফলো-আপ নির্ধারিত', style: const TextStyle(fontWeight: FontWeight.w700, color: ink)), const Text('এই সপ্তাহে · IVR কল বা মাঠ পরিদর্শন', style: TextStyle(color: muted, fontSize: 11))]))])), const SizedBox(height: 18), const _SectionHeader(title: 'পরবর্তী যোগাযোগ', action: ''), const SizedBox(height: 10), if (pending.isEmpty) const _EmptyState(text: 'এখন কোনো ফলো-আপ বাকি নেই') else ...pending.map((c) => Padding(padding: const EdgeInsets.only(bottom: 9), child: Card(child: ListTile(leading: const CircleAvatar(backgroundColor: Color(0xFFE8EFF8), child: Icon(Icons.call_outlined, color: green)), title: Text(c.farmer, style: const TextStyle(fontWeight: FontWeight.w700, color: ink, fontSize: 13)), subtitle: Text('${c.issue} · ${c.id}', style: const TextStyle(color: muted, fontSize: 10)), trailing: const _Tag(text: 'কল বাকি', color: Color(0xFFFFF1DD), foreground: Color(0xFF8A6426))))))]); } }

class _SectionHeader extends StatelessWidget { const _SectionHeader({required this.title, required this.action, this.onTap}); final String title, action; final VoidCallback? onTap; @override Widget build(BuildContext context) => Row(children: [Expanded(child: Text(title, style: const TextStyle(color: ink, fontWeight: FontWeight.w700, fontSize: 14))), if (action.isNotEmpty) InkWell(onTap: onTap, child: Text(action, style: const TextStyle(color: green, fontWeight: FontWeight.w600, fontSize: 10)))]); }
class _WeatherIcon extends StatelessWidget { const _WeatherIcon({required this.icon}); final IconData icon; @override Widget build(BuildContext context) => Container(width: 42, height: 42, decoration: BoxDecoration(color: const Color(0xFFE7F1E8), borderRadius: BorderRadius.circular(13)), child: Icon(icon, color: green)); }
class _Tag extends StatelessWidget { const _Tag({required this.text, required this.color, required this.foreground}); final String text; final Color color, foreground; @override Widget build(BuildContext context) => Container(padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5), decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(20)), child: Text(text, style: TextStyle(color: foreground, fontWeight: FontWeight.w600, fontSize: 9), maxLines: 1, overflow: TextOverflow.ellipsis)); }
class _PrimaryButton extends StatelessWidget { const _PrimaryButton({required this.label, required this.icon, required this.onPressed}); final String label; final IconData icon; final VoidCallback onPressed; @override Widget build(BuildContext context) => FilledButton.icon(onPressed: onPressed, icon: Icon(icon, size: 17), label: Text(label, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600)), style: FilledButton.styleFrom(padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(11)))); }
class _SearchBox extends StatelessWidget { const _SearchBox({required this.hint}); final String hint; @override Widget build(BuildContext context) => TextField(decoration: InputDecoration(prefixIcon: const Icon(Icons.search, color: muted), hintText: hint, hintStyle: const TextStyle(color: muted, fontSize: 12))); }
class _RuleRow extends StatelessWidget { const _RuleRow({required this.code, required this.title, required this.body, required this.status}); final String code, title, body, status; @override Widget build(BuildContext context) => Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Container(padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 5), decoration: BoxDecoration(color: const Color(0xFFEAF1E9), borderRadius: BorderRadius.circular(6)), child: Text(code, style: const TextStyle(color: green, fontSize: 9, fontWeight: FontWeight.bold))), const SizedBox(width: 10), Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(title, style: const TextStyle(color: ink, fontWeight: FontWeight.w700, fontSize: 12)), const SizedBox(height: 4), Text(body, style: const TextStyle(color: muted, fontSize: 10))])), _Tag(text: status, color: const Color(0xFFFFF1DD), foreground: const Color(0xFF8A6426))]); }
class _SourceRow extends StatelessWidget { const _SourceRow({required this.name, required this.state}); final String name, state; @override Widget build(BuildContext context) => Padding(padding: const EdgeInsets.only(top: 10), child: Row(children: [const Icon(Icons.circle, size: 7, color: Color(0xFFE1A44F)), const SizedBox(width: 9), Expanded(child: Text(name, style: const TextStyle(color: ink, fontSize: 11))), Text(state, style: const TextStyle(color: muted, fontSize: 9))])); }
class _InfoNote extends StatelessWidget { const _InfoNote({required this.text}); final String text; @override Widget build(BuildContext context) => Container(padding: const EdgeInsets.all(12), decoration: BoxDecoration(color: const Color(0xFFEAF1E9), borderRadius: BorderRadius.circular(10)), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [const Icon(Icons.info_outline, color: green, size: 17), const SizedBox(width: 8), Expanded(child: Text(text, style: const TextStyle(color: green, fontSize: 10, height: 1.5)))])); }
class _EmptyState extends StatelessWidget { const _EmptyState({required this.text}); final String text; @override Widget build(BuildContext context) => Card(child: Padding(padding: const EdgeInsets.all(24), child: Center(child: Text(text, style: const TextStyle(color: muted, fontSize: 12))))); }

class _Field { _Field({required this.label, required this.controller, required this.hint, this.keyboard, this.maxLines = 1}); final String label, hint; final TextEditingController controller; final TextInputType? keyboard; final int maxLines; }
class _ChoiceField extends StatelessWidget { const _ChoiceField({required this.label, required this.value, required this.options, required this.onChanged}); final String label, value; final List<String> options; final ValueChanged<String> onChanged; @override Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(label, style: const TextStyle(color: ink, fontWeight: FontWeight.w600, fontSize: 11)), const SizedBox(height: 7), DropdownButtonFormField<String>(value: options.contains(value) ? value : options.first, decoration: const InputDecoration(), items: options.map((o) => DropdownMenuItem(value: o, child: Text(o, style: const TextStyle(fontSize: 12)))).toList(), onChanged: (v) { if (v != null) onChanged(v); })]); }

class _FormDialog extends StatefulWidget { const _FormDialog({required this.title, required this.subtitle, required this.action, required this.fields, required this.onSave}); final String title, subtitle, action; final List<Widget> fields; final dynamic Function() onSave; @override State<_FormDialog> createState() => _FormDialogState(); }
class _FormDialogState extends State<_FormDialog> {
  String? error;

  @override
  Widget build(BuildContext context) => Dialog(
        insetPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 24),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 480, maxHeight: 680),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(22, 20, 16, 12),
                child: Row(children: [
                  Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(widget.title, style: const TextStyle(color: ink, fontWeight: FontWeight.w800, fontSize: 18)),
                    const SizedBox(height: 4),
                    Text(widget.subtitle, style: const TextStyle(color: muted, fontSize: 10)),
                  ])),
                  IconButton(onPressed: () => Navigator.pop(context), icon: const Icon(Icons.close, color: muted)),
                ]),
              ),
              const Divider(height: 1),
              Flexible(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.fromLTRB(22, 16, 22, 10),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: widget.fields.map((field) => Padding(
                      padding: const EdgeInsets.only(bottom: 13),
                      child: field is _Field
                          ? Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                              Text(field.label, style: const TextStyle(color: ink, fontWeight: FontWeight.w600, fontSize: 11)),
                              const SizedBox(height: 7),
                              TextField(controller: field.controller, keyboardType: field.keyboard, maxLines: field.maxLines, decoration: InputDecoration(hintText: field.hint, hintStyle: const TextStyle(fontSize: 11))),
                            ])
                          : field,
                    )).toList(),
                  ),
                ),
              ),
              if (error != null) Padding(padding: const EdgeInsets.symmetric(horizontal: 22), child: Text(error!, style: const TextStyle(color: Colors.red, fontSize: 11))),
              Padding(
                padding: const EdgeInsets.fromLTRB(22, 12, 22, 20),
                child: FilledButton(
                  onPressed: () {
                    final value = widget.onSave();
                    if (value == null) { setState(() => error = 'প্রয়োজনীয় তথ্য পূরণ করুন।'); return; }
                    Navigator.pop(context, value);
                  },
                  style: FilledButton.styleFrom(padding: const EdgeInsets.symmetric(vertical: 13), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(11))),
                  child: Text(widget.action),
                ),
              ),
            ],
          ),
        ),
      );
}
