/**
 * ─────────────────────────────────────────────────────────────────────
 *  EDIT THIS ONE FILE to personalize your entire portfolio!
 *  Swap in your real name, university, bio, projects, links, and email.
 *  Fields marked `plateImage` / `cabinModelUrl` double as Option 3
 *  upgrade seams (custom generated plates or a Blender `.glb` cabin).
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
  /** Option 3 upgrade slot: high-res plate artwork path under public/ */
  plateImage: string;
  plateAlt: string;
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
    /**
     * Option 3 upgrade slot: drop a Draco/Meshopt `.glb` cabin under `public/models/`
     * and set e.g. `./models/cabin.glb` to swap out the procedural cabin seamlessly.
     */
    cabinModelUrl?: string;
    enableBloom: boolean;
    enableFilmGrain: boolean;
    fogDensityScale: number;
  };
}

export const PORTFOLIO: PortfolioConfig = {
  owner: {
    name: 'Your Name',
    wordmark: 'Your Name',
    monogram: 'YN',
    role: 'CS Student & Creative Developer',
    school: 'B.Tech / B.S. Computer Science · Class of 2027',
    location: 'India · IST (UTC+5:30)',
    coordinates: '45.5152° N · 122.6784° W',
    availability: 'Open for Summer 2027 Internships',
    email: 'hello@yourdomain.dev',
    resumeUrl: null,
    socials: [
      { label: 'GitHub', href: 'https://github.com/yourusername', handle: '@yourusername' },
      { label: 'LinkedIn', href: 'https://linkedin.com/in/yourusername', handle: '/in/yourusername' },
      { label: 'X / Twitter', href: 'https://x.com/yourusername', handle: '@yourusername' },
      { label: 'Resume', href: '#contact', handle: 'PDF · Request' },
    ],
  },
  hero: {
    eyebrow: '01 / APPROACH · CS STUDENT & CREATIVE DEV',
    headlinePrefix: 'Systems built with',
    headlineItalic: 'quiet craft.',
    subline:
      'Exploring the seam between low-level computer science, real-time graphics, and tactile interfaces that feel calm to use.',
  },
  about: {
    eyebrow: '02 / THRESHOLD · ABOUT',
    heading: 'Engineering beneath the surface, warmth at the edge.',
    paragraphs: [
      'I am a computer science student who likes knowing how the whole stack breathes—from cache-friendly data layouts and GLSL fragment shaders to how typography catches light across a screen.',
      'This clearing is a working notebook of sample builds you can replace right inside src/config/portfolio.ts. Swap in your own story, repos, and case studies while the world stays intact.',
    ],
    highlights: [
      { label: 'Focus', value: 'Systems · Graphics · Interactive Web' },
      { label: 'Core Stack', value: 'C++, Rust, TypeScript, Three.js, GLSL' },
      { label: 'Currently', value: 'Real-time rendering & distributed logs' },
      { label: 'Mode', value: 'Sample copy · 1-file editable config' },
    ],
  },
  projects: [
    {
      id: 'northline',
      index: '01',
      title: 'Northline',
      subtitle: 'Real-Time Terrain & Contour Shader Engine',
      year: '2026',
      role: 'Solo Author · Sample Project',
      category: 'Graphics / WebGL',
      stack: ['TypeScript', 'Three.js', 'GLSL', 'Web Workers'],
      summary:
        'A heightmap streaming engine that renders stepped elevation contours, atmospheric scattering, and LOD terrain chunks at a locked 60 FPS inside the browser.',
      problem:
        'Dense topographic meshes stalled main-thread uploads and broke frame pacing whenever the camera moved swiftly across ridgelines.',
      architecture:
        'Split terrain synthesis into a ring-buffered worker pool generating quantized heightfields and vertex normals off-thread, feeding a shared custom ShaderMaterial with distance-based morphing between LOD tiers.',
      optimization: {
        heading: 'Zero-Allocation Chunk Morphing',
        note: 'Vertex heights blend continuously toward the coarser ring before swap, eliminating T-junction cracks and popping without duplicate geometry uploads.',
        language: 'glsl',
        snippet: `float morph = smoothstep(uMorphStart, uMorphEnd, distToCam);
vec2 snapped = floor(worldXZ / uCoarseStep) * uCoarseStep;
float h = mix(sampleHeight(worldXZ), sampleHeight(snapped), morph);`,
      },
      tradeoffs:
        'Chose quantized 16-bit height textures over raw float buffers to cut GPU bandwidth in half, trading sub-centimeter vertical precision at extreme zoom.',
      metrics: [
        { label: 'Frame Budget', value: '6.4 ms' },
        { label: 'Triangles', value: '1.2M / frame' },
        { label: 'Bundle Size', value: '48 KB gz' },
      ],
      plateImage: './assets/plates/plate-01-northline.jpg',
      plateAlt: 'Stepped pale cedar and sage-slate topographic mountain contour sculpture in soft golden mist',
      accentHex: '#a97d52',
      links: {
        live: 'https://example.com/northline',
        source: 'https://github.com/yourusername/northline',
      },
    },
    {
      id: 'hearth-os',
      index: '02',
      title: 'HearthOS',
      subtitle: 'Local-First Terminal & Window Workspace',
      year: '2026',
      role: 'Systems & UI · Sample Project',
      category: 'Systems / Tooling',
      stack: ['Rust', 'WebAssembly', 'Canvas 2D', 'SQLite'],
      summary:
        'A keyboard-native split workspace unifying note buffers, command palettes, and live log streams with zero cloud dependency and sub-frame input latency.',
      problem:
        'Electron-heavy dev tools traded hundreds of megabytes of memory for sluggish split-pane resizing and unpredictable keystroke jitter.',
      architecture:
        'Modeled panes as an immutable binary space partition (BSP) tree compiled in Rust, persisting workspace snapshots into a local write-ahead SQLite file while rendering crisp glyph runs onto a single composited surface.',
      optimization: {
        heading: 'Dirty-Rect Glyph Caching',
        note: 'Only mutated terminal rows re-rasterize onto the atlas, letting idle panes stay near zero CPU while preserving smooth resize animations.',
        language: 'rust',
        snippet: `for (row_idx, row) in buf.dirty_rows() {
    let slot = atlas.alloc_or_reuse(row_idx, row.hash());
    if slot.stale { rasterizer.draw(row, slot.rect); }
}`,
      },
      tradeoffs:
        'Skipped full CSS layout flex flexibility in favor of deterministic BSP math—harder to theme arbitrarily, dramatically faster under heavy live log output.',
      metrics: [
        { label: 'Cold Boot', value: '38 ms' },
        { label: 'Idle RAM', value: '24 MB' },
        { label: 'Key-to-Photon', value: '3.1 ms' },
      ],
      plateImage: './assets/plates/plate-02-hearth.jpg',
      plateAlt: 'Dark walnut studio desk and warm brass lamp beside a rain-speckled twilight cabin window overlooking pines',
      accentHex: '#e89c45',
      links: {
        live: 'https://example.com/hearth-os',
        source: 'https://github.com/yourusername/hearth-os',
      },
    },
    {
      id: 'timber-db',
      index: '03',
      title: 'Timber DB',
      subtitle: 'Embedded Append-Only LSM Storage Engine',
      year: '2025',
      role: 'Core Engineering · Sample Project',
      category: 'Databases / C++',
      stack: ['C++20', 'mmap', 'Bloom Filters', 'Catch2'],
      summary:
        'A compact key-value storage engine built from scratch implementing a WAL, skiplist memtable, leveled SSTable compaction, and crash-recovery replay.',
      problem:
        'Needed to deeply understand write amplification, durable crash recovery, and read tail-latency trade-offs beyond textbook diagrams.',
      architecture:
        'Writes land sequentially in a CRC32-checksummed write-ahead log and in-memory skiplist. Flushed SSTables store prefix-compressed blocks with sparse fence pointers and per-table Bloom filters.',
      optimization: {
        heading: 'Prefix-Compressed Fence Pointers',
        note: 'Combining Bloom filters with in-memory block boundary keys avoids disk seeks on missing keys and cuts random-read syscalls dramatically.',
        language: 'cpp',
        snippet: `if (!table.bloom.may_contain(key)) continue;
const auto block_idx = upper_bound_fence(table.fences, key);
return scan_prefix_block(table.read_block(block_idx), key);`,
      },
      tradeoffs:
        'Prioritized sequential write throughput and simplicity via single-threaded background compaction, accepting brief p99 spikes under sustained overwrites.',
      metrics: [
        { label: 'Seq Write', value: '410k ops/s' },
        { label: 'Read Miss', value: '< 1.8% disk' },
        { label: 'Recovery', value: '100% WAL pass' },
      ],
      plateImage: './assets/plates/plate-03-timber.jpg',
      plateAlt: 'Interlocking smoked cedar, honed basalt stone, and brushed brass horizontal strata sculpture under golden light',
      accentHex: '#c9a26b',
      links: {
        source: 'https://github.com/yourusername/timber-db',
      },
    },
    {
      id: 'solstice',
      index: '04',
      title: 'Solstice',
      subtitle: 'Atmospheric Scattering & Fluid Reflection Lab',
      year: '2025',
      role: 'Creative Coding · Sample Project',
      category: 'Shaders / WebGPU',
      stack: ['WebGPU', 'WGSL', 'TypeScript', 'Vite'],
      summary:
        'An interactive alpine twilight sandbox pairing physically inspired Rayleigh/Mie sky scattering with planar mirror reflections and drifting height-fog layers.',
      problem:
        'Static skyboxes freeze mood and disconnect water reflections whenever sun elevation or fog hue shifts dynamically.',
      architecture:
        'Evaluates single-scattering sky LUTs once whenever sun elevation changes, reuses the live sky color inside Fresnel-weighted planar water reflections, and warps ground mist with animated domain-warped FBM.',
      optimization: {
        heading: 'Dirty-Flagged Sky LUT Precompute',
        note: 'Caching optical depth into a tiny 128×64 lookup table makes continuous dawn-to-night blending nearly free on integrated laptop GPUs.',
        language: 'wgsl',
        snippet: `let sunCos = dot(rayDir, sunDir);
let mie = phaseHG(sunCos, 0.76) * uSunGlow;
let sky = textureSampleLevel(skyLut, samp, lutUV(rayDir.y, sunDir.y), 0.0);`,
      },
      tradeoffs:
        'Omits multi-bounce volumetric cloud raymarching to remain silky smooth at high DPR on student laptops and mobile GPUs.',
      metrics: [
        { label: 'Sky Pass', value: '0.28 ms' },
        { label: 'LUT Size', value: '128 × 64 px' },
        { label: 'FPS (1440p)', value: '120 FPS' },
      ],
      plateImage: './assets/plates/plate-04-solstice.jpg',
      plateAlt: 'Mirror-still alpine forest lake reflecting layered misty pine ridges at golden hour to twilight',
      accentHex: '#dfa368',
      links: {
        live: 'https://example.com/solstice',
        source: 'https://github.com/yourusername/solstice',
      },
    },
  ],
  capabilities: [
    {
      index: '01',
      title: 'Systems & Core CS',
      description: 'Memory-conscious engines, concurrency, storage internals, algorithms, and clean profiling.',
      tools: ['C++20', 'Rust', 'Python', 'Linux', 'SQLite'],
    },
    {
      index: '02',
      title: 'Real-Time 3D & Shaders',
      description: 'Custom GLSL/WGSL pipelines, procedural geometry, atmosphere models, and scroll-choreographed cameras.',
      tools: ['Three.js', 'WebGL2', 'GLSL', 'WebGPU', 'Blender'],
    },
    {
      index: '03',
      title: 'Editorial Web & Motion',
      description: 'Accessible, responsive interfaces pairing typographic rigor with weighted inertia and micro-interactions.',
      tools: ['TypeScript', 'Vite', 'GSAP', 'Lenis', 'React'],
    },
  ],
  process: [
    {
      phase: 'I · Model',
      title: 'Understand the constraint',
      detail: 'Start from memory layout, frame budget, and user intent before reaching for abstractions or libraries.',
    },
    {
      phase: 'II · Build',
      title: 'Prototype in thin slices',
      detail: 'Ship working vertical slices early—shader math, camera feel, and benchmarks verified live every pass.',
    },
    {
      phase: 'III · Polish',
      title: 'Tune the quiet details',
      detail: 'Dial contrast, easing curves, keyboard ergonomics, and edge cases until nothing feels accidental.',
    },
  ],
  contact: {
    eyebrow: '05 / HEARTH · CONTACT',
    headlinePrefix: 'Pull up a chair,',
    headlineItalic: 'let us build something lasting.',
    note: 'Available for internships, research collaborations, graphics/systems projects, and thoughtful web builds.',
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
