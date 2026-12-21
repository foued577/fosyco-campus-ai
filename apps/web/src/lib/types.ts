export type Role = 'admin' | 'collaborator' | 'student';
export type Lang = 'fr' | 'en' | 'ar';
export type Level = 'beginner' | 'intermediate' | 'advanced' | 'expert';
export type Mode = 'text' | 'voice' | 'avatar';
export interface L10n { fr: string; en?: string; ar?: string }
export interface Me {
  user: { id: string; email: string; display_name: string; locale: Lang; is_super_admin: boolean };
  tenant: null | { id: string; slug: string; name: string; branding: Branding; settings: TenantSettings; entitlements: Entitlements };
  role: Role | null; isSuper: boolean; profile: { completed: boolean } | null;
  memberships: { tenantId: string; name: string; slug: string; role: Role }[];
}
export interface Branding { display_name?: string; logo_data_url?: string | null; primary_color?: string; accent_color?: string; welcome_message?: Partial<Record<Lang, string>>; login_message?: Partial<Record<Lang, string>>; white_label?: boolean }
export interface TenantSettings { languages?: Lang[]; default_language?: Lang; collaborators_see_all?: boolean; allowed_modes?: Mode[]; default_level?: Level; pedagogical_notes?: string; data_retention_days?: number | null }
export interface Entitlements { plan: string | null; limits: { max_students: number | null; max_staff: number | null; monthly_simulations: number | null }; features: Record<string, boolean> }
export interface Scenario { id: string; is_global: boolean; code: string; category: string; title: L10n; description: L10n; objectives: string[]; focus_topics: string[]; default_level: Level; max_questions: number; is_active: boolean; interviewer_guidance: string }
export interface Criterion { key: string; label: string; score: number | null; assessed: boolean; justification: string; evidence: string[]; evidence_verified: boolean }
export interface Evaluation {
  status: 'pending' | 'ready' | 'failed'; overall_score: number | null; criteria: Criterion[]; created_at: string; model?: string;
  report: {
    summary: string; coverage: { observed: number; total: number };
    strengths: { point: string; evidence: string; evidence_verified: boolean }[];
    weaknesses: { point: string; evidence: string; evidence_verified: boolean }[];
    answers_to_improve: { question: string; answer_excerpt: string; issue: string; suggested_rephrasing: string }[];
    personalized_advice: string[]; progression_plan: { step: string; exercise: string }[]; disclaimer: string;
  };
}
export interface Message { id: number; role: 'interviewer' | 'student'; content: string; input_mode?: string; created_at: string; metrics?: { think_ms?: number; speak_ms?: number } | null }

/** Coaching oral calculé par le serveur (apps/api/src/lib/coaching.ts) */
export interface OralSummary {
  answers: number; voice_answers: number; avg_words: number; fillers_per_100: number | null;
  top_fillers: { word: string; count: number }[]; avg_wpm: number | null; avg_think_s: number | null;
  short_answers: number; long_answers: number;
}
export interface Coaching {
  summary: OralSummary;
  answers: { question: string; excerpt: string; voice: boolean; words: number; fillers: number; wpm: number | null; think_s: number | null; speak_s: number | null }[];
  tips: { code: string; params?: Record<string, string | number> }[];
}
export const pick = (l: L10n | undefined, lang: Lang) => (l ? (l[lang] || l.fr || '') : '');
