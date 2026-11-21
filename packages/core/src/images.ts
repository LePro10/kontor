/**
 * Contract for picture sources. The core defines the types only: no network, no codecs.
 * Providers live in @kontor/images and are injected into the async execute of a format package.
 */
export interface ImageQuery {
  /** Concrete subject, place and perspective ("container port aerial"), not an abstract idea ("logistics"). */
  query: string;
  orientation?: "landscape" | "portrait" | "square" | undefined;
  /** Minimum width in pixels. */
  minWidth?: number | undefined;
  /** Hex color the provider's color filter is mapped from, when it has one. */
  color?: string | undefined;
  /** Number of candidates wanted (default 8). */
  count?: number | undefined;
  locale?: string | undefined;
  /** Keep share-alike licences (CC BY-SA). Off by default: the obligation extends to the edited picture. */
  allowShareAlike?: boolean | undefined;
}

export interface ImageLicense {
  /** Short id: "cc0", "pdm", "by", "by-sa", "unsplash", "pexels", "own" … */
  id: string;
  version?: string | undefined;
  url?: string | undefined;
  attributionRequired: boolean;
}

export interface ImageAttribution {
  /** Ready-made credit line, e.g. `"Orchard" by Jane Doe, CC BY 2.0, via Openverse`. */
  text: string;
  creator?: string | undefined;
  sourceUrl: string;
}

export interface ImageCandidate {
  provider: string;
  id: string;
  width: number;
  height: number;
  thumbUrl: string;
  fullUrl: string;
  title?: string | undefined;
  description?: string | undefined;
  tags?: string[] | undefined;
  avgColor?: string | undefined;
  license: ImageLicense;
  attribution: ImageAttribution;
  /** Curation score (higher is better); set by the search, not by the provider. */
  score?: number | undefined;
}

export interface ImageProvider {
  readonly name: string;
  readonly requiresKey: boolean;
  search(query: ImageQuery, signal?: AbortSignal): Promise<ImageCandidate[]>;
  /** Look one picture up by the id a search returned. */
  get(id: string, signal?: AbortSignal): Promise<ImageCandidate | null>;
  /** Download the picture, scaled by the provider to about `maxWidth` pixels where it can. */
  download(candidate: ImageCandidate, maxWidth: number, signal?: AbortSignal): Promise<Uint8Array>;
}

/** What is written into the file next to an embedded picture: alt text, notes and the credits slide. */
export interface ImageCredit {
  text: string;
  provider?: string | undefined;
  id?: string | undefined;
  creator?: string | undefined;
  sourceUrl?: string | undefined;
  license?: string | undefined;
  licenseUrl?: string | undefined;
  attributionRequired?: boolean | undefined;
  /** Changes computed into the pixels (e.g. "greyscale" when effects are baked); crops and DrawingML effects are read from the file. */
  changes?: string[] | undefined;
}

/** Pixel statistics the lint needs. All values are fractions of the value range (0..1). */
export interface ImageStats {
  width: number;
  height: number;
  /** Mean absolute difference between neighbouring pixels on a 64 x 64 thumbnail: near 0 for gradients and blurs. */
  edgeEnergy: number;
  /**
   * Share of neighbouring pixel pairs on that thumbnail with a hard step (more than 12 % of the range).
   * A gradient or blur has none; a night photo or a screenshot of a sparse page has few, but it has them.
   */
  sharpEdges?: number | undefined;
  /** Mean relative luminance per cell of a 3 x 3 grid, row by row. */
  luma: number[];
  /** Edge energy per cell of the same grid (where is the quiet area for text?). */
  detail: number[];
  /** Mean saturation (0 = greyscale). */
  saturation: number;
  /** Mean color as RRGGBB. */
  avgColor: string;
  /** Centre of gravity of the edge energy (0..1): a cheap focus estimate. */
  focus: { x: number; y: number };
}

export type ImageAnalyzer = (bytes: Uint8Array) => ImageStats | null;

/** Reference to a provider picture inside an operation; resolved before the batch runs. */
export interface ImageRef {
  provider: string;
  id: string;
}
