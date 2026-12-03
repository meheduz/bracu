import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'models.dart';

/// Demo officer accounts. Prototype only: real deployment uses the backend's
/// JWT login (POST /auth/login) with role-based access.
const demoOfficers = [
  Officer(id: 'SAAO-01', name: 'সালমা আক্তার', role: 'উপসহকারী কৃষি কর্মকর্তা', area: 'চরপাড়া ব্লক', pin: '1234'),
  Officer(id: 'ADMIN-01', name: 'উপজেলা প্রশাসক', role: 'প্রশাসক', area: 'উপজেলা', pin: '0000'),
];

String _now() {
  final d = DateTime.now();
  String p(int v) => v.toString().padLeft(2, '0');
  return '${d.year}-${p(d.month)}-${p(d.day)} ${p(d.hour)}:${p(d.minute)}';
}

String _inDays(int days) {
  final d = DateTime.now().add(Duration(days: days));
  String p(int v) => v.toString().padLeft(2, '0');
  return '${d.year}-${p(d.month)}-${p(d.day)}';
}

/// A matched decision rule: which fields it applies to and the proposed action.
class RuleHit {
  RuleHit(this.ruleId, this.title, this.action, this.fieldIds);
  final String ruleId, title, action;
  final List<String> fieldIds;
}

/// Climate-to-action decision engine (spec Module 04, rules R01–R07; R08 runs
/// in [AppStore.recordFollowUp]). Thresholds are placeholders and must be
/// validated by agricultural specialists; output is always a draft.
List<RuleHit> evaluateRules(ClimateAlert alert, List<FieldPlot> fields, Map<String, Farmer> farmersById) {
  final local = fields.where((f) => farmersById[f.farmerId]?.village == alert.village).toList();
  List<String> ids(bool Function(FieldPlot) test) => local.where(test).map((f) => f.id).toList();
  final hits = <RuleHit>[];
  void add(String id, String title, String action, List<String> f) {
    if (f.isNotEmpty) hits.add(RuleHit(id, title, action, f));
  }

  switch (alert.type) {
    case 'flood':
      add('R01', 'বন্যা সতর্কতা + পরিপক্ব ধান', 'নিরাপদ আগাম কাটাইয়ের প্রস্তুতি মূল্যায়ন করুন', ids((f) => f.crop == 'ধান' && f.stage == 'পরিপক্বতা'));
      add('R02', 'বন্যা সতর্কতা + অপরিপক্ব ধান', 'পানি নিষ্কাশন ও বন্যা সুরক্ষার ব্যবস্থা মূল্যায়ন করুন', ids((f) => f.crop == 'ধান' && f.stage != 'পরিপক্বতা'));
    case 'low_moisture':
      add('R03', 'কম আর্দ্রতা + ভুট্টায় ফুল', 'সেচের প্রয়োজনীয়তা অগ্রাধিকার ভিত্তিতে মূল্যায়ন করুন', ids((f) => f.crop == 'ভুট্টা' && f.stage == 'ফুল আসা'));
    case 'heat':
      add('R04', 'তাপপ্রবাহ + গমের দানা পুষ্ট', 'আর্দ্রতা ও তাপ-চাপ ব্যবস্থাপনা পর্যালোচনা করুন', ids((f) => f.crop == 'গম' && f.stage == 'দানা পুষ্ট'));
    case 'salinity':
      add('R05', 'লবণাক্ততা + সংবেদনশীল ফসল', 'নিশ্চিতকরণের জন্য মাটি/পানি পরীক্ষা করুন', ids((f) => f.crop == 'ধান' || f.crop == 'সবজি'));
    case 'heavy_rain':
      add('R06', 'ভারী বৃষ্টি + জলাবদ্ধ ঝুঁকির মাটি', 'নিষ্কাশন পর্যালোচনা করুন ও অপ্রয়োজনীয় সেচ বন্ধ রাখুন', ids((f) => f.floodExposure == 'উচ্চ'));
      add('R01', 'ভারী বৃষ্টি + পরিপক্ব ধান', 'নিরাপদ আগাম কাটাইয়ের প্রস্তুতি মূল্যায়ন করুন', ids((f) => f.crop == 'ধান' && f.stage == 'পরিপক্বতা'));
    case 'disease_weather':
      add('R07', 'রোগ-অনুকূল আবহাওয়া', 'ফসল পরীক্ষা করার পরামর্শ দিন', ids((_) => true));
  }
  return hits;
}

class AppStore extends ChangeNotifier {
  AppStore({this.persist = true});
  final bool persist;
  static const _key = 'krishi_surokkha_v1';

  Officer? officer;
  final farmers = <Farmer>[];
  final fields = <FieldPlot>[];
  final alerts = <ClimateAlert>[];
  final advisories = <Advisory>[];
  final campaigns = <Campaign>[];
  final cases = <FarmCase>[];
  final audit = <AuditEntry>[];

