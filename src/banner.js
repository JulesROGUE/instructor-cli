import pc from 'picocolors';

// Each letter is drawn on its own rows, then the rows are joined, so columns always line up.
const BIG = {
  I: ['██╗', '██║', '██║', '██║', '██║', '╚═╝'],
  N: ['███╗   ██╗', '████╗  ██║', '██╔██╗ ██║', '██║╚██╗██║', '██║ ╚████║', '╚═╝  ╚═══╝'],
  S: ['███████╗', '██╔════╝', '███████╗', '╚════██║', '███████║', '╚══════╝'],
  T: ['████████╗', '╚══██╔══╝', '   ██║   ', '   ██║   ', '   ██║   ', '   ╚═╝   '],
  R: ['██████╗ ', '██╔══██╗', '██████╔╝', '██╔══██╗', '██║  ██║', '╚═╝  ╚═╝'],
  U: ['██╗   ██╗', '██║   ██║', '██║   ██║', '██║   ██║', '╚██████╔╝', ' ╚═════╝ '],
  C: [' ██████╗', '██╔════╝', '██║     ', '██║     ', '╚██████╗', ' ╚═════╝'],
  O: [' ██████╗ ', '██╔═══██╗', '██║   ██║', '██║   ██║', '╚██████╔╝', ' ╚═════╝ '],
};

const SMALL = {
  I: ['▀█▀', '▄█▄'],
  N: ['█▄ █', '█ ▀█'],
  S: ['█▀▀', '▄▄█'],
  T: ['▀█▀', ' █ '],
  R: ['█▀█', '█▀▄'],
  U: ['█ █', '█▄█'],
  C: ['█▀▀', '█▄▄'],
  O: ['█▀█', '█▄█'],
};

function draw(font, word) {
  const letters = [...word].map((ch) => font[ch]);
  return letters[0].map((_, row) => letters.map((l) => l[row]).join(' '));
}

/** INSTRUCTOR logo in ASCII art; falls back to a compact version on narrow terminals. */
export function banner(columns = process.stdout.columns ?? 80) {
  const big = draw(BIG, 'INSTRUCTOR');
  const lines = columns >= big[0].length + 4 ? big : draw(SMALL, 'INSTRUCTOR');
  return ['', ...lines.map((l) => `  ${pc.cyan(l)}`), ''].join('\n');
}
