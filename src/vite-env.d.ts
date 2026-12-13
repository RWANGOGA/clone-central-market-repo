/// <reference types="vite/client" />

/**
 * Build-time configuration. VITE_API_BASE is only set when the shop is served
 * from somewhere that cannot proxy /api itself — today that is GitHub Pages.
 */
interface ImportMetaEnv {
  readonly VITE_API_BASE?: string;
  /**
   * Street-map tiles. Defaults to OpenStreetMap's own servers, which are fine
   * for a demo but have a fair-use policy; point this at a paid provider (with
   * VITE_MAP_TILES_ATTRIBUTION) before real traffic. See README, "Maps".
   */
  readonly VITE_MAP_TILES_URL?: string;
  readonly VITE_MAP_TILES_ATTRIBUTION?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/**
 * Figma-exported images are imported as `figma:asset/<file>.png` and rewritten
 * by the custom resolver in vite.config.ts to `src/assets/<file>.png`. Vite
 * knows about the scheme; TypeScript does not, so without this every such
 * import is a "cannot find module" error. The plugin returns a URL string, so
 * the default export is typed as one.
 */
declare module 'figma:asset/*' {
  const src: string;
  export default src;
}
