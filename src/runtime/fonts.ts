import '@fontsource-variable/inter/wght.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/600.css';

export const SANS = '"Inter Variable", "Inter", system-ui, sans-serif';
export const MONO = '"JetBrains Mono", ui-monospace, Menlo, monospace';

/** Resolve once every face the clips use is decoded, so frame 0 never draws with a fallback font. */
export async function loadFonts(): Promise<void> {
  const probes = [
    `400 32px ${SANS}`,
    `600 32px ${SANS}`,
    `700 32px ${SANS}`,
    `400 32px ${MONO}`,
    `600 32px ${MONO}`,
  ];
  await Promise.all(probes.map((p) => document.fonts.load(p, 'AaZz09❯✓')));
  await document.fonts.ready;
}
