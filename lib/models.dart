// Data model for Krishi Surokkha. Mirrors the relational tables in the spec
// (farmers, fields, weather_alerts, advisories, ivr_campaigns, ivr_call_logs,
// cases, diagnostic_tests, prescriptions, referrals, followups, audit_logs)
// so it can move to the FastAPI/PostgreSQL backend without reshaping.

class Officer {
  const Officer({required this.id, required this.name, required this.role, required this.area, required this.pin});
  final String id, name, role, area, pin;
}

class FieldPlot {
  FieldPlot({
    required this.id,
    required this.farmerId,
    required this.crop,
    required this.variety,
    required this.season,
    required this.landDecimals,
    required this.stage,
    this.irrigation = 'তথ্য নেই',
    this.soil = 'তথ্য নেই',
    this.floodExposure = 'মধ্যম',
  });
  final String id, farmerId, crop, variety, season, irrigation, soil;
  int landDecimals;
  String stage, floodExposure;

  String get label => '$crop · $variety';

  Map<String, dynamic> toJson() => {
        'id': id, 'farmerId': farmerId, 'crop': crop, 'variety': variety, 'season': season,
        'landDecimals': landDecimals, 'stage': stage, 'irrigation': irrigation, 'soil': soil, 'floodExposure': floodExposure,
      };
  factory FieldPlot.fromJson(Map<String, dynamic> j) => FieldPlot(
        id: j['id'], farmerId: j['farmerId'], crop: j['crop'], variety: j['variety'], season: j['season'],
        landDecimals: j['landDecimals'], stage: j['stage'], irrigation: j['irrigation'], soil: j['soil'], floodExposure: j['floodExposure'],
      );
}

class Farmer {
  Farmer({required this.id, required this.name, required this.phone, required this.village, this.consent = true, this.officerId = 'SAAO-01'});
  final String id, name, phone, village, officerId;
  bool consent;

  Map<String, dynamic> toJson() => {'id': id, 'name': name, 'phone': phone, 'village': village, 'consent': consent, 'officerId': officerId};
  factory Farmer.fromJson(Map<String, dynamic> j) =>
      Farmer(id: j['id'], name: j['name'], phone: j['phone'], village: j['village'], consent: j['consent'], officerId: j['officerId']);
}

/// External or officer-entered climate warning (BMD / FFWC / field observation).
class ClimateAlert {
  ClimateAlert({required this.id, required this.type, required this.village, required this.source, required this.detail, this.active = true});
  final String id, type, village, source, detail; // type: flood | heavy_rain | heat | low_moisture | salinity | disease_weather
  bool active;

  Map<String, dynamic> toJson() => {'id': id, 'type': type, 'village': village, 'source': source, 'detail': detail, 'active': active};
  factory ClimateAlert.fromJson(Map<String, dynamic> j) =>
      ClimateAlert(id: j['id'], type: j['type'], village: j['village'], source: j['source'], detail: j['detail'], active: j['active']);
}

/// Draft recommendation produced by the decision engine; needs officer approval.
class Advisory {
  Advisory({required this.id, required this.ruleId, required this.alertId, required this.title, required this.action, required this.fieldIds, this.status = 'draft', this.message = ''});
  final String id, ruleId, alertId, title, action;
  final List<String> fieldIds;
  String status, message; // draft | approved | dismissed

  Map<String, dynamic> toJson() => {'id': id, 'ruleId': ruleId, 'alertId': alertId, 'title': title, 'action': action, 'fieldIds': fieldIds, 'status': status, 'message': message};
  factory Advisory.fromJson(Map<String, dynamic> j) => Advisory(
      id: j['id'], ruleId: j['ruleId'], alertId: j['alertId'], title: j['title'], action: j['action'],
      fieldIds: List<String>.from(j['fieldIds']), status: j['status'], message: j['message']);
}

class CallLog {
  CallLog({required this.farmerId, required this.result, this.attempts = 1, this.dtmf});
  final String farmerId;
  String result; // answered | unanswered | failed
  int attempts;
  String? dtmf; // 1 = understood, 2 = report problem, 3 = callback request

  Map<String, dynamic> toJson() => {'farmerId': farmerId, 'result': result, 'attempts': attempts, 'dtmf': dtmf};
  factory CallLog.fromJson(Map<String, dynamic> j) => CallLog(farmerId: j['farmerId'], result: j['result'], attempts: j['attempts'], dtmf: j['dtmf']);
}

class Campaign {
  Campaign({required this.id, required this.title, required this.script, required this.kind, required this.recipientIds, required this.schedule, this.status = 'scheduled', List<CallLog>? logs, this.caseId})
      : logs = logs ?? [];
  final String id, title, script, kind, schedule; // kind: advisory | prescription | followup | general
  final List<String> recipientIds;
  final String? caseId;
  String status; // scheduled | completed
  final List<CallLog> logs;

  int get answered => logs.where((l) => l.result == 'answered').length;

  Map<String, dynamic> toJson() => {
        'id': id, 'title': title, 'script': script, 'kind': kind, 'recipientIds': recipientIds, 'schedule': schedule,
        'status': status, 'logs': logs.map((l) => l.toJson()).toList(), 'caseId': caseId,
      };
  factory Campaign.fromJson(Map<String, dynamic> j) => Campaign(
      id: j['id'], title: j['title'], script: j['script'], kind: j['kind'], recipientIds: List<String>.from(j['recipientIds']),
      schedule: j['schedule'], status: j['status'], caseId: j['caseId'],
      logs: (j['logs'] as List).map((l) => CallLog.fromJson(Map<String, dynamic>.from(l))).toList());
}

