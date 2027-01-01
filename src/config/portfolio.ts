/**
 * ─────────────────────────────────────────────────────────────────────
 *  EDIT THIS ONE FILE to personalize your entire portfolio!
 *  Populated with Ayush's verified resume, live Vercel snapshots,
 *  and public GitHub repository URLs.
 * ─────────────────────────────────────────────────────────────────────
 */

export interface SocialLink {
  label: string;
  href: string;
  handle: string;
}

export interface ProjectMetric {
  label: string;
  value: string;
}

export interface ProjectItem {
  id: string;
  index: string;
  title: string;
  subtitle: string;
  year: string;
  role: string;
  category: string;
  stack: string[];
  summary: string;
  problem: string;
  architecture: string;
  optimization: {
    heading: string;
    note: string;
    snippet: string;
    language: string;
  };
  tradeoffs: string;
  metrics: ProjectMetric[];
  /** High-res website snapshot or artwork path under public/ */
  plateImage: string;
  plateAlt: string;
  /** Optional unfiltered proof / hackathon photos displayed inside ProjectDrawer. */
  gallery?: Array<{ imageUrl: string; alt: string; caption: string }>;
  accentHex: string;
  links: {
    live?: string;
    source?: string;
  };
}

export interface CapabilityItem {
  index: string;
  title: string;
  description: string;
  tools: string[];
}

export interface ProcessStep {
  phase: string;
  title: string;
  detail: string;
}

export interface PortfolioConfig {
  owner: {
    name: string;
    wordmark: string;
    monogram: string;
    role: string;
    school: string;
    location: string;
    coordinates: string;
    availability: string;
    email: string;
    resumeUrl: string | null;
    socials: SocialLink[];
  };
  hero: {
    eyebrow: string;
    headlinePrefix: string;
    headlineItalic: string;
    subline: string;
  };
  about: {
    eyebrow: string;
    heading: string;
    paragraphs: string[];
    highlights: Array<{ label: string; value: string }>;
  };
  projects: ProjectItem[];
  capabilities: CapabilityItem[];
  process: ProcessStep[];
  contact: {
    eyebrow: string;
    headlinePrefix: string;
    headlineItalic: string;
    note: string;
  };
  sceneOptions: {
    cabinModelUrl?: string;
    enableBloom: boolean;
    enableFilmGrain: boolean;
    fogDensityScale: number;
  };
}