  Map<String, Farmer> get farmersById => {for (final f in farmers) f.id: f};
  Farmer? farmer(String id) => farmersById[id];
  FieldPlot? field(String id) => fields.where((f) => f.id == id).firstOrNull;
  List<FieldPlot> fieldsOf(String farmerId) => fields.where((f) => f.farmerId == farmerId).toList();
  List<FarmCase> casesOf(String farmerId) => cases.where((c) => c.farmerId == farmerId).toList();
  FarmCase? caseById(String id) => cases.where((c) => c.id == id).firstOrNull;

  String _nextId(String prefix, int count, int width) => '$prefix-${(count + 1).toString().padLeft(width, '0')}';

  // ---------- auth ----------
  String? login(String id, String pin) {
    final o = demoOfficers.where((o) => o.id.toLowerCase() == id.trim().toLowerCase() && o.pin == pin.trim()).firstOrNull;
    if (o == null) return 'ভুল কর্মকর্তা ID বা পিন';
    officer = o;
    _log('লগইন');
    return null;
  }

  void logout() {
    officer = null;
    notifyListeners();
  }

  bool get isAdmin => officer?.id.startsWith('ADMIN') ?? false;

  // ---------- registry ----------
  Farmer addFarmer({required String name, required String phone, required String village, bool consent = true}) {
    final f = Farmer(id: _nextId('KS', farmers.length, 5), name: name, phone: phone, village: village, consent: consent, officerId: officer?.id ?? 'SAAO-01');
    farmers.insert(0, f);
    _log('কৃষক নিবন্ধন ${f.id}');
    return f;
  }

  FieldPlot addField({required String farmerId, required String crop, required String variety, required String season, required int land, required String stage, String irrigation = 'তথ্য নেই', String soil = 'তথ্য নেই', String flood = 'মধ্যম'}) {
    final p = FieldPlot(id: _nextId('FL', fields.length, 5), farmerId: farmerId, crop: crop, variety: variety, season: season, landDecimals: land, stage: stage, irrigation: irrigation, soil: soil, floodExposure: flood);
    fields.add(p);
    _log('জমি নিবন্ধন ${p.id} ($farmerId)');
    return p;
  }

  void updateStage(FieldPlot f, String stage) {
    f.stage = stage;
    _log('${f.id} পর্যায় → $stage');
  }

  void setConsent(Farmer f, bool v) {
    f.consent = v;
    _log('${f.id} IVR সম্মতি ${v ? 'চালু' : 'বন্ধ'}');
  }

  // ---------- climate + decision engine ----------
  ClimateAlert addAlert({required String type, required String village, required String source, required String detail}) {
    final a = ClimateAlert(id: _nextId('WA', alerts.length, 4), type: type, village: village, source: source, detail: detail);
    alerts.insert(0, a);
    for (final hit in evaluateRules(a, fields, farmersById)) {
      advisories.insert(0, Advisory(id: _nextId('AD', advisories.length, 4), ruleId: hit.ruleId, alertId: a.id, title: hit.title, action: hit.action, fieldIds: hit.fieldIds));
    }
    _log('জলবায়ু সতর্কতা ${a.id} · ${alertTypeLabel[type]}');
    return a;
  }

  /// Officer approves a draft advisory with a Bengali message → IVR campaign to affected farmers.
  Campaign approveAdvisory(Advisory a, String message, String schedule) {
    a.status = 'approved';
    a.message = message;
    final recipients = a.fieldIds.map((id) => field(id)?.farmerId).whereType<String>().toSet().toList();
    _log('পরামর্শ অনুমোদন ${a.id} (${a.ruleId})');
    return createCampaign(title: a.title, script: message, recipientIds: recipients, schedule: schedule, kind: 'advisory');
  }

  void dismissAdvisory(Advisory a) {
    a.status = 'dismissed';
    _log('পরামর্শ বাতিল ${a.id}');
  }

  // ---------- IVR ----------
  List<Farmer> filterRecipients({String? village, String? crop, String? stage}) => farmers.where((f) {
        if (village != null && f.village != village) return false;
        if (crop == null && stage == null) return true;
        return fieldsOf(f.id).any((p) => (crop == null || p.crop == crop) && (stage == null || p.stage == stage));
      }).toList();

  Campaign createCampaign({required String title, required String script, required List<String> recipientIds, required String schedule, String kind = 'general', String? caseId}) {
    final c = Campaign(id: _nextId('IVR', campaigns.length, 4), title: title, script: script, kind: kind, recipientIds: recipientIds, schedule: schedule, caseId: caseId);
    campaigns.insert(0, c);
    _log('IVR ক্যাম্পেইন ${c.id} · ${recipientIds.length} জন');
    return c;
  }

