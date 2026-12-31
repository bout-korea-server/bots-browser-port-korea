import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  exportServerProfile,
  validateServerProfile,
  diffServerProfiles,
  simulateProfileBalance,
  applyServerProfile,
} from './server-profile.mjs';

const PROPOSALS_LIMIT = 50;
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;

export const profileProposalsFile = process.env.BOTS_PROFILE_PROPOSALS_FILE ||
  fileURLToPath(new URL('../../runtime/state/profile-proposals.json', import.meta.url));

function resolveProposalsFile(files = {}) {
  return files.profileProposalsFile ?? profileProposalsFile;
}

async function writeJsonAtomic(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temp, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', encoding: 'utf8' });
    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, { force: true });
  }
}

async function readProposalsRaw(file) {
  try {
    const raw = await fs.readFile(file, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed?.proposals) ? parsed.proposals : [];
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return [];
    throw error;
  }
}

function pruneProposals(proposals) {
  if (proposals.length <= PROPOSALS_LIMIT) return proposals;
  const keep = [...proposals];
  while (keep.length > PROPOSALS_LIMIT) {
    let dropIdx = -1;
    for (let i = keep.length - 1; i >= 0; i--) {
      if (keep[i].status !== 'pending') {
        dropIdx = i;
        break;
      }
    }
    keep.splice(dropIdx >= 0 ? dropIdx : keep.length - 1, 1);
  }
  return keep;
}

export async function listProposals(files = {}) {
  const file = resolveProposalsFile(files);
  return readProposalsRaw(file);
}

export async function createProposal(input = {}, files = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RangeError('Invalid proposal payload');
  }
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title || title.length > 120 || CONTROL_CHAR_RE.test(title)) {
    throw new RangeError('Proposal title must be 1 to 120 printable characters');
  }
  const rationale = typeof input.rationale === 'string' ? input.rationale.trim().slice(0, 1000) : '';
  const author = typeof input.author === 'string' && input.author.trim()
    ? input.author.trim().replace(CONTROL_CHAR_RE, '').slice(0, 60)
    : 'ai';
  const mode = input.mode === undefined ? 'merge' : input.mode;
  if (!['replace', 'merge'].includes(mode)) {
    throw new RangeError('Proposal mode must be "replace" or "merge"');
  }
  if (!input.profile || typeof input.profile !== 'object' || Array.isArray(input.profile)) {
    throw new RangeError('Proposal must include a profile object');
  }

  const current = await exportServerProfile(files, { name: 'Live Server Profile' });
  const validated = validateServerProfile(input.profile, { baseProfile: current, mode });
  const diff = diffServerProfiles(current, validated);
  const simulation = simulateProfileBalance(validated);

  const proposal = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    author,
    title,
    rationale,
    mode,
    status: 'pending',
    profile: validated,
    diff,
    simulation,
    resolvedAt: null,
    resolutionNote: null,
  };

  const file = resolveProposalsFile(files);
  const existing = await readProposalsRaw(file);
  const next = pruneProposals([proposal, ...existing]);
  await writeJsonAtomic(file, { version: 1, proposals: next });
  return { proposal };
}

export async function approveProposal(id, files = {}, { approver = 'admin' } = {}) {
  if (typeof id !== 'string' || !id.trim()) {
    throw new RangeError('Proposal id is required');
  }
  const file = resolveProposalsFile(files);
  const existing = await readProposalsRaw(file);
  const target = existing.find((p) => p.id === id.trim());
  if (!target) {
    throw new RangeError(`Proposal not found: ${id}`);
  }
  if (target.status !== 'pending') {
    throw new RangeError(`Proposal is already ${target.status}`);
  }

  const applyResult = await applyServerProfile(target.profile, files, {
    mode: 'replace',
    recordRollback: true,
    actor: `${target.author} (approved by ${approver})`,
    reason: `Proposal: ${target.title}`,
  });

  target.status = 'approved';
  target.resolvedAt = new Date().toISOString();
  target.resolutionNote = `Approved by ${approver}`;
  await writeJsonAtomic(file, { version: 1, proposals: existing });
  return { proposal: target, ...applyResult };
}

export async function rejectProposal(id, { note = '' } = {}, files = {}) {
  if (typeof id !== 'string' || !id.trim()) {
    throw new RangeError('Proposal id is required');
  }
  const file = resolveProposalsFile(files);
  const existing = await readProposalsRaw(file);
  const target = existing.find((p) => p.id === id.trim());
  if (!target) {
    throw new RangeError(`Proposal not found: ${id}`);
  }
  if (target.status !== 'pending') {
    throw new RangeError(`Proposal is already ${target.status}`);
  }

  target.status = 'rejected';
  target.resolvedAt = new Date().toISOString();
  target.resolutionNote = String(note ?? '').trim().slice(0, 300);
  await writeJsonAtomic(file, { version: 1, proposals: existing });
  return { proposal: target };
}