export const PORTFOLIO: PortfolioConfig = {
  owner: {
    name: 'Ayush',
    wordmark: 'Ayush',
    monogram: 'AY',
    role: 'CSE Student · Software Engineering',
    school: 'B.Tech CSE (2nd Year) · Geethanjali College of Engineering and Technology',
    location: 'Hyderabad, Telangana, India',
    coordinates: '17.3850° N · 78.4867° E',
    availability: 'Open for Software Engineering Internships',
    email: 'ayushchill01@gmail.com',
    resumeUrl: '/resume.pdf',
    socials: [
      { label: 'GitHub', href: 'https://github.com/ayush834-git', handle: '@ayush834-git' },
      { label: 'LinkedIn', href: 'https://linkedin.com/in/ayush-singh-214030380', handle: 'ayush-singh' },
      { label: 'Resume', href: '/resume.pdf', handle: 'PDF · Download' },
    ],
  },
  hero: {
    eyebrow: 'B.TECH CSE · HYDERABAD · OPEN FOR SDE INTERNSHIPS',
    headlinePrefix: 'From DSA',
    headlineItalic: 'to live URLs.',
    subline:
      'Computer Science student open for software engineering internships — building reliable APIs, relational schemas, live web products, and a real-time 3D cabin.',
  },
  about: {
    eyebrow: '02 / THRESHOLD · ABOUT',
    heading: 'Half CS fundamentals. Half “why did CSS just move 2 pixels?”',
    paragraphs: [
      'Second-year B.Tech CSE student in Hyderabad turning half-baked midnight ideas into live URLs — pairing core CS fundamentals with AI coding workflows (Claude Code, Codex, Gemini, ChatGPT) to move fast without skipping the thinking.',
      'I own the parts that actually break in production: relational schemas, strict Zod output contracts, API debugging, frame budgets, and obsessively inspecting screenshots until every pixel stops embarrassing me.',
    ],
    highlights: [
      { label: 'Focus', value: 'Product Spec · AI Direction · QA' },
      { label: 'Core CS & Data', value: 'C (DSA), Java, Python, MySQL, MongoDB' },
      { label: 'Product Stack', value: 'TypeScript, Three.js, Supabase, Prisma, Groq, Twilio, Vercel' },
      { label: 'Recognition', value: '3rd Place Invenza 2026 · SIH Internal' },
    ],
  },
  projects: [
    {
      id: 'vaaniledger',
      index: '01',
      title: 'VaaniLedger',
      subtitle: 'Voice-First Multilingual Expense Tracker',
      year: '2026',
      role: 'Team Project (Team Velora) · Product Direction & Architecture',
      category: 'AI Finance / Voice',
      stack: ['Next.js', 'TypeScript', 'Supabase', 'Groq / LLaMA', 'Zod'],
      summary:
        'Built as a team project (Team Velora) within 2 hours and polished over 3 hours — securing 3rd position at Invenza\'26 (GCET Hyderabad, Mar 5–7, 2026). A voice-first multilingual expense tracker supporting English, Hindi, Telugu, and Tamil, turning natural speech or text into validated ledger entries, budgets, recurring items, and PDF/CSV exports.',
      problem:
        'Small-business owners and everyday earners lose track of daily cash flow when accounting apps force manual English-only form filling.',
      architecture:
        'Structured a voice-to-Zod-validated transaction pipeline backed by Supabase and Groq/LLaMA, pairing instant natural-language extraction with budgets, recurring entries, and guest preview mode.',
      optimization: {
        heading: 'Schema-First Extraction Contract',
        note: 'LLM outputs are constrained against strict Zod schemas before touching the ledger so malformed phrases fail safely instead of corrupting totals.',
        language: 'txt',
        snippet: `Voice / Text Input (EN · HI · TE · TA)
  -> Groq / LLaMA structured extraction
  -> Zod validation gate (amount, type, category)
  -> Supabase ledger + PDF/CSV export`,
      },
      tradeoffs:
        'Prioritized fast guest exploration with sample state and strict schema rejection over free-form conversational replies to keep financial entries predictable.',
      metrics: [
        { label: 'Invenza 2026', value: '3rd (₹10k)' },
        { label: 'Build Time', value: '2h + 3h Polish' },
        { label: 'Languages', value: '4 (EN/HI/TE/TA)' },
      ],
      plateImage: '/projects/vaaniledger.webp',
      plateAlt: 'VaaniLedger Bol ke Hisaab voice-first multilingual expense tracker interface',
      gallery: [
        {
          imageUrl: '/gallery/invenza-team-photo.jpg',
          alt: 'Team Velora holding the Invenza 2026 3rd position Certificate of Merit',
          caption: 'Team Velora with Certificate of Merit (3rd Position)',
        },
        {
          imageUrl: '/gallery/invenza-stage-award.jpg',
          alt: 'Team Velora receiving the Invenza 2026 award on stage at GCET Hyderabad',
          caption: 'On-stage award presentation · Invenza\'26',
        },
        {
          imageUrl: '/gallery/invenza-cert-merit.jpg',
          alt: 'Invenza 2026 Certificate of Merit — Team Velora, 3rd position',
          caption: 'Certificate of Merit · 3rd Position (Mar 5–7, 2026)',
        },
        {
          imageUrl: '/gallery/invenza-cert-ayush.jpg',
          alt: 'Invenza 2026 Certificate of Participation — Ayush Singh',
          caption: 'Certificate of Participation · Ayush Singh',
        },
      ],
      accentHex: '#f16c2c',
      links: {
        live: 'https://vaaniledger.vercel.app',
        source: 'https://github.com/ayush834-git/vaaniledger',
      },
    },
    {
      id: 'preroll',
      index: '02',
      title: 'Preroll',
      subtitle: 'AI Film Pre-Production Document Generator',
      year: '2026',
      role: 'Product Scoping & Prompt Contracts',
      category: 'Gen AI / Film Tooling',
      stack: ['TypeScript', 'Next.js', 'Structured Prompts', 'PDF Export'],
      summary:
        'An AI-powered film pre-production workspace that turns a single creative prompt into 6 structured production document types with persistent version history, side-by-side diff, and PDF export.',
      problem:
        'Early-stage filmmakers spend days formatting inconsistent scripts, call sheets, and breakdown docs while losing track of edits across iterations.',
      architecture:
        'Defined strict output-contract prompts constraining LLM generation to 6 structured pre-production formats, persisted across 210+ deployments with version diffing and exportable PDF sheets.',
      optimization: {
        heading: 'Output-Contract Document Pipeline',
        note: 'Fixed JSON schemas separate creative writing generation from document layout rendering, enabling reliable diffs between revisions.',
        language: 'txt',
        snippet: `Single Creative Prompt
  -> Fixed Output-Contract Prompt (6 doc schemas)
  -> Persistent Version History & Side-by-Side Diff
  -> Clean Printable PDF Export`,
      },
      tradeoffs:
        'Constrained document shapes tightly to keep side-by-side version diffs reliable and clean instead of allowing arbitrary unbounded markdown blocks.',
      metrics: [
        { label: 'Gen AI Hackathon', value: 'Top-30' },
        { label: 'Deployments', value: '210+' },
        { label: 'Doc Formats', value: '6 Structured' },
      ],
      plateImage: '/projects/preroll.webp',
      plateAlt: 'Preroll AI film pre-production workspace hero screen',
      accentHex: '#d5b66c',
      links: {
        live: 'https://preroll-zciu.vercel.app',
        source: 'https://github.com/ayush834-git/preroll',
      },
    },
    {
      id: 'velora',
      index: '03',
      title: 'Velora',
      subtitle: 'Ritual-Driven AI Movie Discovery App',
      year: '2026',
      role: 'Frontend Lead · TechSynapse 2026',
      category: 'AI Discovery / UX',
      stack: ['TypeScript', 'TMDB', 'LLM Fallbacks', 'Vercel'],
      summary:
        'Velora reframes movie discovery as a ritual rather than a search engine. Spin once, and a weighted algorithm surfaces one film chosen for the moment with an AI-written reason why.',
      problem:
        'Endless grids and generic ranking algorithms cause decision fatigue when viewers simply want one thoughtful film recommendation.',
      architecture:
        'Specified a weighted-random selection model balancing quality, cultural resonance, and obscurity, paired with graceful LLM fallback templates and log-verified build/lint pipelines.',
      optimization: {
        heading: 'Graceful Template Fallbacks',
        note: 'When LLM rationale calls time out or rate-limit, deterministic fallback templates preserve the ritual reveal flow without blank error states.',
        language: 'txt',
        snippet: `Filter / Mood Context
  -> Weighted-random pick (quality · resonance · obscurity)
  -> AI rationale call (graceful template fallback)
  -> Single-film ritual reveal & watchlist`,
      },
      tradeoffs:
        'Replaced high-density catalog browsing on the landing ritual with focused single-pick pacing to cut choice paralysis.',
      metrics: [
        { label: 'TechSynapse 2026', value: 'Frontend Lead' },
        { label: 'Selection', value: 'Weighted-Random' },
        { label: 'Resilience', value: 'LLM Fallbacks' },
      ],
      plateImage: '/projects/velora.webp',
      plateAlt: 'Velora editorial golden landing page — Today, fate chooses your film',
      accentHex: '#c8a852',
      links: {
        live: 'https://velora-web-pink.vercel.app',
        source: 'https://github.com/ayush834-git/velora',
      },
    },
    {
      id: 'agriflow',
      index: '04',
      title: 'AgriFlow',
      subtitle: 'Agricultural Market Intelligence Platform',
      year: '2026',
      role: 'System Spec & Webhook Setup',
      category: 'AgriTech / Data',
      stack: ['TypeScript', 'Twilio', 'Relational SQL', 'Vercel'],
      summary:
        'A market intelligence platform helping farmers know what crops are worth and where to sell before spoilage — spanning mandi comparison, trader warehouses, and multilingual WhatsApp/SMS/Voice queries.',
      problem:
        'Farmers often sell perishable crops locally at far lower prices because timely cross-market pricing and spoilage windows are hard to access in regional languages.',
      architecture:
        'Directed crop-spoilage decay modeling across a 10-table relational schema, connected to Twilio WhatsApp, SMS, and Voice webhooks routed via ngrok for live multilingual market replies.',
      optimization: {
        heading: 'Spoilage-Aware Market Routing',
        note: 'Pairing regional price spreads with decay estimates prioritizes markets where net profit stays positive after transit time.',
        language: 'txt',
        snippet: `Regional Query (WhatsApp / SMS / Voice via Twilio)
  -> 10-table relational mandi & warehouse schema
  -> Crop-spoilage decay & net margin estimate
  -> Instant reply in farmer's preferred language`,
      },
      tradeoffs:
        'Modeled explicit spoilage decay curves and structured webhook routing instead of open-ended chat responses to keep price guidance actionable.',
      metrics: [
        { label: 'SIH Internal', value: 'PS 26132' },
        { label: 'Schema', value: '10 Tables' },
        { label: 'Channels', value: 'WA · SMS · Voice' },
      ],
      plateImage: '/projects/agriflow.webp',
      plateAlt: 'AgriFlow agricultural market intelligence platform landing screen',
      accentHex: '#1f8f54',
      links: {
        live: 'https://agriflowv1.vercel.app',
        source: 'https://github.com/ayush834-git/agriflow',
      },
    },
  ],
  capabilities: [
    {
      index: '01',
      title: 'Core CS & Data Foundations',
      description: 'Strong fundamentals in data structures, relational modeling (MySQL triggers & stored procedures), document stores, and algorithmic problem scoping before shipping.',
      tools: ['C (DSA)', 'Java', 'Python', 'MySQL', 'MongoDB'],
    },
    {
      index: '02',
      title: 'AI-Directed Product Stack',
      description: 'Directing Claude Code, Codex, Gemini, and ChatGPT with strict output contracts, schema specs, and API/webhook wiring to ship end-to-end live deployments.',
      tools: ['TypeScript', 'Three.js', 'Supabase', 'Prisma', 'Groq', 'Twilio', 'Vercel', 'GitHub'],
    },
    {
      index: '03',
      title: 'Testing, Visual QA & Performance',
      description: 'Debugging root causes across APIs, builds, and browser runtimes; profiling frame budgets, verifying responsive viewports, and tightening every interaction before shipping.',
      tools: ['Visual QA', 'FPS Profiling', 'Chrome DevTools', 'Ollama / MCP', 'Build Logs'],
    },
  ],
  process: [
    {
      phase: 'I · Scope',
      title: 'Define constraints & contracts',
      detail: 'Map user goals, schemas, algorithms, and output contracts before generating implementation slices.',
    },
    {
      phase: 'II · Direct',
      title: 'Ship thin live slices',
      detail: 'Steer AI agents step-by-step across API wiring, UI structure, and Vercel deployments.',
    },
    {
      phase: 'III · Verify',
      title: 'Evaluate & refine until sharp',
      detail: 'Test real viewports, inspect screenshots, catch defects, and iterate until every detail holds up.',
    },
  ],
  contact: {
    eyebrow: '02 / PORCH · CONTACT',
    headlinePrefix: 'Open for SDE',
    headlineItalic: 'internships.',
    note: 'Looking for software engineering internships at product teams — happy to walk through schemas, trade-offs, code decisions, and live deployments.',
  },
  sceneOptions: {
    cabinModelUrl: undefined,
    enableBloom: true,
    enableFilmGrain: true,
    fogDensityScale: 1.0,
  },
};

export function validatePortfolioConfig(config: PortfolioConfig): string[] {
  const errors: string[] = [];
  if (!config.owner.name.trim()) errors.push('owner.name is required');
  if (!config.owner.email.includes('@')) errors.push('owner.email must contain @');
  if (config.projects.length === 0) errors.push('projects must have at least one item');
  for (const project of config.projects) {
    if (!project.id.trim()) errors.push('project.id is required');
    if (!project.title.trim()) errors.push(`project(${project.id}).title is required`);
    if (!project.summary.trim()) errors.push(`project(${project.id}).summary is required`);
  }
  return errors;
}
