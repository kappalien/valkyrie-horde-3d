import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';
const npmBin = isWin ? 'npm.cmd' : 'npm';

console.log('🚀 正在同時啟動 Valkyrie Horde 多人伺服器 (3001) 與 Vite 前端 (5173)...');

const serverProc = spawn(process.execPath, ['server/index.mjs'], {
  stdio: 'inherit',
});

const viteProc = spawn(npmBin, ['run', 'dev'], {
  stdio: 'inherit',
  shell: isWin,
});

function shutdown() {
  serverProc.kill();
  viteProc.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
serverProc.on('exit', () => shutdown());
viteProc.on('exit', () => shutdown());
