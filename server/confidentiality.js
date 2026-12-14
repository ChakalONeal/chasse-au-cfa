import fs from 'node:fs';
import path from 'node:path';

// Vérifications locales uniquement. Aucun code de production ne figure dans ce module
// et les messages ne reproduisent jamais le contenu d'un fichier confidentiel.
function resolvedLocation(file) {
  const full = path.resolve(file);
  if (fs.existsSync(full)) return fs.realpathSync(full);
  const parent = path.dirname(full);
  if (parent === full) return full;
  return path.join(resolvedLocation(parent), path.basename(full));
}
function contains(dir, file) {
  const relative = path.relative(dir, file);
  return relative === '' || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
}
const publishedDirs = (root) => ['public', 'docs'].map(name => path.join(root, name));
export function assertPrivateLocation(root, file) {
  for (const dir of publishedDirs(root)) {
    if (contains(path.resolve(dir), path.resolve(file)) || contains(resolvedLocation(dir), resolvedLocation(file))) {
      throw new Error('Données confidentielles dans un dossier publié : choisissez un emplacement hors de public/ et docs/.');
    }
  }
}
const privateName = /^(?:papiers-seed\.txt|admin-token\.txt|liste-maitre\.csv|tickets-.*\.(?:pdf|html)|verification-.*\.txt|resultats-.*\.csv|chasse-au-cfa-.*\.csv|\.env(?:\..*)?|.*\.(?:db|sqlite3?)(?:-.*)?)$/i;
export function assertNoPublishedSecrets(root, papers) {
  const values = papers.flatMap(p => [p.code, p.code.slice(0, 4) + '-' + p.code.slice(4)]);
  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    if (fs.lstatSync(dir).isSymbolicLink()) throw new Error('Lien symbolique interdit dans les fichiers publiés.');
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isSymbolicLink() || privateName.test(entry.name) || /^data(?:-|$)/i.test(entry.name) || entry.name === 'sauvegardes') {
        throw new Error('Fichier ou dossier confidentiel potentiel dans un dossier publié. Vérifiez son contenu localement.');
      }
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile()) {
        const content = fs.readFileSync(file).toString('utf8').toUpperCase();
        if (values.some(code => content.includes(code))) {
          throw new Error('Un code de ticket est présent dans un fichier publié. Retirez le fichier avant de démarrer.');
        }
      }
    }
  }
  for (const dir of publishedDirs(root)) walk(dir);
}
