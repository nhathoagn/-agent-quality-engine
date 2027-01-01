import { id } from './events.mjs';
import { digest, identifier } from './oracle.mjs';
import { review } from './qa.mjs';

function caseSummary(item, requirement, locked) {
  const expected = Object.fromEntries(locked.expected.map(({ name, hash }) => [name, hash]));
  return {
    contract: digest({ source: requirement.source, expected }), inputHash: locked.input,
    id: identifier(item.id), execution: item.execution === true, business: item.business ?? 'UNKNOWN',
    outcome: item.outcome, retryConflict: item.retryConflict, finding: item.finding, controlMatches: item.controlMatches,
    assertions: item.assertions.map(({ name, status }) => ({ name: identifier(name), status })),
  };
}

function selfCheck({ observed, requirements, approvalStatus }) {
  const failed = [];
  const unresolved = [];
  for (const requirement of requirements) {
    if (requirement.outcome === 'BLOCKED' || !requirement.cases.length) {
      unresolved.push(requirement.id);
      continue;
    }
    for (const item of requirement.cases) {
      if (item.outcome === 'FAIL') failed.push(item.id);
      else if (item.outcome !== 'PASS') unresolved.push(item.id);
    }
  }
  const action = approvalStatus === 'STALE_EVIDENCE' ? 'RERUN' : {
    PASS: 'COMPLETE', FAIL: 'FIX', BLOCKED: 'UNBLOCK', UNKNOWN: 'COLLECT',
  }[observed];
  return { result: observed, action, failed, unresolved };
}

export function ticketReport(token, ticket, { solo = false } = {}) {
  const result = review(token, undefined, { allowUnsigned: true });
  const { run, evidence } = result.dossier;
  if (ticket !== undefined && id(run.repo, identifier(ticket)) !== run.taskId) throw Error('Wrong ticket');
  const { dataset, host, hostVersion, mode, profile, kind, at } = run.registration;
  const feedback = result.selfReported;
  return {
    version: 1, ticket: ticket ?? run.taskId, registeredAt: new Date(at).toISOString(),
    dataset, host, hostVersion, mode, profile, kind, environment: run.oracle.environment, oracleVersion: run.oracle.version,
    business: result.business, observed: result.observed, verdict: result.verdict, verified: result.verified,
    approvalStatus: result.approvalStatus, coverage: result.coverage, provenance: result.provenance,
    ...(solo && { solo: selfCheck(result) }),
    attempts: evidence.map(({ start, result: capture }, index) => ({
      phase: run.attempts[index].phase, startedAt: new Date(start?.at ?? run.attempts[index].at).toISOString(),
      captured: Boolean(capture), cases: capture?.cases.map(({ id, business, outcome }) => ({ id: identifier(id), business, outcome })) ?? [],
    })),
    requirements: result.requirements.map((r, i) => {
      const requirement = run.oracle.requirements[i];
      return { id: identifier(r.id), outcome: r.outcome,
        cases: r.cases.map((item, j) => caseSummary(item, requirement, requirement.cases[j])) };
    }),
    selfReported: feedback ? { revision: feedback.revision, firstCheck: feedback.firstCheck, delivery: feedback.delivery,
      pending: feedback.pending, reviewMinutes: feedback.reviewMinutes } : null,
  };
}

const flag = value => value === true ? 'Có' : value === false ? 'Không' : '—';

const instructions = {
  COMPLETE: 'Đã kiểm đủ các yêu cầu đã đăng ký.',
  FIX: 'Sửa các case lỗi rồi kiểm tra lại trong lượt mới.',
  UNBLOCK: 'Giải quyết điều kiện bị chặn trước khi kiểm tra lại.',
  COLLECT: 'Bổ sung bằng chứng còn thiếu hoặc xử lý kết quả mâu thuẫn.',
  RERUN: 'Bằng chứng đã cũ. Chạy lại kiểm tra trên phiên bản hiện tại.',
};

export function markdown(report) {
  const { coverage, provenance, selfReported, solo } = report;
  const lines = [`# QA${solo ? ' Solo' : ''} · ${report.ticket}`, ''];
  if (solo) {
    lines.push(`**Tự kiểm: ${solo.result}** · Không thay thế phê duyệt QA độc lập.`, instructions[solo.action]);
    if (solo.failed.length) lines.push(`- Case lỗi: ${solo.failed.join(', ')}`);
    if (solo.unresolved.length) lines.push(`- Cần làm rõ: ${solo.unresolved.join(', ')}`);
    lines.push('');
  }
  lines.push(
    `**${report.dataset}** · ${report.host} ${report.hostVersion} · ${report.mode} · ${report.profile} · ${report.kind}`,
    `Đăng ký: ${report.registeredAt} · Môi trường: ${report.environment} · Oracle v${report.oracleVersion}`, '',
    `- Nghiệp vụ: **${report.business}**`, `- Quan sát đủ bằng chứng: **${report.observed}**`,
    `- Kết luận${solo ? ' QA chính thức' : ''}: **${report.verdict}** · Phê duyệt: ${report.approvalStatus}`,
    `- Yêu cầu đã kiểm chứng: ${coverage.checked}/${coverage.total}`,
  );
  if (provenance) lines.push(`- Khớp workspace: ${flag(provenance.workspace)} · Môi trường: ${flag(provenance.environment)} · Runtime: ${flag(provenance.runtime)} · Artifact: ${provenance.artifact ?? '—'}`);
  lines.push('', '## Kết quả theo yêu cầu', '',
    '| Yêu cầu | Case | Receipt hợp lệ | Nghiệp vụ | Bằng chứng | Chẩn đoán | Đối chứng khớp | Assertion |',
    '|---|---|---|---|---|---|---|---|');
  for (const requirement of report.requirements) {
    if (!requirement.cases.length) lines.push(`| ${requirement.id} | — | — | — | ${requirement.outcome} | — | — | — |`);
    for (const item of requirement.cases) {
      const assertions = item.assertions.map(a => `${a.name}: ${a.status}`).join(', ');
      const finding = item.retryConflict ? 'RETRY_CONFLICT' : item.finding ?? '—';
      lines.push(`| ${requirement.id} | ${item.id} | ${flag(item.execution)} | ${item.business} | ${item.outcome} | ${finding} | ${flag(item.controlMatches)} | ${assertions || '—'} |`);
    }
  }
  lines.push('', '## Lịch sử tại thời điểm chạy', '');
  for (const attempt of report.attempts) {
    const cases = attempt.cases.map(c => `${c.id}: ${c.business ?? 'UNKNOWN'} / ${c.outcome}`).join(', ');
    lines.push(`- ${attempt.startedAt} · ${attempt.phase} · ${cases || 'Chưa thu kết quả'}`);
  }
  lines.push('', '## Phản hồi tự khai (ngoài phê duyệt)', '');
  lines.push(selfReported ? `Bản ${selfReported.revision} · Lần đầu: ${selfReported.firstCheck} · Bàn giao: ${selfReported.delivery ?? '—'} · Chờ phân xử: ${selfReported.pending ?? '—'} · Phút review: ${selfReported.reviewMinutes ?? '—'}` : 'Chưa có phản hồi.');
  return lines.join('\n');
}
