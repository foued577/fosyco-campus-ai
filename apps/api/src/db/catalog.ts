/**
 * Contenu de référence FoSyCo : offres, bibliothèque de scénarios, ressources.
 * Les ressources « official » résument (reformulées) des pages publiques de Campus France,
 * consultées le 26/11/2026. Elles ne contiennent aucun critère secret ni seuil de réussite :
 * Campus France n'en publie pas.
 */

export const PLANS = [
  {
    code: 'starter', name: 'Starter', sort_order: 1,
    description: 'Pour les petites structures qui démarrent l\'accompagnement de leurs étudiants.',
    limits: { max_students: 50, max_staff: 3, monthly_simulations: 300 },
    features: { text_mode: true, voice_mode: true, avatar_mode: false, custom_scenarios: false, white_label: false, analytics_export: false },
  },
  {
    code: 'professional', name: 'Professional', sort_order: 2,
    description: 'Pour les établissements avec plusieurs collaborateurs et un suivi pédagogique régulier.',
    limits: { max_students: 400, max_staff: 20, monthly_simulations: 3000 },
    features: { text_mode: true, voice_mode: true, avatar_mode: true, custom_scenarios: true, white_label: false, analytics_export: true },
  },
  {
    code: 'enterprise', name: 'Enterprise', sort_order: 3,
    description: 'Pour les grandes structures : personnalisation avancée et marque blanche.',
    limits: { max_students: null, max_staff: null, monthly_simulations: null },
    features: { text_mode: true, voice_mode: true, avatar_mode: true, custom_scenarios: true, white_label: true, analytics_export: true },
  },
] as const;

type L = { fr: string; en: string; ar: string };
export interface ScenarioSeed {
  code: string; category: string; title: L; description: L;
  objectives: string[]; focus_topics: string[]; interviewer_guidance: string;
  default_level: 'beginner' | 'intermediate' | 'advanced' | 'expert'; max_questions: number;
}

