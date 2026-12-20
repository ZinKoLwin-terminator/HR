// Runs `flutter run <args>` and hot-reloads it whenever a file under lib/
// changes, so nobody has to press `r` in the terminal.
//
// `flutter run -d web-server` has no reload-on-save of its own (that comes
// from an IDE), so this sends the `r` key to flutter's stdin after each save.
// Keys typed in this terminal still reach flutter (R = hot restart, q = quit).
//
//   node tool/flutter_autoreload.mjs --dart-define=... -d web-server ...
//   RELOAD_KEY=R node tool/flutter_autoreload.mjs ...   # restart instead
import { spawn, spawnSync } from 'node:child_process';
import { watch } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const reloadKey = process.env.RELOAD_KEY === 'R' ? 'R' : 'r';
const settleMs = 500;

const child = spawn('flutter', ['run', ...process.argv.slice(2)], {
  cwd: appDir,
  shell: true,
  stdio: ['pipe', 'pipe', 'pipe'],
});
child.stdout.pipe(process.stdout);
child.stderr.pipe(process.stderr);
// `end: false`: if this terminal's stdin closes, flutter must keep running.
process.stdin.pipe(child.stdin, { end: false });

// Only send a key once flutter has finished starting and is not mid-reload.
let isReady = false;
let isBusy = false;
let pending = false;
child.stdout.on('data', (chunk) => {
  const text = chunk.toString();
  if (text.includes('Flutter run key commands')) {
    isReady = true;
  }
  // Web prints "Performing hot reload...   1,902ms" when done; mobile prints
  // "Reloaded N of M libraries".
  if (
    /Reloaded \d+ of|Restarted application|Reload rejected|Hot reload (was rejected|failed)|hot (reload|restart)\.\.\.\s+[\d.,]+m?s/i.test(
      text,
    )
  ) {
    isBusy = false;
    if (pending) {
      pending = false;
      reload();
    }
  }
});

function reload() {
  if (!isReady) return;
  if (isBusy) {
    pending = true;
    return;
  }
  isBusy = true;
  console.log(`\n[autoreload] change detected, sending "${reloadKey}"`);
  // The newline matters: with a piped stdin flutter reads whole lines.
  child.stdin.write(`${reloadKey}\n`);
  // Safety net if flutter prints nothing recognisable.
  setTimeout(() => {
    isBusy = false;
  }, 20000).unref();
}

let timer;
watch(join(appDir, 'lib'), { recursive: true }, (_event, file) => {
  // Generated files change with their sources; the source edit already counts.
  if (!file || !file.endsWith('.dart') || /\.(g|freezed)\.dart$/.test(file)) return;
  clearTimeout(timer);
  timer = setTimeout(reload, settleMs);
});

function stop() {
  // `shell: true` means child.pid is cmd.exe: kill its whole tree.
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
  } else {
    child.kill();
  }
}
process.on('SIGINT', () => {
  stop();
  process.exit(130);
});
child.on('exit', (code, signal) => {
  console.log(`[autoreload] flutter exited (code ${code}, signal ${signal})`);
  process.exit(code ?? 0);
});
console.log(`[autoreload] watching lib/ (key "${reloadKey}")`);
