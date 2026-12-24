export interface BlogEntry {
  id: string;
  date: string;
  tag: string;
  title: string;
  excerpt: string;
  body: string;
}

/** Placeholder field notes linked to the open leather journal on the Study Desk. */
export const BLOG_ENTRIES: readonly BlogEntry[] = [
  {
    id: 'note-forma',
    date: 'Draft',
    tag: 'Forma',
    title: 'Forma — Architecture & Design Notes',
    excerpt: 'Placeholder entry ready for real engineering notes on Forma.',
    body: 'Replace this draft in src/config/blog.ts with the real problem statement, design trade-offs, and lessons learned while building Forma.',
  },
  {
    id: 'note-logsentinel',
    date: 'Draft',
    tag: 'LogSentinel',
    title: 'LogSentinel — Observing Distributed Streams',
    excerpt: 'Placeholder entry ready for real engineering notes on LogSentinel.',
    body: 'Add real details about ingestion, alert pipelines, latency observations, or failure handling in LogSentinel when ready.',
  },
  {
    id: 'note-preroll',
    date: 'Draft',
    tag: 'Preroll',
    title: 'Preroll — Media & Rendering Pipeline Notes',
    excerpt: 'Placeholder entry ready for real engineering notes on Preroll.',
    body: 'Document real workflow decisions, buffering/caching behavior, or performance benchmarks for Preroll here.',
  },
  {
    id: 'note-velora',
    date: 'Draft',
    tag: 'Velora',
    title: 'Velora — Product Craft & Iteration Log',
    excerpt: 'Placeholder entry ready for real engineering notes on Velora.',
    body: 'Swap in your real Velora build retrospective, screenshots, and repository links before tagging v1.',
  },
];
