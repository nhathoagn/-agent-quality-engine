import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { createPublicKey, verify } from 'node:crypto';
import { dirname } from 'node:path';
import { digest, identifier } from './oracle.mjs';

const registry = process.platform === 'win32'
  ? 'C:\\Program Files\\AgentQualityEngine\\reviewers.json'
  : process.platform === 'darwin' ? '/private/etc/agent-quality-engine/reviewers.json' : '/etc/agent-quality-engine/reviewers.json';

function machineRegistry() {
  const paths = [dirname(registry), registry];
  if (paths.some(path => realpathSync(path) !== path)) return null;
  if (process.platform === 'win32') {
    const script = `
      $ErrorActionPreference = 'Stop'
      $trusted = 'S-1-5-18','S-1-5-32-544','S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464'
      $sid = [System.Security.Principal.SecurityIdentifier]
      $principal = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
      if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { exit 1 }
      foreach ($path in '${paths[0]}','${registry}') {
        $acl = if ([System.IO.Directory]::Exists($path)) {
          [System.IO.Directory]::GetAccessControl($path)
        } else {
          [System.IO.File]::GetAccessControl($path)
        }
        if ($acl.GetOwner($sid).Value -notin $trusted) { exit 1 }
        foreach ($rule in $acl.GetAccessRules($true, $true, $sid)) {
          if ($rule.AccessControlType -eq 'Allow' -and ($rule.FileSystemRights -band 0xD0156) -and
              $rule.IdentityReference.Value -notin $trusted) { exit 1 }
        }
      }`;
    execFileSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: 'ignore', timeout: 5000 });
  } else {
    if (process.getuid() === 0) return null;
    for (const path of paths) {
      const stat = statSync(path);
      if (stat.uid !== 0 || (stat.mode & 0o022)) return null;
    }
  }
  if (!statSync(registry).isFile() || statSync(registry).size > 1048576) return null;
  return JSON.parse(readFileSync(registry, 'utf8'));
}

function publicKey(entry, role) {
  if (entry?.role !== role || typeof entry.key !== 'string' || !entry.key.startsWith('-----BEGIN PUBLIC KEY-----')) {
    throw Error('Untrusted role');
  }
  const key = createPublicKey(entry.key);
  if (key.asymmetricKeyType !== 'ed25519') throw Error('Expected Ed25519');
  return key;
}

function resolvePair(actor, reviewer, trusted) {
  if (actor === reviewer) return { status: 'SAME_IDENTITY' };
  try {
    const keys = trusted === undefined ? machineRegistry() : trusted;
    if (!keys) return { status: 'REGISTRY_UNAVAILABLE' };
    if (!Object.hasOwn(keys, actor) || !Object.hasOwn(keys, reviewer)) return { status: 'NOT_ENROLLED' };
    const dev = keys[actor];
    const qa = keys[reviewer];
    if (dev?.disabled || qa?.disabled) return { status: 'DISABLED' };
    if (dev?.personId !== undefined || qa?.personId !== undefined) {
      if (identifier(dev.personId) === identifier(qa.personId)) return { status: 'SAME_IDENTITY' };
    }
    const actorKey = publicKey(dev, 'actor');
    const reviewerKey = publicKey(qa, 'reviewer');
    if (actorKey.equals(reviewerKey)) return { status: 'SAME_KEY' };
    return { status: 'READY', actorKey, reviewerKey };
  } catch (error) {
    return { status: error.code === 'ENOENT' || error.code === 'EACCES' ? 'REGISTRY_UNAVAILABLE' : 'INVALID_REGISTRY' };
  }
}

export function checkReviewers(request) {
  const { status } = resolvePair(identifier(request.actor), identifier(request.reviewer));
  return { ready: status === 'READY', status };
}

export function approval(record, request, trusted) {
  const actor = identifier(request.actor);
  const reviewer = identifier(request.reviewer);
  const message = 'AQE:review:v1:' + digest({ actor, reviewer, record });
  const denied = status => ({ message, verified: false, status });
  if (Object.hasOwn(request, 'role') || Object.hasOwn(request, 'verified')) return denied('INVALID_REQUEST');
  const pair = resolvePair(actor, reviewer, trusted);
  if (pair.status !== 'READY') return denied(pair.status);
  if (!request.actorSignature || !request.reviewerSignature) return denied('PENDING_SIGNATURES');
  const valid = (key, signature) => typeof signature === 'string' && /^[A-Za-z0-9+/]{86}==$/.test(signature)
    && verify(null, Buffer.from(message), key, Buffer.from(signature, 'base64'));
  if (!valid(pair.actorKey, request.actorSignature) || !valid(pair.reviewerKey, request.reviewerSignature)) {
    return denied('INVALID_SIGNATURE');
  }
  return { message, verified: true, status: 'VERIFIED' };
}
