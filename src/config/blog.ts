export interface BlogEntry {
  id: string;
  date: string;
  tag: string;
  title: string;
  excerpt: string;
  body: string;
  imageUrl?: string;
  imageAlt?: string;
  liveUrl?: string;
  repoUrl?: string;
}

/** Field notes & bonus builds linked to the open leather journal on the Study Desk. */
export const BLOG_ENTRIES: readonly BlogEntry[] = [
  {
    id: 'note-anispin',
    date: 'Live App',
    tag: 'AniSpin',
    title: 'AniSpin — Constraint-Based Anime Decision Engine',
    excerpt: 'Stop scrolling. Let fate pick — weighted anime discovery wheel using live seasonal and historic data.',
    body: 'Built as an anime discovery wheel to cure endless browsing (first GitHub star Oct 12). Led MVP scoping plus mobile-jitter and UX QA so the spin interaction feels crisp on phone viewports.',
    imageUrl: '/projects/anispin.webp',
    imageAlt: 'AniSpin anime decision engine landing screen',
    liveUrl: 'https://anispin.vercel.app',
    repoUrl: 'https://github.com/ayush834-git/anispin',
  },
  {
    id: 'note-forma',
    date: 'Hackathon',
    tag: 'Forma',
    title: 'Forma — Local-LLM Generative UI Concept',
    excerpt: 'AI Tinkerers Generative UI Hackathon concept powered by React, Vite, Express, CopilotKit, Ollama, Gemma 3 4B, and MCP.',
    body: 'Explored steering a local LLM (Gemma 3 4B via Ollama) through CopilotKit and MCP to render structured interactive UI components without depending on paid cloud inference.',
    repoUrl: 'https://github.com/ayush834-git/forma',
  },
  {
    id: 'note-vaaniledger',
    date: 'Mar 2026',
    tag: 'VaaniLedger · Team Project',
    title: 'VaaniLedger — Team Velora & Voice-to-Zod Finance',
    excerpt: 'Team project built within 2 hours and polished over 3 hours — 3rd Place (₹10,000) at Invenza\'26 (Mar 5–7, 2026).',
    body: 'Built collaboratively within 2 hours and polished over 3 hours as Team Velora at GCET Hyderabad. Designed a voice-first multilingual transaction workflow across English, Hindi, Telugu, and Tamil using Groq/LLaMA constrained by Zod schemas, backed by Supabase with budgets, recurring entries, and PDF/CSV export.',
    imageUrl: '/gallery/invenza-cert-merit.jpg',
    imageAlt: 'Invenza 2026 Certificate of Merit awarding 3rd position to Team Velora',
    liveUrl: 'https://vaaniledger.vercel.app',
    repoUrl: 'https://github.com/ayush834-git/vaaniledger',
  },
  {
    id: 'note-preroll',
    date: '2026',
    tag: 'Preroll',
    title: 'Preroll — Output-Contract Film Pre-Production',
    excerpt: 'Top-30 Report at Gen AI Hackathon across 210+ deployments.',
    body: 'Constrained LLM responses to 6 structured pre-production document types from a single creative prompt, supporting persistent version history, side-by-side diffs, and clean PDF export.',
    liveUrl: 'https://preroll-zciu.vercel.app',
    repoUrl: 'https://github.com/ayush834-git/preroll',
  },
  {
    id: 'note-velora',
    date: '2026',
    tag: 'Velora',
    title: 'Velora — Ritual Movie Discovery & Fallbacks',
    excerpt: 'Frontend Lead at TechSynapse 2026 — AI-assisted direction, UX review, and Vercel deployment.',
    body: 'Paired a weighted-random pick (quality, cultural resonance, obscurity) with graceful fallback rationale templates so the discovery ritual never breaks when upstream LLM calls stall.',
    liveUrl: 'https://velora-web-pink.vercel.app',
    repoUrl: 'https://github.com/ayush834-git/velora',
  },
  {
    id: 'note-agriflow',
    date: '2026',
    tag: 'AgriFlow',
    title: 'AgriFlow — SIH Internal Selection (PS 26132)',
    excerpt: 'Crop-spoilage decay modeling, 10-table relational schema, and Twilio WhatsApp/SMS/Voice webhooks.',
    body: 'Built as an agricultural market intelligence platform tracking regional prices and spoilage margins, giving farmers instant answers over WhatsApp, SMS, and Voice in local languages.',
    liveUrl: 'https://agriflowv1.vercel.app',
    repoUrl: 'https://github.com/ayush834-git/agriflow',
  },
];
