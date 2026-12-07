// Garde des sous-agents : crochet PreToolUse de Claude Code (outils Agent / Task).
// Un sous-agent n'est autorisé que si l'utilisateur l'a accepté pour la demande en cours :
// Lumen écrit alors le fichier LUMEN_AGENT_GATE (effacé à la fin de la demande).
// Sinon le lancement est refusé (code 2) et Claude reçoit l'explication ci-dessous.
const fs = require('fs');
const gate = process.env.LUMEN_AGENT_GATE;
let allowed = false;
try { allowed = !!gate && fs.readFileSync(gate, 'utf8').trim() === '1'; } catch {}
if (allowed) process.exit(0);
process.stderr.write("Sous-agent refusé : l'utilisateur n'autorise aucun sous-agent sans son accord (ils coûtent cher). "
  + "Fais le travail toi-même avec tes outils (Glob, Grep, Read, Bash…). Si un sous-agent est vraiment utile, "
  + "demande-lui d'abord à voix haute, en une phrase, pourquoi ; il répondra par exemple « oui, lance le sous-agent ».");
process.exit(2);
