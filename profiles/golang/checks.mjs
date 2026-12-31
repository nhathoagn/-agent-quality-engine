import { detect } from './detect.mjs';

export function checks(file) {
  const profile = detect(file);
  if (profile.status !== 'ready') return { ...profile, commands: [], race: 'unavailable' };
  const cwd = profile.packageDir;
  const commands = [
    { name: 'test', command: 'go', args: ['test', '-json', '-count=1', '.'], cwd },
    { name: 'vet', command: 'go', args: ['vet', '.'], cwd },
  ];
  const race = process.env.CGO_ENABLED === '0' && (process.env.GOOS || process.platform) !== 'darwin'
    ? 'unavailable' : 'conditional';
  if (race === 'conditional') {
    commands.push({ name: 'race', command: 'go', args: ['test', '-race', '-count=1', '.'], cwd });
  }
  return { ...profile, commands, race };
}