  /// Simulated dialer. Real calls need Asterisk + licensed telecom; this keeps
  /// the same outputs (answered/unanswered/failed, retry once, consent skip).
  void runCampaign(Campaign c) {
    c.logs.clear();
    for (final id in c.recipientIds) {
      final f = farmer(id);
      if (f == null) continue;
      if (!f.consent) {
        c.logs.add(CallLog(farmerId: id, result: 'failed', attempts: 0));
        continue;
      }
      final roll = (id.hashCode ^ c.id.hashCode).abs() % 10;
      final log = CallLog(farmerId: id, result: roll < 8 ? 'answered' : 'unanswered');
      if (log.result == 'unanswered') {
        log.attempts = 2; // retry mechanism
        if (roll == 8) log.result = 'answered';
      }
      c.logs.add(log);
    }
    c.status = 'completed';
    _log('IVR কল সম্পন্ন ${c.id} · ${c.answered}/${c.recipientIds.length} উত্তর');
  }

  /// Farmer keypad response. 2 = report a problem → IVR-sourced clinic case.
  FarmCase? recordDtmf(Campaign c, CallLog log, String key) {
    log.dtmf = key;
    log.result = 'answered';
    FarmCase? created;
    if (key == '2') {
      final f = fieldsOf(log.farmerId);
      created = openCase(
        farmerId: log.farmerId,
        fieldId: f.isEmpty ? '' : f.first.id,
        issue: 'IVR-এ সমস্যা জানিয়েছেন',
        symptoms: 'কৃষক কিপ্যাডে ২ চেপে সমস্যা জানিয়েছেন (${c.id})। ক্লিনিকে পরীক্ষা প্রয়োজন।',
        priority: 'উচ্চ',
        source: 'ivr',
      );
    }
    if (key == '3') _log('কলব্যাক অনুরোধ ${log.farmerId}');
    notifyListeners();
    _save();
    return created;
  }

  // ---------- clinic ----------
  FarmCase openCase({required String farmerId, required String fieldId, required String issue, required String symptoms, required String priority, String source = 'clinic', int duration = 0, int area = 0, String previous = ''}) {
    final c = FarmCase(id: _nextId('KC', cases.length, 4), farmerId: farmerId, fieldId: fieldId, issue: issue, symptoms: symptoms, priority: priority, date: _now(), source: source, durationDays: duration, affectedDecimals: area, previousTreatment: previous);
    cases.insert(0, c);
    _log('কেস খোলা ${c.id} ($farmerId)');
    return c;
  }

  void addTest(FarmCase c, DiagnosticTest t) {
    c.tests.add(t);
    if (c.status == 'registered') c.status = 'examined';
    _log('পরীক্ষা ${t.id} → ${c.id}');
  }

  String nextTestId() => _nextId('DT', cases.fold(0, (n, c) => n + c.tests.length), 4);

  void setDiagnosis(FarmCase c, String diagnosis) {
    c.diagnosis = diagnosis;
    c.status = 'diagnosed';
    _log('রোগ নির্ণয় ${c.id}');
  }

  /// Issue prescription: printable record + Bengali voice IVR to the farmer + follow-up scheduled.
  Campaign prescribe(FarmCase c, String text, {int followupDays = 7}) {
    c.prescription = text;
    c.status = 'followup';
    c.followups.add(FollowUp(id: '${c.id}-F${c.followups.length + 1}', due: _inDays(followupDays), method: 'IVR'));
    _log('প্রেসক্রিপশন ${c.id}');
    return createCampaign(title: 'প্রেসক্রিপশন · ${c.id}', script: text, recipientIds: [c.farmerId], schedule: 'আজ, বিকেল ৪:০০', kind: 'prescription', caseId: c.id);
  }

  /// R08: persistent symptoms after treatment → reopen and escalate.
  void recordFollowUp(FarmCase c, FollowUp f, String outcome) {
    f.outcome = outcome;
    switch (outcome) {
      case 'recovered':
        c.status = 'closed';
      case 'improving':
        c.followups.add(FollowUp(id: '${c.id}-F${c.followups.length + 1}', due: _inDays(7), method: 'IVR'));
      case 'not_recovered':
        c.reopened++;
        c.status = 'examined';
        c.followups.add(FollowUp(id: '${c.id}-F${c.followups.length + 1}', due: _inDays(3), method: 'মাঠ পরিদর্শন'));
    }
    _log('ফলো-আপ ${f.id} → $outcome');
  }

  void refer(FarmCase c, String level, String reason) {
    c.referral = '$level · $reason';
    c.status = 'referred';
    _log('রেফার ${c.id} → $level');
  }

  void closeCase(FarmCase c) {
    c.status = 'closed';
    _log('কেস বন্ধ ${c.id}');
  }

