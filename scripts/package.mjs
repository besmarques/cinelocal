import { packager } from '@electron/packager';
import { spawnSync } from 'node:child_process';
import { access, copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const release = resolve('release');
const project = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const name = project.productName;
const electronVersion = project.devDependencies.electron;
const appId = 'local.cinema.desktop';

async function packageWindows(source, output) {
  const npm = process.env.npm_execpath;
  if (!npm) throw new Error('Executa npm run package para criar a aplicação Windows.');
  const result = spawnSync(process.execPath, [
    npm, 'exec', '--yes', '--package=electron-builder@26.18.0', '--',
    'electron-builder', '--projectDir', source, '--win', 'portable', '--x64'
  ], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('O empacotamento Windows terminou com código ' + result.status + '.');
  const artifact = join(release, name + '.exe');
  await rename(join(output, name + '.exe'), artifact);
  return artifact;
}

async function packageMac(source) {
  const [folder] = await packager({
    dir: source, out: release, name, platform: 'darwin', arch: 'universal', electronVersion,
    asar: true, overwrite: true, appBundleId: appId, osxSign: { identity: '-' },
    icon: resolve('assets/icon.icns')
  });
  return join(folder, name + '.app');
}

async function main() {
  if (!['win32', 'darwin'].includes(process.platform)) {
    throw new Error('Executa npm run package no Windows ou no macOS.');
  }
  await mkdir(release, { recursive: true });
  const temporary = await mkdtemp(join(release, '.cinema-build-'));
  const source = join(temporary, 'app');
  const output = join(temporary, 'output');
  try {
    await mkdir(join(source, 'desktop'), { recursive: true });
    await mkdir(join(source, 'dist'));
    for (const file of ['desktop/main.cjs', 'desktop/preload.cjs', 'desktop/catalog.cjs',
      'dist/index.html', 'dist/app.css', 'dist/app.js', 'dist/icon.png']) {
      await copyFile(file, join(source, file));
    }
    await writeFile(join(source, 'package.json'), JSON.stringify({
      name: project.name, productName: name, version: project.version, main: project.main,
      description: 'Catálogo de filmes, séries e anime',
      build: {
        appId, electronVersion, npmRebuild: false, directories: { output },
        win: { target: 'portable', artifactName: name + '.exe', icon: resolve('assets/icon.ico') },
        nsis: { installerIcon: resolve('assets/icon.ico') }
      }
    }));
    const artifact = await (process.platform === 'win32' ? packageWindows(source, output) : packageMac(source));
    await access(artifact);
    console.log(artifact);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