export const SCENARIOS: ScenarioSeed[] = [
  {
    code: 'classic', category: 'classic', default_level: 'beginner', max_questions: 8,
    title: { fr: 'Entretien classique', en: 'Classic interview', ar: 'مقابلة كلاسيكية' },
    description: {
      fr: 'Présentation, parcours, motivations et projet d\'études : la trame d\'un entretien pédagogique.',
      en: 'Introduction, academic background, motivation and study plan: the backbone of the interview.',
      ar: 'التقديم، المسار الدراسي، الدوافع ومشروع الدراسة: الهيكل الأساسي للمقابلة.',
    },
    objectives: ['Se présenter en quelques minutes', 'Exposer clairement son parcours', 'Expliquer ses motivations'],
    focus_topics: ['présentation', 'parcours académique', 'motivations', 'projet d\'études'],
    interviewer_guidance: 'Commence par demander une présentation du parcours. Enchaîne sur les motivations et le projet d\'études. Ton bienveillant et professionnel.',
  },
  {
    code: 'study_project', category: 'study_project', default_level: 'intermediate', max_questions: 10,
    title: { fr: 'Projet d\'études approfondi', en: 'In-depth study plan', ar: 'مشروع دراسي معمّق' },
    description: {
      fr: 'Formations, établissements, programmes, débouchés et cohérence de vos choix.',
      en: 'Programmes, institutions, curricula, career outcomes and consistency of your choices.',
      ar: 'التكوينات، المؤسسات، البرامج، الآفاق المهنية وتناسق اختياراتك.',
    },
    objectives: ['Connaître précisément les formations visées', 'Justifier le choix des établissements', 'Relier programme et débouchés'],
    focus_topics: ['formations choisies', 'conditions d\'admission', 'contenu des programmes', 'débouchés', 'spécificités des établissements', 'ordre des vœux'],
    interviewer_guidance: 'Vérifie que l\'étudiant connaît le contenu, les conditions d\'admission et les débouchés des formations qu\'il cite. Demande ce qui distingue chaque établissement.',
  },
  {
    code: 'atypical', category: 'atypical', default_level: 'intermediate', max_questions: 10,
    title: { fr: 'Parcours atypique', en: 'Non-linear path', ar: 'مسار غير تقليدي' },
    description: {
      fr: 'Réorientation, interruption d\'études ou résultats irréguliers : apprendre à les expliquer sereinement.',
      en: 'Change of field, study gap or uneven grades: learn to explain them calmly.',
      ar: 'إعادة التوجيه، انقطاع الدراسة أو نتائج متفاوتة: تعلّم شرحها بهدوء.',
    },
    objectives: ['Expliquer une rupture de parcours', 'Montrer ce qui a été appris', 'Relier le passé au nouveau projet'],
    focus_topics: ['réorientation', 'interruption d\'études', 'résultats irréguliers', 'enseignements tirés'],
    interviewer_guidance: 'Aborde les ruptures du parcours sans jugement. Un parcours atypique n\'est pas un défaut : cherche à comprendre et à faire expliciter le lien avec le projet actuel.',
  },
  {
    code: 'hard_questions', category: 'hard_questions', default_level: 'advanced', max_questions: 10,
    title: { fr: 'Questions difficiles', en: 'Tough questions', ar: 'أسئلة صعبة' },
    description: {
      fr: 'Justifier ses choix, préciser une réponse vague, défendre son projet.',
      en: 'Justify your choices, clarify vague answers, defend your plan.',
      ar: 'تبرير الاختيارات، توضيح الإجابات الغامضة، الدفاع عن المشروع.',
    },
    objectives: ['Répondre précisément', 'Argumenter', 'Garder son calme face aux relances'],
    focus_topics: ['justification des choix', 'précision des réponses', 'plan alternatif', 'difficultés anticipées'],
    interviewer_guidance: 'Relance systématiquement les réponses vagues ou génériques en demandant un exemple concret. Demande ce que l\'étudiant fera si son projet n\'aboutit pas.',
  },
  {
    code: 'professional', category: 'professional', default_level: 'intermediate', max_questions: 8,
    title: { fr: 'Projet professionnel', en: 'Career plan', ar: 'المشروع المهني' },
    description: {
      fr: 'Métier visé, objectifs, compétences et perspectives après les études.',
      en: 'Target job, goals, skills and prospects after graduation.',
      ar: 'المهنة المستهدفة، الأهداف، الكفاءات والآفاق بعد الدراسة.',
    },
    objectives: ['Décrire un métier précis', 'Relier formation et compétences', 'Présenter des perspectives réalistes'],
    focus_topics: ['métier envisagé', 'compétences visées', 'perspectives professionnelles', 'bénéfices attendus du projet'],
    interviewer_guidance: 'Demande en quoi consiste concrètement le métier visé, quelles compétences la formation apportera et ce que la réussite du projet permettra.',
  },
  {
    code: 'practical', category: 'practical', default_level: 'beginner', max_questions: 8,
    title: { fr: 'Préparation pratique', en: 'Practical preparation', ar: 'التحضير العملي' },
    description: {
      fr: 'Financement, logement et installation en France.',
      en: 'Funding, housing and settling in France.',
      ar: 'التمويل، السكن والاستقرار في فرنسا.',
    },
    objectives: ['Présenter un plan de financement', 'Avoir réfléchi au logement', 'Anticiper l\'installation'],
    focus_topics: ['financement', 'logement', 'installation', 'difficultés de la vie étudiante en France'],
    interviewer_guidance: 'Pose des questions sur l\'organisation concrète : financement, logement, adaptation. Ne demande jamais de montants exacts ni de documents ; vérifie que l\'étudiant y a réfléchi.',
  },
  {
    code: 'pressure', category: 'pressure', default_level: 'expert', max_questions: 12,
    title: { fr: 'Entretien sous pression', en: 'High-pressure interview', ar: 'مقابلة تحت الضغط' },
    description: {
      fr: 'Rythme soutenu, relances approfondies : s\'entraîner à gérer le stress.',
      en: 'Fast pace and probing follow-ups: practise handling stress.',
      ar: 'إيقاع سريع وأسئلة متابعة معمّقة: تدرّب على إدارة التوتر.',
    },
    objectives: ['Rester structuré sous la pression', 'Répondre de façon concise', 'Ne pas se contredire'],
    focus_topics: ['cohérence', 'contradictions', 'gestion du stress', 'concision'],
    interviewer_guidance: 'Rythme soutenu et ton neutre (jamais agressif ni humiliant). Enchaîne les relances, pointe poliment les contradictions apparentes et demande des réponses courtes.',
  },
  {
    code: 'full', category: 'full', default_level: 'intermediate', max_questions: 15,
    title: { fr: 'Entretien complet', en: 'Full interview', ar: 'مقابلة كاملة' },
    description: {
      fr: 'Toutes les thématiques réunies, dans les conditions d\'un entretien d\'environ 20 minutes.',
      en: 'All themes combined, in the conditions of a ~20-minute interview.',
      ar: 'جميع المحاور مجتمعة، في ظروف مقابلة مدتها حوالي 20 دقيقة.',
    },
    objectives: ['Tenir un entretien complet', 'Couvrir tous les thèmes', 'Conclure avec assurance'],
    focus_topics: ['présentation', 'parcours', 'motivations', 'formations et établissements', 'projet professionnel', 'préparation pratique', 'plan alternatif'],
    interviewer_guidance: 'Couvre successivement : présentation, parcours, motivations, formations choisies, projet professionnel, préparation pratique, plan alternatif. Termine en demandant si l\'étudiant souhaite ajouter quelque chose.',
  },
];

