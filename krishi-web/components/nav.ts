export type View = 'overview' | 'farmers' | 'climate' | 'ivr' | 'clinic' | 'followups' | 'reports';
/** Navigate; `arg` is a case id for clinic, or `new:<farmerId>` to open the new-case form. */
export type Go = (view: View, arg?: string) => void;