  List<(FarmCase, FollowUp)> get pendingFollowUps => [
        for (final c in cases)
          if (c.open)
            for (final f in c.followups)
              if (f.outcome == null) (c, f),
      ];

  // ---------- reports ----------
  Map<String, num> get impact {
    final calls = campaigns.expand((c) => c.logs).toList();
    final answered = calls.where((l) => l.result == 'answered').length;
    final closed = cases.where((c) => c.status == 'closed').length;
    final withOutcome = cases.where((c) => c.followups.any((f) => f.outcome != null)).length;
    return {
      'farmers': farmers.length,
      'fields': fields.length,
      'alerts': alerts.length,
      'approved': advisories.where((a) => a.status == 'approved').length,
      'calls': calls.length,
      'reach': calls.isEmpty ? 0 : (answered * 100 / calls.length).round(),
      'cases': cases.length,
      'ivrCases': cases.where((c) => c.source == 'ivr').length,
      'closed': closed,
      'referred': cases.where((c) => c.status == 'referred').length,
      'recovery': withOutcome == 0 ? 0 : (closed * 100 / withOutcome).round(),
    };
  }

  // ---------- persistence ----------
  void _log(String action) {
    audit.insert(0, AuditEntry(_now(), officer?.id ?? '-', action));
    if (audit.length > 300) audit.removeLast();
    notifyListeners();
    _save();
  }

  /// Call after mutating an object directly outside a store method.
  void touch() {
    notifyListeners();
    _save();
  }

  Future<void> _save() async {
    if (!persist) return;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_key, jsonEncode({
      'farmers': farmers.map((e) => e.toJson()).toList(),
      'fields': fields.map((e) => e.toJson()).toList(),
      'alerts': alerts.map((e) => e.toJson()).toList(),
      'advisories': advisories.map((e) => e.toJson()).toList(),
      'campaigns': campaigns.map((e) => e.toJson()).toList(),
      'cases': cases.map((e) => e.toJson()).toList(),
      'audit': audit.map((e) => e.toJson()).toList(),
    }));
  }

  Future<void> load() async {
    if (persist) {
      final raw = (await SharedPreferences.getInstance()).getString(_key);
      if (raw != null) {
        try {
          final j = jsonDecode(raw) as Map<String, dynamic>;
          List<Map<String, dynamic>> l(String k) => (j[k] as List).map((e) => Map<String, dynamic>.from(e)).toList();
          _clear();
          farmers.addAll(l('farmers').map(Farmer.fromJson));
          fields.addAll(l('fields').map(FieldPlot.fromJson));
          alerts.addAll(l('alerts').map(ClimateAlert.fromJson));
          advisories.addAll(l('advisories').map(Advisory.fromJson));
          campaigns.addAll(l('campaigns').map(Campaign.fromJson));
          cases.addAll(l('cases').map(FarmCase.fromJson));
          audit.addAll(l('audit').map(AuditEntry.fromJson));
          notifyListeners();
          return;
        } catch (_) {
          // Corrupt or old-format data: fall back to seed.
        }
      }
    }
    seed();
  }

  void _clear() {
    farmers.clear(); fields.clear(); alerts.clear(); advisories.clear(); campaigns.clear(); cases.clear(); audit.clear();
  }

  /// Sample service area for the demo (spec §20, "Lokkhi" story starts fresh).
  void seed() {
    _clear();
    final karim = addFarmer(name: 'আব্দুল করিম', phone: '01819445522', village: 'নয়াবাজার');
    addField(farmerId: karim.id, crop: 'ভুট্টা', variety: 'বারি ভুট্টা-৯', season: 'রবি', land: 120, stage: 'ফুল আসা', irrigation: 'অগভীর নলকূপ', soil: 'বেলে দোআঁশ', flood: 'নিম্ন');
    final rahima = addFarmer(name: 'রহিমা খাতুন', phone: '01922703344', village: 'চরপাড়া');
    addField(farmerId: rahima.id, crop: 'ধান', variety: 'BRRI dhan89', season: 'বোরো', land: 75, stage: 'কুশি', irrigation: 'কমিউনিটি খাল', soil: 'এঁটেল দোআঁশ', flood: 'উচ্চ');
    final jamal = addFarmer(name: 'জামাল উদ্দিন', phone: '01711223344', village: 'চরপাড়া');
    addField(farmerId: jamal.id, crop: 'ধান', variety: 'BRRI dhan28', season: 'বোরো', land: 60, stage: 'পরিপক্বতা', irrigation: 'কমিউনিটি খাল', soil: 'এঁটেল দোআঁশ', flood: 'উচ্চ');
    audit.clear();
    notifyListeners();
    _save();
  }

  Future<void> resetDemo() async {
    seed();
  }
}