export const OFFICIAL_RESOURCES = [
  {
    title: 'Campus France – site officiel',
    url: 'https://www.campusfrance.org/',
    country: null,
    body: 'Portail officiel de l\'agence Campus France : procédures « Études en France », informations sur les formations et la vie étudiante. Les procédures et calendriers varient selon le pays : référez-vous toujours au site de votre Espace Campus France.',
  },
  {
    title: 'Sénégal – L\'entretien pédagogique, une étape clé',
    url: 'https://www.senegal.campusfrance.org/l-entretien-pedagogique-est-une-etape-cle-de-la-procedure-etudes-en-france',
    country: 'SN',
    body: 'Selon cette page, l\'entretien évalue le projet d\'études, la motivation et la capacité à exposer ses idées de manière claire, cohérente et structurée. Conseils donnés : bien connaître son parcours et son projet, adopter une attitude professionnelle, structurer ses réponses et soigner sa tenue (sobre, pas de tenue de sport).',
  },
  {
    title: 'Togo – Passer l\'entretien avec Campus France',
    url: 'https://www.togo.campusfrance.org/passer-l-entretien-avec-campus-france',
    country: 'TG',
    body: 'Selon cette page, l\'entretien (environ quinze minutes avec un agent de l\'Espace Campus France) sert à évaluer la cohérence du parcours et du projet ; son compte rendu est transmis aux établissements demandés. C\'est l\'occasion de montrer sa motivation et d\'expliquer ses choix. Il se prépare avec soin, comme tout entretien.',
  },
  {
    title: 'Mauritanie – Préparer son entretien',
    url: 'https://www.mauritanie.campusfrance.org/preparer-son-entretien',
    country: 'MR',
    body: 'Selon cette page, l\'échange dure une vingtaine de minutes avec un conseiller. Points à préparer : se présenter oralement en quelques minutes ; connaître précisément les formations et établissements visés (conditions d\'admission, programme, débouchés, spécificités) ; réfléchir aux difficultés possibles, à un plan en cas d\'échec et aux bénéfices attendus. Le jour J : convocation imprimée, pièce d\'identité, arriver en avance, parler calmement et distinctement.',
  },
];

export const PEDAGOGICAL_RESOURCES = [
  {
    title: 'Méthode : se présenter en 2 minutes',
    body: 'Recommandation pédagogique FoSyCo (non officielle). Structure en trois temps : (1) qui je suis et d\'où je viens, (2) mon parcours en 2-3 étapes clés, (3) mon projet en France et pourquoi. Entraînez-vous à voix haute et chronométrez-vous.',
  },
  {
    title: 'Méthode : répondre avec la structure Constat – Exemple – Lien',
    body: 'Recommandation pédagogique FoSyCo (non officielle). Pour chaque réponse : énoncez votre idée, illustrez-la par un exemple concret de votre parcours, puis reliez-la à votre projet d\'études. Cela évite les réponses vagues.',
  },
  {
    title: 'Méthode : expliquer une réorientation',
    body: 'Recommandation pédagogique FoSyCo (non officielle). Présentez la réorientation comme une décision réfléchie : ce qui l\'a déclenchée, ce que vous avez appris dans votre premier domaine, et en quoi le nouveau projet est plus cohérent avec vos objectifs.',
  },
];