class DiagnosticTest {
  DiagnosticTest({required this.id, required this.sample, required this.test, required this.result, required this.unit, required this.range, required this.interpretation, this.confirmed = false, this.referral = false});
  final String id, sample, test, result, unit, range, interpretation;
  final bool confirmed, referral; // confirmed = lab-confirmed vs preliminary screening

  Map<String, dynamic> toJson() => {'id': id, 'sample': sample, 'test': test, 'result': result, 'unit': unit, 'range': range, 'interpretation': interpretation, 'confirmed': confirmed, 'referral': referral};
  factory DiagnosticTest.fromJson(Map<String, dynamic> j) => DiagnosticTest(
      id: j['id'], sample: j['sample'], test: j['test'], result: j['result'], unit: j['unit'], range: j['range'],
      interpretation: j['interpretation'], confirmed: j['confirmed'], referral: j['referral']);
}

class FollowUp {
  FollowUp({required this.id, required this.due, required this.method, this.outcome});
  final String id, due, method; // method: IVR | মাঠ পরিদর্শন
  String? outcome; // recovered | improving | not_recovered

  Map<String, dynamic> toJson() => {'id': id, 'due': due, 'method': method, 'outcome': outcome};
  factory FollowUp.fromJson(Map<String, dynamic> j) => FollowUp(id: j['id'], due: j['due'], method: j['method'], outcome: j['outcome']);
}

/// Case lifecycle: registered → examined → diagnosed → prescribed → followup → closed | referred.
class FarmCase {
  FarmCase({
    required this.id, required this.farmerId, required this.fieldId, required this.issue, required this.symptoms,
    required this.priority, required this.date, this.source = 'clinic', this.status = 'registered',
    this.durationDays = 0, this.affectedDecimals = 0, this.previousTreatment = '', this.diagnosis = '', this.prescription = '',
    this.referral = '', List<DiagnosticTest>? tests, List<FollowUp>? followups, this.reopened = 0,
  })  : tests = tests ?? [],
        followups = followups ?? [];
  final String id, farmerId, fieldId, issue, symptoms, priority, date, source, previousTreatment;
  final int durationDays, affectedDecimals;
  String status, diagnosis, prescription, referral;
  int reopened;
  final List<DiagnosticTest> tests;
  final List<FollowUp> followups;

  bool get open => status != 'closed';

  Map<String, dynamic> toJson() => {
        'id': id, 'farmerId': farmerId, 'fieldId': fieldId, 'issue': issue, 'symptoms': symptoms, 'priority': priority, 'date': date,
        'source': source, 'status': status, 'durationDays': durationDays, 'affectedDecimals': affectedDecimals,
        'previousTreatment': previousTreatment, 'diagnosis': diagnosis, 'prescription': prescription, 'referral': referral,
        'reopened': reopened, 'tests': tests.map((t) => t.toJson()).toList(), 'followups': followups.map((f) => f.toJson()).toList(),
      };
  factory FarmCase.fromJson(Map<String, dynamic> j) => FarmCase(
        id: j['id'], farmerId: j['farmerId'], fieldId: j['fieldId'], issue: j['issue'], symptoms: j['symptoms'], priority: j['priority'],
        date: j['date'], source: j['source'], status: j['status'], durationDays: j['durationDays'], affectedDecimals: j['affectedDecimals'],
        previousTreatment: j['previousTreatment'], diagnosis: j['diagnosis'], prescription: j['prescription'], referral: j['referral'],
        reopened: j['reopened'],
        tests: (j['tests'] as List).map((t) => DiagnosticTest.fromJson(Map<String, dynamic>.from(t))).toList(),
        followups: (j['followups'] as List).map((f) => FollowUp.fromJson(Map<String, dynamic>.from(f))).toList(),
      );
}

class AuditEntry {
  AuditEntry(this.at, this.officer, this.action);
  final String at, officer, action;
  Map<String, dynamic> toJson() => {'at': at, 'officer': officer, 'action': action};
  factory AuditEntry.fromJson(Map<String, dynamic> j) => AuditEntry(j['at'], j['officer'], j['action']);
}

const caseStatusLabel = {
  'registered': 'নিবন্ধিত',
  'examined': 'পরীক্ষাধীন',
  'diagnosed': 'রোগ নির্ণীত',
  'prescribed': 'প্রেসক্রিপশন দেওয়া',
  'followup': 'ফলো-আপ বাকি',
  'referred': 'রেফার করা',
  'closed': 'সমাধান হয়েছে',
};

const alertTypeLabel = {
  'flood': 'বন্যা সতর্কতা',
  'heavy_rain': 'ভারী বৃষ্টি',
  'heat': 'তাপপ্রবাহ',
  'low_moisture': 'মাটির আর্দ্রতা কম',
  'salinity': 'লবণাক্ততা বৃদ্ধি',
  'disease_weather': 'রোগ-অনুকূল আবহাওয়া',
};

const growthStages = ['বীজতলা', 'কুশি', 'ফুল আসা', 'দানা পুষ্ট', 'পরিপক্বতা'];
const crops = ['ধান', 'ভুট্টা', 'গম', 'পাট', 'সবজি'];
