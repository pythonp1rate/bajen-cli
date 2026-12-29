// BAJEN: talks to Docker for the Docker view in the side panel.
// It lists your containers and can start, stop and restart one. It never removes or creates anything.

const { execFile } = require('child_process');

const SEP = '\x1f'; // between the parts of one line
const ID = /^[0-9a-f]{12,64}$/;
const ACTIONS = ['start', 'stop', 'restart'];

function plainError(err, errText) {
  if (err.code === 'ENOENT') return "Docker isn't installed";
  if (/permission denied/i.test(errText)) return "You don't have permission to use Docker";
  if (/cannot connect|failed to connect|is the docker daemon running/i.test(errText)) return "Docker isn't running";
  if (err.killed) return "Docker didn't answer in time";
  return (errText || err.message).trim().split('\n')[0];
}

function docker(args, timeout) {
  return new Promise((resolve, reject) => {
    execFile('docker', args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (err, out, errText) => {
      if (err) reject(new Error(plainError(err, errText)));
      else resolve(out);
    });
  });
}

// Every container, also the stopped ones. "project" and "service" are set for those made by docker compose.
async function list() {
  const parts = ['.ID', '.Names', '.Image', '.State', '.Status', '.Ports',
    '.Label "com.docker.compose.project"', '.Label "com.docker.compose.service"'];
  const out = await docker(['ps', '-a', '--no-trunc', '--format', parts.map((p) => `{{${p}}}`).join(SEP)], 15000);
  return out.split('\n').filter(Boolean).map((line) => {
    const [id, name, image, state, status, ports, project, service] = line.split(SEP);
    return { id, name, image, state, status, ports, project, service };
  });
}

async function act(action, id) {
  if (!ACTIONS.includes(action) || !ID.test(id)) throw new Error('Unknown container');
  await docker([action, id], 90000); // stopping can take a while: Docker lets the program finish first
}

// The command a log tab runs. It waits for Enter at the end, so the logs of a stopped container stay readable.
function logsCommand(id) {
  if (!ID.test(id)) return null;
  const script = 'docker logs -f --tail 500 "$1"; printf "\\n\\033[2m[end of logs, press Enter to close]\\033[0m"; read -r _';
  return ['/bin/sh', ['-c', script, 'sh', id]];
}

module.exports = { list, act, logsCommand };
